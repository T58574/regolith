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
  type ResourceId,
  type RobotSnapshot,
  type SaveFile,
  type SimSnapshotSummary,
  type SpeedMultiplier,
  type WorldPresetId,
} from "@marscolony/shared";
import type { GameDataBundle } from "../dataLoader.js";
import { findGridPath, findNearestAdjacentCell } from "./astar.js";
import { colonistEfficiency, stepColonists, type ColonistEntity } from "./colonists.js";
import { solvePowerGrid } from "./power.js";

export interface BuildingEntity {
  id: number;
  defId: string;
  face: PlanetFace;
  x: number;
  y: number;
  level: 1 | 2 | 3;
  hp: number;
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
      hp: def.maxHp,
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

  isDaytime(): boolean {
    const presetCfg = WORLD_PRESETS[this.preset];
    const solProgress = (this.tick % presetCfg.ticksPerSol) / presetCfg.ticksPerSol;
    return solProgress < presetCfg.dayRatio;
  }

  private refreshPowerGrid(advanceBattery = true): void {
    const inputs = [...this.buildings.values()].map((b) => ({
      id: b.id,
      def: this.data.buildingsById.get(b.defId)!,
      face: b.face,
      x: b.x,
      y: b.y,
      level: b.level,
      hp: b.hp,
    }));
    const solved = solvePowerGrid(inputs, this.isDaytime(), this.batteryKwh);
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
      const hpRatio = Math.max(0, Math.min(1, b.hp / def.maxHp));

      if (!connected) {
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
        for (const [resKey, amount] of Object.entries(def.cost)) {
          const id = resKey as ResourceId;
          if ((this.resources[id] ?? 0) < (amount ?? 0)) {
            return { ok: false, reason: `insufficient_${id}` };
          }
        }
        for (const [resKey, amount] of Object.entries(def.cost)) {
          const id = resKey as ResourceId;
          this.resources[id] = Number(((this.resources[id] ?? 0) - (amount ?? 0)).toFixed(4));
        }
        const created = this.placeBuildingInternal(def.id, intent.face, intent.x, intent.y, playerId);
        this.lastUndoByPlayer.set(playerId, {
          kind: "build",
          entityId: created.id,
          refundCost: { ...def.cost },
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
        const mult = entity.level === 1 ? 0.35 : 0.45;
        const upgradeCost: ResourceAmountMap = {};
        for (const [resKey, baseAmt] of Object.entries(def.cost)) {
          const id = resKey as ResourceId;
          const req = Math.ceil((baseAmt ?? 0) * mult);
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
        this.removeBuildingInternal(entity);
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
      default:
        return { ok: true };
    }
  }

  private stepProduction(): void {
    const ticksPerSol = WORLD_PRESETS[this.preset].ticksPerSol;
    const sorted = [...this.buildings.values()].sort((a, b) => a.id - b.id);

    for (const b of sorted) {
      const def = this.data.buildingsById.get(b.defId)!;
      const outEntries = Object.entries(def.outputsPerSol);
      if (outEntries.length === 0) continue;
      if (!b.online || b.efficiency <= 0) continue;

      let crewMult = 1;
      if (def.crewSlots > 0) {
        crewMult = this.staffingMultipliers.get(b.id) ?? 0;
        if (crewMult <= 0) {
          b.statusReason = "no_crew";
          continue;
        }
      }

      const cap = def.bufferCapacity * levelThroughputMult(b.level);
      if (sumBuffer(b.outputBuffer) >= cap) {
        b.statusReason = "output_full";
        continue;
      }

      const scale = (levelThroughputMult(b.level) * b.efficiency * crewMult) / ticksPerSol;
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
        const produced = (perSol ?? 0) * scale;
        const room = Math.max(0, cap - sumBuffer(b.outputBuffer));
        const added = Math.min(room, produced);
        b.outputBuffer[resId] = Number(((b.outputBuffer[resId] ?? 0) + added).toFixed(4));
      }
    }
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
            if ((amt ?? 0) < 2) continue;
            const resId = resKey as ResourceId;
            const prio = this.logisticsPriorities[resId] ?? 2;
            const dist = planetSurfaceDistanceCells(r.face, r.x + 0.5, r.y + 0.5, b.face, b.x + 0.5, b.y + 0.5);
            const score = prio * 100 + ((amt ?? 0) / cap) * 40 - dist;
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
              const depot = this.findDepotTarget(b.face, b.x, b.y);
              if (currentIn < 10 && depot && depot.id !== b.id && (this.resources[resId] ?? 0) >= 4) {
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
            }
          }
        }
      }

      const stepDist = rDef.speedCellsPerSec / SIM_TICK_HZ;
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
          const take = Math.min(rDef.cargoCapacity, avail);
          this.resources[resId] = Number((avail - take).toFixed(4));
          r.cargoAmount = Number(take.toFixed(4));
        } else {
          const avail = src.outputBuffer[resId] ?? 0;
          const take = Math.min(rDef.cargoCapacity, avail);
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
    }
  }

  step(): void {
    this.tick += 1;
    const ticksPerSol = WORLD_PRESETS[this.preset].ticksPerSol;
    if (this.tick % ticksPerSol === 0) {
      this.prng.next();
    }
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
    );
    this.staffingMultipliers = colOut.staffingMultiplier;
    this.housingCapacity = colOut.housingCapacity;

    this.stepProduction();
    this.stepRobots();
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
          hp: b.hp,
          maxHp: def.maxHp,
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
      resources: { ...this.resources },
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
