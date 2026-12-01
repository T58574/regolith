import crypto from "node:crypto";
import {
  Mulberry32,
  PLANET_FACE_SIZE,
  SAVE_SCHEMA_VERSION,
  SIM_TICK_HZ,
  WORLD_PRESETS,
  advanceAlongPlanetSurface,
  generateMarsTerrain,
  getBiomeAt,
  isPlanetFootprintInBounds,
  planetCellKey,
  planetSurfaceDistanceCells,
  type AchievementCounters,
  type ArtifactDef,
  type BuildingSnapshot,
  type BuildingStatusReason,
  type ClientIntent,
  type ColonistRole,
  type ColonistSnapshot,
  type LogisticsPriorities,
  type MarsTerrain,
  type PlanetCell,
  type PlanetFace,
  type PowerCableSegment,
  type PowerStats,
  type ResourceAmountMap,
  type ResourceRateMap,
  type ResourceId,
  type RobotSnapshot,
  type SaveFile,
  type ShuttleState,
  type SimSnapshotSummary,
  type SpeedMultiplier,
  type WeatherDef,
  type WeatherState,
  type WeatherType,
  type WorldPresetId,
} from "@marscolony/shared";
import type { GameDataBundle } from "../dataLoader.js";
import { createInitialCounters, evaluateAchievements } from "./achievements.js";
import {
  computeArtifactModifiers,
  findDiscoverableArtifact,
  type ArtifactModifiers,
} from "./artifacts.js";
import { findGridPath, findNearestAdjacentCell } from "./astar.js";
import { colonistEfficiency, stepColonists, type ColonistEntity } from "./colonists.js";
import { solvePowerGrid } from "./power.js";
import {
  computeTechModifiers,
  scaleResourceCost,
  validateTechUnlock,
  type TechModifiers,
} from "./tech.js";
import { createInitialWeatherState, stepWeather } from "./weather.js";

export interface BuildingEntity {
  id: number;
  defId: string;
  face: PlanetFace;
  x: number;
  y: number;
  level: 1 | 2 | 3;
  hp: number;
  constructionProgress: number;
  deconstructing: boolean;
  faulted: boolean;
  ownerId: string;
  online: boolean;
  efficiency: number;
  statusReason: BuildingStatusReason;
  inputBuffer: ResourceAmountMap;
  outputBuffer: ResourceAmountMap;
}

export interface RobotEntity {
  id: number;
  defId: string;
  face: PlanetFace;
  x: number;
  y: number;
  heading: number;
  ownerId: string;
  state: "idle" | "to_pickup" | "to_dropoff";
  cargoResource: ResourceId | null;
  cargoAmount: number;
  jobSourceId: number | null;
  jobDestId: number | null;
  path: PlanetCell[];
}

export interface IntentResult {
  ok: boolean;
  reason?: string;
}

interface UndoAction {
  kind: "build" | "upgrade";
  entityId: number;
  refundCost: ResourceAmountMap;
  previousLevel?: 1 | 2;
}

const STARTING_COLONISTS: Array<{ name: string; sex: "M" | "F"; role: ColonistRole }> = [
  { name: "Elena Vance", sex: "F", role: "engineer" },
  { name: "Marcus Chen", sex: "M", role: "botanist" },
  { name: "Nadia Volkov", sex: "F", role: "scientist" },
  { name: "Tomasz Nowak", sex: "M", role: "medic" },
  { name: "Sora Takahashi", sex: "F", role: "pilot" },
  { name: "David Okafor", sex: "M", role: "worker" },
];

const INITIAL_RESOURCES: ResourceAmountMap = {
  regolith: 40,
  ice: 30,
  water: 60,
  oxygen: 80,
  nitrogen: 30,
  food: 60,
  iron: 160,
  silicon: 110,
  aluminum: 70,
  rare_metals: 24,
  electronics: 28,
  fuel: 20,
  rare_ore: 0,
};

const DEFAULT_PRIORITIES: LogisticsPriorities = {
  oxygen: 5,
  water: 4,
  food: 4,
  ice: 3,
  regolith: 2,
  iron: 2,
  silicon: 2,
  aluminum: 2,
  electronics: 3,
  fuel: 3,
  nitrogen: 3,
  rare_ore: 2,
  rare_metals: 2,
};

function sumBuffer(buf: ResourceAmountMap): number {
  let total = 0;
  for (const v of Object.values(buf)) {
    total += v ?? 0;
  }
  return total;
}

function levelThroughputMult(level: 1 | 2 | 3): number {
  return level === 1 ? 1 : level === 2 ? 1.4 : 1.85;
}

export class SimEngine {
  readonly data: GameDataBundle;
  readonly seed: number;
  readonly preset: WorldPresetId;
  readonly terrain: MarsTerrain;
  private prng: Mulberry32;
  private tick = 0;
  private nextEntityId = 1;
  private speed: SpeedMultiplier = 1;
  private batteryKwh = 160;
  private housingCapacity = 6;
  private science = 0;
  private sciencePerSol = 1;
  private unlockedTech = new Set<string>();
  private techModifiers: TechModifiers;
  private weather: WeatherState;
  private weatherById: Map<WeatherType, WeatherDef>;
  private shuttle: ShuttleState = {
    built: false,
    phase: "idle",
    remainingSols: 0,
    alignmentOpen: false,
    nextWindowInSols: 26,
    windowRemainingSols: 0,
    roundTripsCompleted: 0,
    returnedCrewCount: 0,
    rewardBundle: "supplies",
  };
  private hopeScrapped = false;
  private discoveredArtifacts = new Set<string>();
  private artifactsById: Map<string, ArtifactDef>;
  private artifactModifiers: ArtifactModifiers;
  private unlockedAchievements = new Set<string>();
  private counters: AchievementCounters = createInitialCounters();
  private prevWeatherPhase: WeatherState["phase"] = "clear";
  private prevWeatherType: WeatherType | null = null;
  private deathsAtStormStart = 0;
  private resources: Record<ResourceId, number>;
  private logisticsPriorities: LogisticsPriorities;
  private buildings = new Map<number, BuildingEntity>();
  private occupiedCells = new Map<number, number>();
  private robots = new Map<number, RobotEntity>();
  private colonists = new Map<number, ColonistEntity>();
  private staffingMultipliers = new Map<number, number>();
  private lastUndoByPlayer = new Map<string, UndoAction>();
  private cables: PowerCableSegment[] = [];
  private powerStats: PowerStats = {
    supplyKw: 25,
    demandKw: 0,
    batteryKwh: 160,
    batteryMaxKwh: 200,
    brownoutRatio: 1,
  };

  constructor(data: GameDataBundle, seed = 2049, preset: WorldPresetId = "standard_lan") {
    this.data = data;
    this.seed = seed >>> 0;
    this.preset = preset;
    this.terrain = generateMarsTerrain(this.seed);
    this.prng = new Mulberry32(this.seed);
    this.techModifiers = computeTechModifiers(this.unlockedTech, this.data.techById);
    this.artifactsById = new Map(this.data.artifacts.map((a) => [a.id, a]));
    this.artifactModifiers = computeArtifactModifiers(this.discoveredArtifacts, this.artifactsById);
    this.weatherById = new Map(this.data.weather.map((w) => [w.id, w]));
    this.weather = createInitialWeatherState(this.prng);
    this.logisticsPriorities = { ...DEFAULT_PRIORITIES };
    this.resources = {
      regolith: INITIAL_RESOURCES.regolith ?? 0,
      ice: INITIAL_RESOURCES.ice ?? 0,
      rare_ore: INITIAL_RESOURCES.rare_ore ?? 0,
      water: INITIAL_RESOURCES.water ?? 0,
      oxygen: INITIAL_RESOURCES.oxygen ?? 0,
      nitrogen: INITIAL_RESOURCES.nitrogen ?? 0,
      food: INITIAL_RESOURCES.food ?? 0,
      iron: INITIAL_RESOURCES.iron ?? 0,
      silicon: INITIAL_RESOURCES.silicon ?? 0,
      aluminum: INITIAL_RESOURCES.aluminum ?? 0,
      rare_metals: INITIAL_RESOURCES.rare_metals ?? 0,
      electronics: INITIAL_RESOURCES.electronics ?? 0,
      fuel: INITIAL_RESOURCES.fuel ?? 0,
    };

    this.spawnInitialColony();
    this.refreshPowerGrid(false);
  }

  private spawnInitialColony(): void {
    const hopeDef = this.data.buildingsById.get("hope_shuttle");
    if (!hopeDef) {
      throw new Error("Missing hope_shuttle building definition");
    }
    const landingFace: PlanetFace = 0;
    const center = Math.floor(PLANET_FACE_SIZE / 2) - 1; // 23 -> 2x2 spans 23..24
    const hope = this.placeBuildingInternal("hope_shuttle", landingFace, center, center, "colony");

    this.spawnRobotInternal("rover_mk1", landingFace, center - 1, center + 1, "colony");
    this.spawnRobotInternal("rover_mk1", landingFace, center + 2, center + 1, "colony");

    for (const c of STARTING_COLONISTS) {
      const id = this.nextEntityId++;
      this.colonists.set(id, {
        id,
        name: c.name,
        sex: c.sex,
        role: c.role,
        hp: 100,
        mh: 90,
        alive: true,
        helmetOn: true,
        face: landingFace,
        x: center + 0.5,
        y: center + 0.5,
        heading: 0,
        state: "sheltered",
        assignedBuildingId: null,
        inShelterId: hope.id,
        causeOfDeath: null,
      });
    }
  }

  private placeBuildingInternal(
    defId: string,
    face: PlanetFace,
    x: number,
    y: number,
    ownerId: string,
  ): BuildingEntity {
    const def = this.data.buildingsById.get(defId);
    if (!def) throw new Error(`Unknown building "${defId}"`);
    const id = this.nextEntityId++;
    const entity: BuildingEntity = {
      id,
      defId,
      face,
      x,
      y,
      level: 1,
      hp: Math.round(def.maxHp * this.techModifiers.buildingHpMult),
      constructionProgress: defId === "hope_shuttle" ? 1 : 0,
      deconstructing: false,
      faulted: false,
      ownerId,
      online: true,
      efficiency: 1,
      statusReason: "ok",
      inputBuffer: {},
      outputBuffer: {},
    };
    this.buildings.set(id, entity);
    const [w, h] = def.footprint;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.occupiedCells.set(planetCellKey(face, x + dx, y + dy), id);
      }
    }
    return entity;
  }

  private removeBuildingInternal(entity: BuildingEntity): void {
    const def = this.data.buildingsById.get(entity.defId);
    if (def) {
      const [w, h] = def.footprint;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          this.occupiedCells.delete(planetCellKey(entity.face, entity.x + dx, entity.y + dy));
        }
      }
    }
    this.buildings.delete(entity.id);
    for (const r of this.robots.values()) {
      if (r.jobSourceId === entity.id || r.jobDestId === entity.id) {
        r.state = "idle";
        r.jobSourceId = null;
        r.jobDestId = null;
        r.path = [];
      }
    }
    for (const c of this.colonists.values()) {
      if (c.assignedBuildingId === entity.id) c.assignedBuildingId = null;
      if (c.inShelterId === entity.id) c.inShelterId = null;
    }
  }

  private spawnRobotInternal(
    defId: string,
    face: PlanetFace,
    x: number,
    y: number,
    ownerId: string,
  ): RobotEntity {
    const id = this.nextEntityId++;
    const robot: RobotEntity = {
      id,
      defId,
      face,
      x,
      y,
      heading: 0,
      ownerId,
      state: "idle",
      cargoResource: null,
      cargoAmount: 0,
      jobSourceId: null,
      jobDestId: null,
      path: [],
    };
    this.robots.set(id, robot);
    return robot;
  }

  getTick(): number {
    return this.tick;
  }

  getSpeed(): SpeedMultiplier {
    return this.speed;
  }

  getColonistMutable(id: number): ColonistEntity | undefined {
    return this.colonists.get(id);
  }

  setResourceForTest(id: ResourceId, amount: number): void {
    this.resources[id] = Math.max(0, amount);
  }

  addScienceForTest(amount: number): void {
    this.science = Math.max(0, this.science + amount);
  }

  getBuildingMutable(id: number): BuildingEntity | undefined {
    return this.buildings.get(id);
  }

  triggerStormForTest(type: WeatherType, phase: "warning" | "active", remainingSols: number): void {
    this.weather = {
      phase,
      type,
      remainingSols,
      totalSols: remainingSols,
      nextStormInSols: 0,
    };
  }

  openShuttleWindowForTest(): void {
    this.shuttle.alignmentOpen = true;
    this.shuttle.windowRemainingSols = 4;
    this.shuttle.nextWindowInSols = 0;
  }

  private getEffectiveMaxHp(defMaxHp: number): number {
    return Math.round(defMaxHp * this.techModifiers.buildingHpMult);
  }

  isDaytime(): boolean {
    const presetCfg = WORLD_PRESETS[this.preset];
    const solProgress = (this.tick % presetCfg.ticksPerSol) / presetCfg.ticksPerSol;
    return solProgress < presetCfg.dayRatio;
  }

  private refreshPowerGrid(advanceBattery = true): void {
    const activeStorm =
      this.weather.phase === "active" && this.weather.type
        ? this.weatherById.get(this.weather.type) ?? null
        : null;
    const stormSolarFactor = activeStorm
      ? Math.min(
          1.5,
          activeStorm.solarMultiplier +
            this.techModifiers.solarStormResistance * (1 - activeStorm.solarMultiplier),
        )
      : 1;

    const inputs = [...this.buildings.values()].map((b) => ({
      id: b.id,
      def: this.data.buildingsById.get(b.defId)!,
      face: b.face,
      x: b.x,
      y: b.y,
      level: b.level,
      hp: b.hp,
      faulted: b.faulted || b.constructionProgress < 1 || b.deconstructing,
    }));
    const solved = solvePowerGrid(inputs, this.isDaytime(), this.batteryKwh, {
      solarMultiplier: this.techModifiers.solarOutputMult * stormSolarFactor,
      nuclearMultiplier: this.techModifiers.nuclearOutputMult,
      batteryCapacityMult: this.techModifiers.batteryCapacityMult,
      cableLossDelta: this.techModifiers.cableLossDelta,
      junctionOverheadDelta: this.techModifiers.junctionOverheadDelta,
    });
    if (advanceBattery) {
      this.batteryKwh = solved.nextBatteryKwh;
    }
    this.cables = solved.cables;
    this.powerStats = advanceBattery
      ? solved.stats
      : { ...solved.stats, batteryKwh: Number(this.batteryKwh.toFixed(1)) };

    const isDay = this.isDaytime();
    for (const b of this.buildings.values()) {
      const def = this.data.buildingsById.get(b.defId)!;
      const node = solved.nodes.get(b.id);
      const connected = node?.connected ?? false;
      const maxHp = this.getEffectiveMaxHp(def.maxHp);
      const hpRatio = Math.max(0, Math.min(1, b.hp / maxHp));

      if (b.deconstructing) {
        b.online = false;
        b.efficiency = 0;
        b.statusReason = "deconstructing";
      } else if (b.constructionProgress < 1) {
        b.online = false;
        b.efficiency = 0;
        b.statusReason = "constructing";
      } else if (b.hp <= 0) {
        b.online = false;
        b.efficiency = 0;
        b.statusReason = "damaged";
      } else if (b.faulted) {
        b.online = false;
        b.efficiency = 0;
        b.statusReason = "fault";
      } else if (!connected) {
        b.online = false;
        b.efficiency = 0;
        b.statusReason = "no_power_link";
      } else if (def.daylightOnly && !isDay) {
        b.online = true;
        b.efficiency = 0;
        b.statusReason = "night_solar";
      } else if (def.powerKw < 0 && solved.stats.brownoutRatio < 0.999) {
        b.online = true;
        b.efficiency = Number((solved.stats.brownoutRatio * hpRatio).toFixed(3));
        b.statusReason = "brownout";
      } else {
        b.online = true;
        b.efficiency = Number(hpRatio.toFixed(3));
        b.statusReason = "ok";
      }
    }
  }

  applyIntent(playerId: string, isHost: boolean, intent: ClientIntent): IntentResult {
    switch (intent.type) {
      case "speed": {
        if (!isHost) {
          return { ok: false, reason: "only_host_can_change_speed" };
        }
        this.speed = intent.multiplier;
        return { ok: true };
      }
      case "build": {
        const def = this.data.buildingsById.get(intent.buildingId);
        if (!def || !def.buildable) {
          return { ok: false, reason: "unknown_or_unbuildable_building" };
        }
        if (def.requiredTech && !this.unlockedTech.has(def.requiredTech)) {
          return { ok: false, reason: "tech_required" };
        }
        const [w, h] = def.footprint;
        if (!isPlanetFootprintInBounds(intent.face, intent.x, intent.y, w, h)) {
          return { ok: false, reason: "out_of_bounds" };
        }
        for (let dy = 0; dy < h; dy++) {
          for (let dx = 0; dx < w; dx++) {
            const cx = intent.x + dx;
            const cy = intent.y + dy;
            if (this.occupiedCells.has(planetCellKey(intent.face, cx, cy))) {
              return { ok: false, reason: "cell_occupied" };
            }
            if (def.requiredBiomes && !def.requiredBiomes.includes(getBiomeAt(this.terrain, intent.face, cx, cy))) {
              return { ok: false, reason: "invalid_biome" };
            }
          }
        }
        const scaledCost = scaleResourceCost(def.cost, this.techModifiers.buildCostMult);
        for (const [resKey, amount] of Object.entries(scaledCost)) {
          const id = resKey as ResourceId;
          if ((this.resources[id] ?? 0) < (amount ?? 0)) {
            return { ok: false, reason: `insufficient_${id}` };
          }
        }
        for (const [resKey, amount] of Object.entries(scaledCost)) {
          const id = resKey as ResourceId;
          this.resources[id] = Number(((this.resources[id] ?? 0) - (amount ?? 0)).toFixed(4));
        }
        const created = this.placeBuildingInternal(def.id, intent.face, intent.x, intent.y, playerId);
        this.lastUndoByPlayer.set(playerId, {
          kind: "build",
          entityId: created.id,
          refundCost: { ...scaledCost },
        });
        this.refreshPowerGrid(false);
        return { ok: true };
      }
      case "upgrade": {
        const entity = this.buildings.get(intent.entityId);
        if (!entity) return { ok: false, reason: "entity_not_found" };
        if (entity.defId === "hope_shuttle") return { ok: false, reason: "cannot_upgrade_hope" };
        if (entity.level >= 3) return { ok: false, reason: "already_max_level" };
        const def = this.data.buildingsById.get(entity.defId)!;
        const mult = (entity.level === 1 ? 0.35 : 0.45) * this.techModifiers.upgradeCostMult;
        const upgradeCost: ResourceAmountMap = {};
        for (const [resKey, baseAmt] of Object.entries(def.cost)) {
          const id = resKey as ResourceId;
          const req = Math.max(1, Math.ceil((baseAmt ?? 0) * mult));
          upgradeCost[id] = req;
          if ((this.resources[id] ?? 0) < req) {
            return { ok: false, reason: `insufficient_${id}` };
          }
        }
        for (const [resKey, req] of Object.entries(upgradeCost)) {
          const id = resKey as ResourceId;
          this.resources[id] = Number(((this.resources[id] ?? 0) - (req ?? 0)).toFixed(4));
        }
        const previousLevel = entity.level as 1 | 2;
        entity.level = (entity.level + 1) as 2 | 3;
        this.lastUndoByPlayer.set(playerId, {
          kind: "upgrade",
          entityId: entity.id,
          refundCost: upgradeCost,
          previousLevel,
        });
        this.refreshPowerGrid(false);
        return { ok: true };
      }
      case "undo": {
        const action = this.lastUndoByPlayer.get(playerId);
        if (!action) return { ok: false, reason: "nothing_to_undo" };
        const entity = this.buildings.get(action.entityId);
        if (!entity) {
          this.lastUndoByPlayer.delete(playerId);
          return { ok: false, reason: "undo_target_gone" };
        }
        if (action.kind === "build") {
          this.removeBuildingInternal(entity);
        } else if (action.kind === "upgrade" && action.previousLevel) {
          entity.level = action.previousLevel;
        }
        for (const [resKey, amt] of Object.entries(action.refundCost)) {
          const id = resKey as ResourceId;
          this.resources[id] = Number(((this.resources[id] ?? 0) + (amt ?? 0)).toFixed(4));
        }
        this.lastUndoByPlayer.delete(playerId);
        this.refreshPowerGrid(false);
        return { ok: true };
      }
      case "demolish": {
        const entity = this.buildings.get(intent.entityId);
        if (!entity) return { ok: false, reason: "entity_not_found" };
        if (entity.defId === "hope_shuttle") {
          return { ok: false, reason: "use_scrap_hope_action" };
        }
        if (!isHost && entity.ownerId !== playerId) {
          return { ok: false, reason: "forbidden_not_owner" };
        }
        if (entity.deconstructing) {
          return { ok: false, reason: "already_deconstructing" };
        }
        entity.deconstructing = true;
        entity.online = false;
        entity.efficiency = 0;
        entity.statusReason = "deconstructing";
        this.refreshPowerGrid(false);
        return { ok: true };
      }
      case "assign_role": {
        const c = this.colonists.get(intent.colonistId);
        if (!c || !c.alive) return { ok: false, reason: "colonist_not_available" };
        c.role = intent.role;
        return { ok: true };
      }
      case "set_priorities": {
        for (const [rk, val] of Object.entries(intent.logisticsPriorities)) {
          if (val !== undefined) {
            this.logisticsPriorities[rk as ResourceId] = Math.max(1, Math.min(5, Math.round(val)));
          }
        }
        return { ok: true };
      }
      case "craft_robot": {
        const rDef = this.data.robotsById.get(intent.robotType);
        if (!rDef) return { ok: false, reason: "unknown_robot_type" };

        const allowedBays =
          rDef.tier === 1
            ? ["rover_bay", "robot_factory", "hope_shuttle"]
            : rDef.tier === 2
              ? ["rover_bay", "robot_factory"]
              : ["robot_factory"];

        const bay = [...this.buildings.values()]
          .sort((a, b) => a.id - b.id)
          .find((b) => b.online && allowedBays.includes(b.defId));

        if (!bay) {
          return {
            ok: false,
            reason: rDef.tier >= 3 ? "requires_robot_factory" : "requires_rover_bay",
          };
        }
        if (!this.techModifiers.unlockedRobots.has(rDef.id)) {
          return { ok: false, reason: "tech_required" };
        }

        for (const [resKey, amt] of Object.entries(rDef.cost)) {
          const id = resKey as ResourceId;
          if ((this.resources[id] ?? 0) < (amt ?? 0)) {
            return { ok: false, reason: `insufficient_${id}` };
          }
        }

        const bayDef = this.data.buildingsById.get(bay.defId)!;
        const blocked = new Set<number>(this.occupiedCells.keys());
        const spawnCell = findNearestAdjacentCell(
          bay.face,
          bay.x,
          bay.y,
          bay.face,
          bay.x,
          bay.y,
          bayDef.footprint[0],
          bayDef.footprint[1],
          blocked,
        );
        if (!spawnCell) return { ok: false, reason: "no_spawn_space" };

        for (const [resKey, amt] of Object.entries(rDef.cost)) {
          const id = resKey as ResourceId;
          this.resources[id] = Number(((this.resources[id] ?? 0) - (amt ?? 0)).toFixed(4));
        }

        this.spawnRobotInternal(rDef.id, spawnCell.face, spawnCell.x, spawnCell.y, playerId);
        return { ok: true };
      }
      case "unlock_tech": {
        const check = validateTechUnlock(
          intent.techId,
          this.unlockedTech,
          this.data.techById,
          this.data.tech,
          this.science,
        );
        if (!check.ok) {
          return { ok: false, reason: check.reason };
        }
        this.science = Number((this.science - check.node.cost).toFixed(4));
        this.unlockedTech.add(check.node.id);
        const prevHpMult = this.techModifiers.buildingHpMult;
        this.techModifiers = computeTechModifiers(this.unlockedTech, this.data.techById);
        if (this.techModifiers.buildingHpMult > prevHpMult) {
          const ratio = this.techModifiers.buildingHpMult / prevHpMult;
          for (const b of this.buildings.values()) {
            b.hp = Math.round(b.hp * ratio);
          }
        }
        this.refreshPowerGrid(false);
        return { ok: true };
      }
      case "repair_building": {
        const entity = this.buildings.get(intent.entityId);
        if (!entity) return { ok: false, reason: "entity_not_found" };
        const def = this.data.buildingsById.get(entity.defId)!;
        const maxHp = this.getEffectiveMaxHp(def.maxHp);
        if (entity.hp >= maxHp && !entity.faulted) {
          return { ok: false, reason: "already_full_hp" };
        }
        const missingRatio = Math.max(0, 1 - entity.hp / maxHp);
        const repairCost: ResourceAmountMap = {};
        if (missingRatio > 0.01) {
          for (const [resKey, baseAmt] of Object.entries(def.cost)) {
            const id = resKey as ResourceId;
            const req = Math.ceil((baseAmt ?? 0) * missingRatio * 0.35);
            if (req > 0) repairCost[id] = req;
          }
        }
        if (entity.faulted) {
          repairCost.electronics = (repairCost.electronics ?? 0) + 1;
        }
        for (const [resKey, req] of Object.entries(repairCost)) {
          const id = resKey as ResourceId;
          if ((this.resources[id] ?? 0) < (req ?? 0)) {
            return { ok: false, reason: `insufficient_${id}` };
          }
        }
        for (const [resKey, req] of Object.entries(repairCost)) {
          const id = resKey as ResourceId;
          this.resources[id] = Number(((this.resources[id] ?? 0) - (req ?? 0)).toFixed(4));
        }
        entity.hp = maxHp;
        entity.faulted = false;
        this.refreshPowerGrid(false);
        return { ok: true };
      }
      case "build_shuttle": {
        if (this.shuttle.built) return { ok: false, reason: "shuttle_already_built" };
        const factory = [...this.buildings.values()].find(
          (b) => b.defId === "shuttle_factory" && b.online,
        );
        if (!factory) return { ok: false, reason: "requires_shuttle_factory" };
        const cost: ResourceAmountMap = { iron: 80, aluminum: 60, electronics: 35, rare_metals: 20 };
        for (const [rk, req] of Object.entries(cost)) {
          const id = rk as ResourceId;
          if ((this.resources[id] ?? 0) < (req ?? 0)) return { ok: false, reason: `insufficient_${id}` };
        }
        for (const [rk, req] of Object.entries(cost)) {
          const id = rk as ResourceId;
          this.resources[id] = Number(((this.resources[id] ?? 0) - (req ?? 0)).toFixed(4));
        }
        this.shuttle.built = true;
        return { ok: true };
      }
      case "launch_shuttle": {
        if (!this.shuttle.built) return { ok: false, reason: "no_shuttle_built" };
        if (this.shuttle.phase !== "idle") return { ok: false, reason: "shuttle_in_transit" };
        if (!this.shuttle.alignmentOpen) return { ok: false, reason: "alignment_window_closed" };
        const hasLaunchPad = [...this.buildings.values()].some(
          (b) => b.defId === "launch_pad" && b.online,
        );
        const hasLandingPad = [...this.buildings.values()].some(
          (b) => b.defId === "landing_pad" && b.online,
        );
        if (!hasLaunchPad || !hasLandingPad) {
          return { ok: false, reason: "requires_launch_and_landing_pads" };
        }
        const fuelCost = 120;
        const manifest = intent.exportManifest;
        const neededFuel = fuelCost + (manifest.fuel ?? 0);
        if ((this.resources.fuel ?? 0) < neededFuel) {
          return { ok: false, reason: "insufficient_fuel" };
        }
        for (const [rk, amt] of Object.entries(manifest)) {
          const id = rk as ResourceId;
          if (id !== "fuel" && (this.resources[id] ?? 0) < (amt ?? 0)) {
            return { ok: false, reason: `insufficient_${id}` };
          }
        }
        const returnIds = intent.returnColonistIds.filter((cid) => {
          const col = this.colonists.get(cid);
          return Boolean(col && col.alive);
        });
        const aliveTotal = [...this.colonists.values()].filter((c) => c.alive).length;
        if (returnIds.length >= aliveTotal) {
          return { ok: false, reason: "cannot_return_entire_colony" };
        }
        this.resources.fuel = Number(((this.resources.fuel ?? 0) - neededFuel).toFixed(4));
        for (const [rk, amt] of Object.entries(manifest)) {
          const id = rk as ResourceId;
          if (id !== "fuel" && (amt ?? 0) > 0) {
            this.resources[id] = Number(((this.resources[id] ?? 0) - (amt ?? 0)).toFixed(4));
          }
        }
        for (const cid of returnIds) {
          this.colonists.delete(cid);
        }
        this.shuttle.returnedCrewCount += returnIds.length;
        this.shuttle.phase = "outbound";
        this.shuttle.remainingSols = 8;
        this.shuttle.rewardBundle = intent.rewardBundle;
        return { ok: true };
      }
      case "scrap_hope": {
        if (this.hopeScrapped) return { ok: false, reason: "hope_already_scrapped" };
        const hope = [...this.buildings.values()].find((b) => b.defId === "hope_shuttle");
        if (!hope) return { ok: false, reason: "hope_not_found" };
        const hasDome = [...this.buildings.values()].some(
          (b) => b.defId === "habitat_dome" || b.defId === "pressurized_dome",
        );
        const hasLab = [...this.buildings.values()].some((b) => b.defId === "science_lab");
        if (!hasDome || !hasLab) {
          return { ok: false, reason: "requires_dome_and_lab" };
        }
        this.removeBuildingInternal(hope);
        this.hopeScrapped = true;
        this.resources.rare_metals = Number(((this.resources.rare_metals ?? 0) + 40).toFixed(4));
        this.resources.electronics = Number(((this.resources.electronics ?? 0) + 35).toFixed(4));
        this.resources.aluminum = Number(((this.resources.aluminum ?? 0) + 60).toFixed(4));
        this.refreshPowerGrid(false);
        return { ok: true };
      }
      case "scan_artifacts": {
        const hasScanner = [...this.buildings.values()].some(
          (b) => b.online && (b.defId === "comm_tower" || b.defId === "science_lab" || b.defId === "deep_mine"),
        );
        if (!hasScanner) return { ok: false, reason: "requires_scanner_building" };
        const hasDeepMine = [...this.buildings.values()].some(
          (b) => b.online && b.defId === "deep_mine",
        );
        const sortedBldgs = [...this.buildings.values()].sort((a, b) => a.id - b.id);
        let discovered = null;
        for (const b of sortedBldgs) {
          const biome = getBiomeAt(this.terrain, b.face, b.x, b.y);
          discovered = findDiscoverableArtifact(
            this.data.artifacts,
            this.discoveredArtifacts,
            biome,
            hasDeepMine,
          );
          if (discovered) break;
        }
        if (!discovered) {
          // Fallback: check any biome if comm_tower is online
          const hasComm = sortedBldgs.some((b) => b.online && b.defId === "comm_tower");
          if (hasComm) {
            for (const art of this.data.artifacts) {
              if (this.discoveredArtifacts.has(art.id)) continue;
              if (art.requiresDeepMine && !hasDeepMine) continue;
              discovered = art;
              break;
            }
          }
        }
        if (!discovered) return { ok: false, reason: "no_artifacts_in_range" };
        this.discoveredArtifacts.add(discovered.id);
        this.science = Number((this.science + discovered.scienceReward).toFixed(4));
        for (const [rk, amt] of Object.entries(discovered.resourceCache)) {
          const id = rk as ResourceId;
          this.resources[id] = Number(((this.resources[id] ?? 0) + (amt ?? 0)).toFixed(4));
        }
        this.artifactModifiers = computeArtifactModifiers(
          this.discoveredArtifacts,
          this.artifactsById,
        );
        return { ok: true };
      }
      default:
        return { ok: true };
    }
  }

  private stepProduction(): void {
    const ticksPerSol = WORLD_PRESETS[this.preset].ticksPerSol;
    const sorted = [...this.buildings.values()].sort((a, b) => a.id - b.id);
    let totalSciencePerSol = 0;

    for (const b of sorted) {
      const def = this.data.buildingsById.get(b.defId)!;
      if (!b.online || b.efficiency <= 0) continue;

      let crewMult = 1;
      if (def.crewSlots > 0) {
        crewMult = this.staffingMultipliers.get(b.id) ?? 0;
        if (crewMult <= 0) {
          b.statusReason = "no_crew";
          continue;
        }
      }

      const l3Mult = b.level === 3 ? 1 + this.techModifiers.l3BonusOutput : 1;
      const lvlMult = levelThroughputMult(b.level) * l3Mult;

      if ((def.sciencePerSol ?? 0) > 0) {
        const rate =
          (def.sciencePerSol ?? 0) *
          lvlMult *
          b.efficiency *
          crewMult *
          (this.techModifiers.scienceRateMult + this.artifactModifiers.scienceRateBonus);
        totalSciencePerSol += rate;
        this.science = Number((this.science + rate / ticksPerSol).toFixed(4));
      }

      const outEntries = Object.entries(def.outputsPerSol);
      if (outEntries.length === 0) continue;

      const cap = def.bufferCapacity * levelThroughputMult(b.level) * this.techModifiers.bufferCapacityMult;
      if (sumBuffer(b.outputBuffer) >= cap) {
        b.statusReason = "output_full";
        continue;
      }

      const scale = (lvlMult * b.efficiency * crewMult) / ticksPerSol;
      const inEntries = Object.entries(def.inputsPerSol);

      let hasInputs = true;
      for (const [resKey, perSol] of inEntries) {
        const resId = resKey as ResourceId;
        const needed = (perSol ?? 0) * scale;
        if ((b.inputBuffer[resId] ?? 0) < needed) {
          hasInputs = false;
          break;
        }
      }
      if (!hasInputs) {
        b.statusReason = "missing_input";
        continue;
      }

      for (const [resKey, perSol] of inEntries) {
        const resId = resKey as ResourceId;
        const needed = (perSol ?? 0) * scale;
        b.inputBuffer[resId] = Number(Math.max(0, (b.inputBuffer[resId] ?? 0) - needed).toFixed(4));
      }

      for (const [resKey, perSol] of outEntries) {
        const resId = resKey as ResourceId;
        let yieldMult = 1;
        if (resId === "food") yieldMult *= this.techModifiers.foodOutputMult;
        if (resId === "ice") yieldMult *= 1 + this.artifactModifiers.iceYieldBonus;
        if (def.category === "chemistry") yieldMult *= this.techModifiers.chemistryYieldMult;
        if (resId === "electronics") yieldMult *= this.techModifiers.electronicsYieldMult;
        if (resId === "fuel") yieldMult *= this.techModifiers.fuelYieldMult;
        if (resId === "rare_metals") yieldMult *= this.techModifiers.rareMetalsYieldMult;
        const produced = (perSol ?? 0) * scale * yieldMult;
        const room = Math.max(0, cap - sumBuffer(b.outputBuffer));
        const added = Math.min(room, produced);
        b.outputBuffer[resId] = Number(((b.outputBuffer[resId] ?? 0) + added).toFixed(4));
        if (resId === "food") this.counters.foodProduced += added;
        if (resId === "iron") this.counters.ironProduced += added;
        if (resId === "electronics") this.counters.electronicsProduced += added;
        if (resId === "fuel") this.counters.fuelProduced += added;
      }
    }

    this.sciencePerSol = Number(totalSciencePerSol.toFixed(2));
  }

  private findDepotTarget(fromFace: PlanetFace, fromX: number, fromY: number): BuildingEntity | null {
    let best: BuildingEntity | null = null;
    let bestDist = Infinity;
    for (const b of this.buildings.values()) {
      if (b.defId !== "storage_depot" && b.defId !== "hope_shuttle") continue;
      const d = planetSurfaceDistanceCells(fromFace, fromX + 0.5, fromY + 0.5, b.face, b.x + 0.5, b.y + 0.5);
      if (d < bestDist - 1e-5 || (Math.abs(d - bestDist) <= 1e-5 && best && b.id < best.id)) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  private stepRobots(): void {
    const blocked = new Set<number>(this.occupiedCells.keys());
    const sortedRobots = [...this.robots.values()].sort((a, b) => a.id - b.id);
    const sortedBuildings = [...this.buildings.values()].sort((a, b) => a.id - b.id);

    const reservedPickupByKey = new Map<string, number>();
    const reservedFeedByKey = new Map<string, number>();
    for (const other of sortedRobots) {
      if (other.state !== "to_pickup" || !other.cargoResource) continue;
      const oDef = this.data.robotsById.get(other.defId);
      const oCap = (oDef?.cargoCapacity ?? 6) * this.techModifiers.robotCargoMult;
      if (other.jobSourceId !== null) {
        const key = `${other.jobSourceId}:${other.cargoResource}`;
        reservedPickupByKey.set(key, (reservedPickupByKey.get(key) ?? 0) + oCap);
      }
      if (other.jobDestId !== null) {
        const fKey = `${other.jobDestId}:${other.cargoResource}`;
        reservedFeedByKey.set(fKey, (reservedFeedByKey.get(fKey) ?? 0) + oCap);
      }
    }

    for (const r of sortedRobots) {
      const rDef = this.data.robotsById.get(r.defId);
      if (!rDef) continue;

      if (r.state === "idle") {
        if (r.cargoResource && r.cargoAmount > 0.1) {
          const depot = this.findDepotTarget(r.face, r.x, r.y);
          if (depot) {
            const dDef = this.data.buildingsById.get(depot.defId)!;
            const adj = findNearestAdjacentCell(
              r.face,
              r.x,
              r.y,
              depot.face,
              depot.x,
              depot.y,
              dDef.footprint[0],
              dDef.footprint[1],
              blocked,
            );
            if (adj) {
              r.jobDestId = depot.id;
              r.state = "to_dropoff";
              r.path = findGridPath(r.face, r.x, r.y, adj.face, adj.x, adj.y, blocked);
            }
          }
          continue;
        }

        let bestSource: BuildingEntity | null = null;
        let bestRes: ResourceId | null = null;
        let bestScore = -Infinity;

        for (const b of sortedBuildings) {
          const bDef = this.data.buildingsById.get(b.defId)!;
          const cap = Math.max(1, bDef.bufferCapacity);
          for (const [resKey, amt] of Object.entries(b.outputBuffer)) {
            const resId = resKey as ResourceId;
            const reserved = reservedPickupByKey.get(`${b.id}:${resId}`) ?? 0;
            const available = (amt ?? 0) - reserved;
            if (available < 2) continue;
            const prio = this.logisticsPriorities[resId] ?? 2;
            const dist = planetSurfaceDistanceCells(r.face, r.x + 0.5, r.y + 0.5, b.face, b.x + 0.5, b.y + 0.5);
            const score = prio * 100 + (available / cap) * 40 - dist;
            if (score > bestScore) {
              bestScore = score;
              bestSource = b;
              bestRes = resId;
            }
          }
        }

        if (!bestSource) {
          let bestFeed: { depot: BuildingEntity; dest: BuildingEntity; resId: ResourceId; score: number } | null =
            null;
          for (const b of sortedBuildings) {
            const bDef = this.data.buildingsById.get(b.defId)!;
            if (!b.online || b.defId === "hope_shuttle" || b.defId === "storage_depot") continue;
            if (Object.keys(bDef.outputsPerSol).length === 0) continue;
            for (const [resKey] of Object.entries(bDef.inputsPerSol)) {
              const resId = resKey as ResourceId;
              const currentIn = b.inputBuffer[resId] ?? 0;
              const incoming = reservedFeedByKey.get(`${b.id}:${resId}`) ?? 0;
              const depot = this.findDepotTarget(b.face, b.x, b.y);
              if (currentIn + incoming < 10 && depot && depot.id !== b.id && (this.resources[resId] ?? 0) >= 4) {
                const prio = this.logisticsPriorities[resId] ?? 2;
                const dist = planetSurfaceDistanceCells(
                  r.face,
                  r.x + 0.5,
                  r.y + 0.5,
                  depot.face,
                  depot.x + 0.5,
                  depot.y + 0.5,
                );
                const score = prio * 100 - dist;
                if (!bestFeed || score > bestFeed.score) {
                  bestFeed = { depot, dest: b, resId, score };
                }
              }
            }
          }
          if (bestFeed) {
            const dDef = this.data.buildingsById.get(bestFeed.depot.defId)!;
            const adj = findNearestAdjacentCell(
              r.face,
              r.x,
              r.y,
              bestFeed.depot.face,
              bestFeed.depot.x,
              bestFeed.depot.y,
              dDef.footprint[0],
              dDef.footprint[1],
              blocked,
            );
            if (adj) {
              r.jobSourceId = bestFeed.depot.id;
              r.jobDestId = bestFeed.dest.id;
              r.cargoResource = bestFeed.resId;
              r.state = "to_pickup";
              r.path = findGridPath(r.face, r.x, r.y, adj.face, adj.x, adj.y, blocked);
              const myCap = rDef.cargoCapacity * this.techModifiers.robotCargoMult;
              const fKey = `${bestFeed.dest.id}:${bestFeed.resId}`;
              reservedFeedByKey.set(fKey, (reservedFeedByKey.get(fKey) ?? 0) + myCap);
            }
          }
          continue;
        }

        if (bestSource && bestRes) {
          let dest: BuildingEntity | null = null;
          for (const b of sortedBuildings) {
            if (b.id === bestSource.id || !b.online) continue;
            const bDef = this.data.buildingsById.get(b.defId)!;
            if (Object.keys(bDef.outputsPerSol).length === 0) continue;
            if ((bDef.inputsPerSol[bestRes] ?? 0) > 0 && (b.inputBuffer[bestRes] ?? 0) < bDef.bufferCapacity * 0.7) {
              dest = b;
              break;
            }
          }
          if (!dest) {
            dest = this.findDepotTarget(bestSource.face, bestSource.x, bestSource.y);
          }
          if (dest) {
            const sDef = this.data.buildingsById.get(bestSource.defId)!;
            const adj = findNearestAdjacentCell(
              r.face,
              r.x,
              r.y,
              bestSource.face,
              bestSource.x,
              bestSource.y,
              sDef.footprint[0],
              sDef.footprint[1],
              blocked,
            );
            if (adj) {
              r.jobSourceId = bestSource.id;
              r.jobDestId = dest.id;
              r.cargoResource = bestRes;
              r.state = "to_pickup";
              r.path = findGridPath(r.face, r.x, r.y, adj.face, adj.x, adj.y, blocked);
              const myCap = rDef.cargoCapacity * this.techModifiers.robotCargoMult;
              const pKey = `${bestSource.id}:${bestRes}`;
              reservedPickupByKey.set(pKey, (reservedPickupByKey.get(pKey) ?? 0) + myCap);
            }
          }
        }
      }

      const activeStorm =
        this.weather.phase === "active" && this.weather.type
          ? this.weatherById.get(this.weather.type) ?? null
          : null;
      const stormRobotSpeed = activeStorm ? activeStorm.robotSpeedMultiplier : 1;
      const humanoidBonus = r.defId === "humanoid_ai" ? this.techModifiers.humanoidEfficiencyMult : 1;
      const stepDist =
        (rDef.speedCellsPerSec * this.techModifiers.robotSpeedMult * humanoidBonus * stormRobotSpeed) /
        SIM_TICK_HZ;
      const effectiveCargo = rDef.cargoCapacity * this.techModifiers.robotCargoMult * humanoidBonus;
      if (r.path.length > 0) {
        const nextNode = r.path[0]!;
        const moved = advanceAlongPlanetSurface(
          r.face,
          r.x,
          r.y,
          nextNode.face,
          nextNode.x,
          nextNode.y,
          stepDist,
        );
        r.face = moved.face;
        r.x = moved.x;
        r.y = moved.y;
        if (!moved.arrived) {
          r.heading = moved.heading;
        } else {
          r.path.shift();
        }
      }

      if (r.path.length === 0 && r.state === "to_pickup") {
        const src = r.jobSourceId ? this.buildings.get(r.jobSourceId) : null;
        const dst = r.jobDestId ? this.buildings.get(r.jobDestId) : null;
        const resId = r.cargoResource;
        if (!src || !dst || !resId) {
          r.state = "idle";
          r.cargoResource = null;
          continue;
        }
        const isDepotSource = src.defId === "storage_depot" || src.defId === "hope_shuttle";
        if (isDepotSource) {
          const avail = this.resources[resId] ?? 0;
          const take = Math.min(effectiveCargo, avail);
          this.resources[resId] = Number((avail - take).toFixed(4));
          r.cargoAmount = Number(take.toFixed(4));
        } else {
          const avail = src.outputBuffer[resId] ?? 0;
          const take = Math.min(effectiveCargo, avail);
          src.outputBuffer[resId] = Number((avail - take).toFixed(4));
          r.cargoAmount = Number(take.toFixed(4));
        }

        if (r.cargoAmount <= 0.01) {
          r.state = "idle";
          r.cargoResource = null;
          r.cargoAmount = 0;
          continue;
        }

        const dDef = this.data.buildingsById.get(dst.defId)!;
        const adj = findNearestAdjacentCell(
          r.face,
          r.x,
          r.y,
          dst.face,
          dst.x,
          dst.y,
          dDef.footprint[0],
          dDef.footprint[1],
          blocked,
        );
        if (adj) {
          r.state = "to_dropoff";
          r.path = findGridPath(r.face, r.x, r.y, adj.face, adj.x, adj.y, blocked);
        } else {
          r.state = "idle";
        }
      } else if (r.path.length === 0 && r.state === "to_dropoff") {
        const dst = r.jobDestId ? this.buildings.get(r.jobDestId) : null;
        const resId = r.cargoResource;
        if (dst && resId && r.cargoAmount > 0) {
          const isDepot = dst.defId === "storage_depot" || dst.defId === "hope_shuttle";
          if (isDepot) {
            this.resources[resId] = Number(((this.resources[resId] ?? 0) + r.cargoAmount).toFixed(4));
          } else {
            dst.inputBuffer[resId] = Number(((dst.inputBuffer[resId] ?? 0) + r.cargoAmount).toFixed(4));
          }
        }
        r.cargoResource = null;
        r.cargoAmount = 0;
        r.jobSourceId = null;
        r.jobDestId = null;
        r.state = "idle";
      }

      // Autonomous field repair for engineer_bot and humanoid_ai when idle
      if (r.state === "idle" && rDef.capabilities.includes("repair")) {
        const repairAmt = (12 * this.techModifiers.repairSpeedMult * humanoidBonus) / SIM_TICK_HZ;
        for (const b of sortedBuildings) {
          const bDef = this.data.buildingsById.get(b.defId)!;
          const maxHp = this.getEffectiveMaxHp(bDef.maxHp);
          if (b.hp < maxHp || b.faulted) {
            const dist = planetSurfaceDistanceCells(r.face, r.x + 0.5, r.y + 0.5, b.face, b.x + 0.5, b.y + 0.5);
            if (dist <= 16) {
              b.hp = Number(Math.min(maxHp, b.hp + repairAmt).toFixed(2));
              if (b.faulted && b.hp >= maxHp * 0.5) {
                b.faulted = false;
              }
              break;
            }
          }
        }
      }
    }
  }

  private stepStormHazards(activeDef: WeatherDef | null, ticksPerSol: number): void {
    if (!activeDef) return;
    const sorted = [...this.buildings.values()].sort((a, b) => a.id - b.id);
    const wearFactor = this.techModifiers.stormDamageTakenMult / ticksPerSol;

    for (const b of sorted) {
      const def = this.data.buildingsById.get(b.defId)!;
      const maxHp = this.getEffectiveMaxHp(def.maxHp);
      const minHp = b.defId === "hope_shuttle" ? maxHp * 0.1 : 0;
      if (activeDef.buildingWearPerSol > 0 && b.hp > minHp) {
        const dmg = activeDef.buildingWearPerSol * wearFactor;
        b.hp = Number(Math.max(minHp, b.hp - dmg).toFixed(3));
      }
      if (
        activeDef.electronicsFaultChancePerSol > 0 &&
        b.defId !== "hope_shuttle" &&
        b.online &&
        !b.faulted &&
        def.powerKw < 0
      ) {
        const chance = activeDef.electronicsFaultChancePerSol / ticksPerSol;
        if (this.prng.next() < chance) {
          b.faulted = true;
        }
      }
    }
  }

  private stepShuttle(ticksPerSol: number): void {
    const dtSols = 1 / ticksPerSol;
    if (this.shuttle.alignmentOpen) {
      const rem = this.shuttle.windowRemainingSols - dtSols;
      if (rem <= 0) {
        this.shuttle.alignmentOpen = false;
        this.shuttle.windowRemainingSols = 0;
        this.shuttle.nextWindowInSols = 26;
      } else {
        this.shuttle.windowRemainingSols = rem;
      }
    } else {
      const nextIn = this.shuttle.nextWindowInSols - dtSols;
      if (nextIn <= 0) {
        this.shuttle.alignmentOpen = true;
        this.shuttle.windowRemainingSols = 4;
        this.shuttle.nextWindowInSols = 0;
      } else {
        this.shuttle.nextWindowInSols = nextIn;
      }
    }

    if (this.shuttle.phase === "outbound") {
      const rem = this.shuttle.remainingSols - dtSols;
      if (rem <= 1e-6) {
        this.shuttle.phase = "returning";
        this.shuttle.remainingSols = 12;
      } else {
        this.shuttle.remainingSols = rem;
      }
    } else if (this.shuttle.phase === "returning") {
      const rem = this.shuttle.remainingSols - dtSols;
      if (rem <= 1e-6) {
        this.shuttle.phase = "idle";
        this.shuttle.remainingSols = 0;
        this.shuttle.roundTripsCompleted += 1;

        if (this.shuttle.rewardBundle === "supplies") {
          this.resources.electronics = Number(((this.resources.electronics ?? 0) + 45).toFixed(4));
          this.resources.rare_metals = Number(((this.resources.rare_metals ?? 0) + 30).toFixed(4));
          this.resources.aluminum = Number(((this.resources.aluminum ?? 0) + 60).toFixed(4));
        } else if (this.shuttle.rewardBundle === "science_data") {
          this.science = Number((this.science + 120).toFixed(4));
        } else if (this.shuttle.rewardBundle === "colonists") {
          const pad =
            [...this.buildings.values()].find((b) => b.defId === "landing_pad" || b.defId === "hope_shuttle") ??
            [...this.buildings.values()][0];
          const roles: ColonistRole[] = ["engineer", "scientist", "botanist", "medic"];
          for (let i = 0; i < 3; i++) {
            const id = this.nextEntityId++;
            this.colonists.set(id, {
              id,
              name: `Earth Arrival ${id}`,
              sex: i % 2 === 0 ? "F" : "M",
              role: roles[i % roles.length]!,
              hp: 100,
              mh: 90,
              alive: true,
              helmetOn: true,
              face: pad ? pad.face : 0,
              x: pad ? pad.x + 0.5 : 23.5,
              y: pad ? pad.y + 0.5 : 23.5,
              heading: 0,
              state: "sheltered",
              assignedBuildingId: null,
              inShelterId: pad ? pad.id : null,
              causeOfDeath: null,
            });
          }
        }
      } else {
        this.shuttle.remainingSols = rem;
      }
    }
  }

  private stepConstruction(): void {
    const engineers = [...this.robots.values()].filter(
      (r) => r.defId === "engineer_bot" || r.defId === "humanoid_ai",
    );
    const sorted = [...this.buildings.values()].sort((a, b) => a.id - b.id);
    for (const b of sorted) {
      if (!b.deconstructing && b.constructionProgress >= 1) continue;
      const def = this.data.buildingsById.get(b.defId);
      if (!def) continue;
      const hasNearbyEngineer = engineers.some(
        (r) => planetSurfaceDistanceCells(r.face, r.x, r.y, b.face, b.x, b.y) <= 16,
      );
      const engineerMult = hasNearbyEngineer ? 1.5 : 1;
      if (b.deconstructing) {
        const durationSec = 1.5 + def.tier;
        const delta = (this.techModifiers.repairSpeedMult * engineerMult) / (durationSec * SIM_TICK_HZ);
        const next = b.constructionProgress - delta;
        if (next <= 0.001) {
          for (const [resKey, amt] of Object.entries(def.cost)) {
            const id = resKey as ResourceId;
            const refund = Math.max(1, Math.floor((amt ?? 0) * 0.65));
            this.resources[id] = Number(((this.resources[id] ?? 0) + refund).toFixed(4));
          }
          this.removeBuildingInternal(b);
        } else {
          b.constructionProgress = Number(next.toFixed(4));
        }
        continue;
      }
      const durationSec = 2 + def.tier * 1.5;
      const delta = (this.techModifiers.repairSpeedMult * engineerMult) / (durationSec * SIM_TICK_HZ);
      const next = b.constructionProgress + delta;
      b.constructionProgress = next >= 0.999 ? 1 : Number(next.toFixed(4));
    }
  }

  step(): void {
    this.tick += 1;
    const ticksPerSol = WORLD_PRESETS[this.preset].ticksPerSol;
    if (this.tick % ticksPerSol === 0) {
      this.prng.next();
      if ((this.resources.oxygen ?? 0) > 1) {
        this.counters.positiveO2Sols += 1;
      }
    }

    let commTowerLevel = 0;
    for (const b of this.buildings.values()) {
      if (b.defId === "comm_tower" && b.online && b.level > commTowerLevel) {
        commTowerLevel = b.level;
      }
    }
    const weatherOut = stepWeather({
      state: this.weather,
      weatherDefs: this.data.weather,
      weatherById: this.weatherById,
      ticksPerSol,
      prng: this.prng,
      commTowerLevel,
      stormWarningBonus: this.techModifiers.stormWarningBonus + this.artifactModifiers.stormWarningBonus,
    });
    this.weather = weatherOut.state;

    if (this.prevWeatherPhase !== "active" && this.weather.phase === "active") {
      this.deathsAtStormStart = [...this.colonists.values()].filter((c) => !c.alive).length;
    } else if (this.prevWeatherPhase === "active" && this.weather.phase === "clear") {
      this.counters.stormsSurvived += 1;
      const deathsNow = [...this.colonists.values()].filter((c) => !c.alive).length;
      if (this.prevWeatherType === "solar_flare" && deathsNow === this.deathsAtStormStart) {
        this.counters.solarFlareZeroCasualties += 1;
      }
    }
    this.prevWeatherPhase = this.weather.phase;
    this.prevWeatherType = this.weather.type;

    this.stepStormHazards(weatherOut.activeDef, ticksPerSol);
    this.stepShuttle(ticksPerSol);
    this.stepConstruction();

    this.refreshPowerGrid(true);

    const staffableBuildings = [...this.buildings.values()].map((b) => ({
      id: b.id,
      def: this.data.buildingsById.get(b.defId)!,
      face: b.face,
      x: b.x,
      y: b.y,
      online: b.online,
    }));
    const colOut = stepColonists(
      [...this.colonists.values()],
      staffableBuildings,
      this.resources,
      ticksPerSol,
      this.isDaytime(),
      {
        waterConsumptionMult: this.techModifiers.waterConsumptionMult,
        oxygenConsumptionMult: this.techModifiers.oxygenConsumptionMult,
        radiationDamageMult: this.techModifiers.radiationDamageMult,
        mhRecoveryMult: this.techModifiers.mhRecoveryMult + this.artifactModifiers.mhRecoveryBonus,
        colonistEfficiencyMult: this.techModifiers.colonistEfficiencyMult,
        stormAlert: this.weather.phase !== "clear",
        radiationPerSol: weatherOut.activeDef?.radiationPerSol ?? 0,
      },
    );
    this.staffingMultipliers = colOut.staffingMultiplier;
    this.housingCapacity = colOut.housingCapacity;
    this.counters.deaths = [...this.colonists.values()].filter((c) => !c.alive).length;

    // Martian children growth when co_children is unlocked & family_quarters is online
    if (this.tick % ticksPerSol === 0 && this.unlockedTech.has("co_children")) {
      const quarters = [...this.buildings.values()].find(
        (b) => b.defId === "family_quarters" && b.online,
      );
      if (quarters && colOut.aliveCount < this.housingCapacity && colOut.aliveCount >= 2) {
        if (this.prng.next() < 0.25) {
          const id = this.nextEntityId++;
          const roles: ColonistRole[] = ["worker", "engineer", "scientist", "botanist"];
          this.colonists.set(id, {
            id,
            name: `Martian ${id}`,
            sex: id % 2 === 0 ? "F" : "M",
            role: roles[id % roles.length]!,
            hp: 100,
            mh: 95,
            alive: true,
            helmetOn: true,
            face: quarters.face,
            x: quarters.x + 0.5,
            y: quarters.y + 0.5,
            heading: 0,
            state: "sheltered",
            assignedBuildingId: null,
            inShelterId: quarters.id,
            causeOfDeath: null,
          });
          this.counters.childrenBorn += 1;
          this.counters.childrenMatured += 1;
        }
      }
    }

    this.stepProduction();
    this.stepRobots();

    const sol = Math.floor(this.tick / ticksPerSol) + 1;
    evaluateAchievements(
      {
        sol,
        counters: this.counters,
        connectedBuildings: [...this.buildings.values()].filter((b) => b.online).length,
        powerSupplyKw: this.powerStats.supplyKw,
        activeRobots: this.robots.size,
        robotDefIds: new Set([...this.robots.values()].map((r) => r.defId)),
        buildingDefIds: new Set([...this.buildings.values()].map((b) => b.defId)),
        activeBuildings: this.buildings.size,
        hopeScrapped: this.hopeScrapped,
        shuttleRoundTrips: this.shuttle.roundTripsCompleted,
        returnedCrewCount: this.shuttle.returnedCrewCount,
        artifactsFound: this.discoveredArtifacts.size,
        unlockedTech: this.unlockedTech,
        techById: this.data.techById,
      },
      this.data.achievements,
      this.unlockedAchievements,
    );
  }

  getSummary(): SimSnapshotSummary {
    const presetCfg = WORLD_PRESETS[this.preset];
    const sol = Math.floor(this.tick / presetCfg.ticksPerSol) + 1;
    const solProgress = (this.tick % presetCfg.ticksPerSol) / presetCfg.ticksPerSol;
    const isDay = solProgress < presetCfg.dayRatio;

    const colonists: ColonistSnapshot[] = [...this.colonists.values()]
      .sort((a, b) => a.id - b.id)
      .map((c) => ({
        id: c.id,
        name: c.name,
        sex: c.sex,
        role: c.role,
        hp: Number(c.hp.toFixed(1)),
        mh: Number(c.mh.toFixed(1)),
        efficiency: c.alive ? colonistEfficiency(c.hp, c.mh) : 0,
        alive: c.alive,
        helmetOn: c.helmetOn,
        face: c.face,
        x: c.x,
        y: c.y,
        heading: c.heading,
        state: c.state,
        assignedBuildingId: c.assignedBuildingId,
        inShelterId: c.inShelterId,
        causeOfDeath: c.causeOfDeath,
      }));

    const aliveColonists = colonists.filter((c) => c.alive).length;

    const resourceRates: ResourceRateMap = {};
    for (const b of this.buildings.values()) {
      if (!b.online || b.efficiency <= 0) continue;
      const def = this.data.buildingsById.get(b.defId);
      if (!def) continue;
      const l3Mult = b.level === 3 ? 1 + this.techModifiers.l3BonusOutput : 1;
      const lvlMult = levelThroughputMult(b.level) * l3Mult;
      const scale = lvlMult * b.efficiency;
      for (const [rk, perSol] of Object.entries(def.inputsPerSol)) {
        const id = rk as ResourceId;
        resourceRates[id] = (resourceRates[id] ?? 0) - (perSol ?? 0) * scale;
      }
      for (const [rk, perSol] of Object.entries(def.outputsPerSol)) {
        const id = rk as ResourceId;
        let yieldMult = 1;
        if (id === "food") yieldMult *= this.techModifiers.foodOutputMult;
        if (id === "ice") yieldMult *= 1 + this.artifactModifiers.iceYieldBonus;
        if (def.category === "chemistry") yieldMult *= this.techModifiers.chemistryYieldMult;
        if (id === "electronics") yieldMult *= this.techModifiers.electronicsYieldMult;
        if (id === "fuel") yieldMult *= this.techModifiers.fuelYieldMult;
        if (id === "rare_metals") yieldMult *= this.techModifiers.rareMetalsYieldMult;
        resourceRates[id] = (resourceRates[id] ?? 0) + (perSol ?? 0) * scale * yieldMult;
      }
    }
    if (aliveColonists > 0) {
      resourceRates.oxygen =
        (resourceRates.oxygen ?? 0) - aliveColonists * this.techModifiers.oxygenConsumptionMult;
      resourceRates.water =
        (resourceRates.water ?? 0) - aliveColonists * this.techModifiers.waterConsumptionMult;
      resourceRates.food = (resourceRates.food ?? 0) - aliveColonists;
    }
    for (const rk of Object.keys(resourceRates) as ResourceId[]) {
      const val = resourceRates[rk];
      if (val !== undefined) {
        resourceRates[rk] = Number(val.toFixed(1));
      }
    }

    const buildings: BuildingSnapshot[] = [...this.buildings.values()]
      .sort((a, b) => a.id - b.id)
      .map((b) => {
        const def = this.data.buildingsById.get(b.defId)!;
        return {
          id: b.id,
          defId: b.defId,
          face: b.face,
          x: b.x,
          y: b.y,
          level: b.level,
          hp: Number(b.hp.toFixed(1)),
          maxHp: this.getEffectiveMaxHp(def.maxHp),
          constructionProgress: b.constructionProgress,
          deconstructing: b.deconstructing,
          faulted: b.faulted,
          ownerId: b.ownerId,
          online: b.online,
          efficiency: b.efficiency,
          statusReason: b.statusReason,
          inputBuffer: { ...b.inputBuffer },
          outputBuffer: { ...b.outputBuffer },
        };
      });

    const robots: RobotSnapshot[] = [...this.robots.values()]
      .sort((a, b) => a.id - b.id)
      .map((r) => ({
        id: r.id,
        defId: r.defId,
        face: r.face,
        x: r.x,
        y: r.y,
        heading: r.heading,
        state: r.state,
        cargoResource: r.cargoResource,
        cargoAmount: r.cargoAmount,
        ownerId: r.ownerId,
      }));

    return {
      tick: this.tick,
      sol,
      solProgress,
      isDay,
      speed: this.speed,
      seed: this.seed,
      preset: this.preset,
      colonyFailed: aliveColonists === 0,
      buildingCount: this.buildings.size,
      colonistCount: aliveColonists,
      housingCapacity: this.housingCapacity,
      science: Number(this.science.toFixed(1)),
      sciencePerSol: this.sciencePerSol,
      unlockedTech: [...this.unlockedTech].sort(),
      weather: { ...this.weather },
      shuttle: { ...this.shuttle },
      hopeScrapped: this.hopeScrapped,
      discoveredArtifacts: [...this.discoveredArtifacts].sort(),
      unlockedAchievements: [...this.unlockedAchievements].sort(),
      resources: { ...this.resources },
      resourceRates,
      logisticsPriorities: { ...this.logisticsPriorities },
      power: { ...this.powerStats },
      buildings,
      robots,
      colonists,
      cables: this.cables,
    };
  }

  toSave(savedAtIso: string, name?: string, thumbnailBase64?: string | null): SaveFile {
    const presetCfg = WORLD_PRESETS[this.preset];
    const sol = Math.floor(this.tick / presetCfg.ticksPerSol) + 1;
    const buildings = [...this.buildings.values()].sort((a, b) => a.id - b.id);
    const robots = [...this.robots.values()].sort((a, b) => a.id - b.id);
    const colonists = [...this.colonists.values()].sort((a, b) => a.id - b.id);
    const aliveCount = colonists.filter((c) => c.alive).length;

    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      savedAt: savedAtIso,
      meta: {
        name: name ?? `Colony Sol ${sol}`,
        sol,
        colonists: aliveCount,
        buildings: buildings.length,
        thumbnailBase64: thumbnailBase64 ?? null,
      },
      world: {
        seed: this.seed,
        preset: this.preset,
        tick: this.tick,
        prngState: this.prng.getState(),
        nextEntityId: this.nextEntityId,
        speed: this.speed,
        batteryKwh: this.batteryKwh,
        science: this.science,
        unlockedTech: [...this.unlockedTech].sort(),
        weather: { ...this.weather },
        shuttle: { ...this.shuttle },
        hopeScrapped: this.hopeScrapped,
        discoveredArtifacts: [...this.discoveredArtifacts].sort(),
        unlockedAchievements: [...this.unlockedAchievements].sort(),
        counters: { ...this.counters },
        resources: { ...this.resources },
        logisticsPriorities: { ...this.logisticsPriorities },
        buildings: buildings.map((b) => ({
          id: b.id,
          defId: b.defId,
          face: b.face,
          x: b.x,
          y: b.y,
          level: b.level,
          hp: b.hp,
          constructionProgress: b.constructionProgress,
          deconstructing: b.deconstructing,
          faulted: b.faulted,
          ownerId: b.ownerId,
          inputBuffer: { ...b.inputBuffer },
          outputBuffer: { ...b.outputBuffer },
        })),
        robots: robots.map((r) => ({
          id: r.id,
          defId: r.defId,
          face: r.face,
          x: r.x,
          y: r.y,
          heading: r.heading,
          ownerId: r.ownerId,
          state: r.state,
          cargoResource: r.cargoResource,
          cargoAmount: r.cargoAmount,
          jobSourceId: r.jobSourceId,
          jobDestId: r.jobDestId,
          path: r.path.map((pt) => ({ face: pt.face, x: pt.x, y: pt.y })),
        })),
        colonists: colonists.map((c) => ({
          id: c.id,
          name: c.name,
          sex: c.sex,
          role: c.role,
          hp: c.hp,
          mh: c.mh,
          alive: c.alive,
          helmetOn: c.helmetOn,
          face: c.face,
          x: c.x,
          y: c.y,
          heading: c.heading,
          state: c.state,
          assignedBuildingId: c.assignedBuildingId,
          inShelterId: c.inShelterId,
          causeOfDeath: c.causeOfDeath,
        })),
      },
    };
  }

  static fromSave(data: GameDataBundle, save: SaveFile): SimEngine {
    const engine = new SimEngine(data, save.world.seed, save.world.preset);
    engine.tick = save.world.tick;
    engine.prng.setState(save.world.prngState);
    engine.nextEntityId = save.world.nextEntityId;
    engine.speed = save.world.speed;
    engine.batteryKwh = save.world.batteryKwh;
    engine.science = save.world.science ?? 0;
    engine.unlockedTech = new Set(save.world.unlockedTech ?? []);
    engine.techModifiers = computeTechModifiers(engine.unlockedTech, data.techById);
    if (save.world.weather) {
      engine.weather = { ...save.world.weather };
    }
    if (save.world.shuttle) {
      engine.shuttle = { ...save.world.shuttle };
    }
    engine.hopeScrapped = save.world.hopeScrapped ?? false;
    engine.discoveredArtifacts = new Set(save.world.discoveredArtifacts ?? []);
    engine.artifactModifiers = computeArtifactModifiers(
      engine.discoveredArtifacts,
      engine.artifactsById,
    );
    engine.unlockedAchievements = new Set(save.world.unlockedAchievements ?? []);
    if (save.world.counters) {
      engine.counters = { ...save.world.counters };
    }
    engine.logisticsPriorities = {
      ...DEFAULT_PRIORITIES,
      ...(save.world.logisticsPriorities ?? {}),
    };
    engine.buildings.clear();
    engine.occupiedCells.clear();
    engine.robots.clear();
    engine.colonists.clear();

    for (const key of Object.keys(engine.resources) as ResourceId[]) {
      engine.resources[key] = save.world.resources[key] ?? 0;
    }

    for (const b of save.world.buildings) {
      const def = data.buildingsById.get(b.defId);
      if (!def) throw new Error(`Save references unknown building "${b.defId}"`);
      engine.buildings.set(b.id, {
        ...b,
        constructionProgress: b.constructionProgress ?? 1,
        deconstructing: b.deconstructing ?? false,
        faulted: b.faulted ?? false,
        online: true,
        efficiency: 1,
        statusReason: "ok",
        inputBuffer: { ...b.inputBuffer },
        outputBuffer: { ...b.outputBuffer },
      });
      const [w, h] = def.footprint;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          engine.occupiedCells.set(planetCellKey(b.face, b.x + dx, b.y + dy), b.id);
        }
      }
    }

    for (const r of save.world.robots) {
      engine.robots.set(r.id, {
        ...r,
        path: r.path.map((pt) => ({ face: pt.face, x: pt.x, y: pt.y })),
      });
    }

    for (const c of save.world.colonists) {
      engine.colonists.set(c.id, {
        id: c.id,
        name: c.name,
        sex: c.sex,
        role: c.role,
        hp: c.hp,
        mh: c.mh,
        alive: c.alive,
        helmetOn: c.helmetOn ?? true,
        face: c.face,
        x: c.x,
        y: c.y,
        heading: c.heading ?? 0,
        state: c.state ?? (c.alive ? "sheltered" : "dead"),
        assignedBuildingId: c.assignedBuildingId ?? null,
        inShelterId: c.inShelterId ?? null,
        causeOfDeath: c.causeOfDeath ?? null,
      });
    }

    engine.refreshPowerGrid(false);
    return engine;
  }

  hashState(): string {
    const canonical = this.toSave("deterministic").world;
    return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  }
}
