import crypto from "node:crypto";
import {
  GRID_SIZE_CELLS,
  Mulberry32,
  SAVE_SCHEMA_VERSION,
  WORLD_PRESETS,
  cellKey,
  isFootprintInBounds,
  type ClientIntent,
  type ColonistRole,
  type ResourceAmountMap,
  type ResourceId,
  type SaveFile,
  type SimSnapshotSummary,
  type SpeedMultiplier,
  type WorldPresetId,
} from "@marscolony/shared";
import type { GameDataBundle } from "../dataLoader.js";

export interface BuildingEntity {
  id: number;
  defId: string;
  x: number;
  y: number;
  level: 1 | 2 | 3;
  hp: number;
  ownerId: string;
}

export interface ColonistEntity {
  id: number;
  name: string;
  sex: "M" | "F";
  role: ColonistRole;
  hp: number;
  mh: number;
  alive: boolean;
}

export interface IntentResult {
  ok: boolean;
  reason?: string;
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
  iron: 120,
  silicon: 80,
  aluminum: 50,
  rare_metals: 20,
  electronics: 24,
  fuel: 20,
  rare_ore: 0,
};

export class SimEngine {
  readonly data: GameDataBundle;
  readonly seed: number;
  readonly preset: WorldPresetId;
  private prng: Mulberry32;
  private tick = 0;
  private nextEntityId = 1;
  private speed: SpeedMultiplier = 1;
  private resources: Record<ResourceId, number>;
  private buildings = new Map<number, BuildingEntity>();
  private occupiedCells = new Map<number, number>();
  private colonists = new Map<number, ColonistEntity>();

  constructor(data: GameDataBundle, seed = 2049, preset: WorldPresetId = "standard_lan") {
    this.data = data;
    this.seed = seed >>> 0;
    this.preset = preset;
    this.prng = new Mulberry32(this.seed);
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
  }

  private spawnInitialColony(): void {
    const hopeDef = this.data.buildingsById.get("hope_shuttle");
    if (!hopeDef) {
      throw new Error("Missing hope_shuttle building definition");
    }
    const center = Math.floor(GRID_SIZE_CELLS / 2) - 1;
    this.placeBuildingInternal("hope_shuttle", center, center, "colony");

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
      });
    }
  }

  private placeBuildingInternal(
    defId: string,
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
      x,
      y,
      level: 1,
      hp: def.maxHp,
      ownerId,
    };
    this.buildings.set(id, entity);
    const [w, h] = def.footprint;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.occupiedCells.set(cellKey(x + dx, y + dy), id);
      }
    }
    return entity;
  }

  getTick(): number {
    return this.tick;
  }

  getSpeed(): SpeedMultiplier {
    return this.speed;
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
        if (!isFootprintInBounds(intent.x, intent.y, w, h)) {
          return { ok: false, reason: "out_of_bounds" };
        }
        for (let dy = 0; dy < h; dy++) {
          for (let dx = 0; dx < w; dx++) {
            if (this.occupiedCells.has(cellKey(intent.x + dx, intent.y + dy))) {
              return { ok: false, reason: "cell_occupied" };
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
        this.placeBuildingInternal(def.id, intent.x, intent.y, playerId);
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
        const def = this.data.buildingsById.get(entity.defId);
        if (def) {
          const [w, h] = def.footprint;
          for (let dy = 0; dy < h; dy++) {
            for (let dx = 0; dx < w; dx++) {
              this.occupiedCells.delete(cellKey(entity.x + dx, entity.y + dy));
            }
          }
        }
        this.buildings.delete(entity.id);
        return { ok: true };
      }
      default:
        return { ok: true };
    }
  }

  /** Advances the simulation by exactly one deterministic 10 Hz tick. */
  step(): void {
    this.tick += 1;
    // Consume one deterministic PRNG draw per sol boundary for future weather/event rolls.
    const ticksPerSol = WORLD_PRESETS[this.preset].ticksPerSol;
    if (this.tick % ticksPerSol === 0) {
      this.prng.next();
    }
  }

  getSummary(): SimSnapshotSummary {
    const presetCfg = WORLD_PRESETS[this.preset];
    const sol = Math.floor(this.tick / presetCfg.ticksPerSol) + 1;
    const solProgress = (this.tick % presetCfg.ticksPerSol) / presetCfg.ticksPerSol;
    const isDay = solProgress < presetCfg.dayRatio;

    let aliveColonists = 0;
    for (const c of this.colonists.values()) {
      if (c.alive) aliveColonists++;
    }

    return {
      tick: this.tick,
      sol,
      solProgress,
      isDay,
      speed: this.speed,
      seed: this.seed,
      preset: this.preset,
      buildingCount: this.buildings.size,
      colonistCount: aliveColonists,
      resources: { ...this.resources },
    };
  }

  toSave(savedAtIso: string): SaveFile {
    const buildings = [...this.buildings.values()].sort((a, b) => a.id - b.id);
    const colonists = [...this.colonists.values()].sort((a, b) => a.id - b.id);
    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      savedAt: savedAtIso,
      world: {
        seed: this.seed,
        preset: this.preset,
        tick: this.tick,
        prngState: this.prng.getState(),
        nextEntityId: this.nextEntityId,
        speed: this.speed,
        resources: { ...this.resources },
        buildings: buildings.map((b) => ({ ...b })),
        colonists: colonists.map((c) => ({ ...c })),
      },
    };
  }

  static fromSave(data: GameDataBundle, save: SaveFile): SimEngine {
    const engine = new SimEngine(data, save.world.seed, save.world.preset);
    engine.tick = save.world.tick;
    engine.prng.setState(save.world.prngState);
    engine.nextEntityId = save.world.nextEntityId;
    engine.speed = save.world.speed;
    engine.buildings.clear();
    engine.occupiedCells.clear();
    engine.colonists.clear();

    for (const key of Object.keys(engine.resources) as ResourceId[]) {
      engine.resources[key] = save.world.resources[key] ?? 0;
    }

    for (const b of save.world.buildings) {
      const def = data.buildingsById.get(b.defId);
      if (!def) throw new Error(`Save references unknown building "${b.defId}"`);
      engine.buildings.set(b.id, { ...b });
      const [w, h] = def.footprint;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          engine.occupiedCells.set(cellKey(b.x + dx, b.y + dy), b.id);
        }
      }
    }

    for (const c of save.world.colonists) {
      engine.colonists.set(c.id, { ...c });
    }

    return engine;
  }

  /** Deterministic SHA-256 hash of simulation state (independent of wall clock). */
  hashState(): string {
    const canonical = this.toSave("deterministic").world;
    return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  }
}
