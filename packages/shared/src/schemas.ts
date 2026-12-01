import { z } from "zod";
import { PLAYER_COLORS, SAVE_SCHEMA_VERSION } from "./constants.js";
import type { PlanetFace } from "./planet.js";

export const PlanetFaceSchema = z
  .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
  .transform((v) => v as PlanetFace);

export const ResourceIdSchema = z.enum([
  "regolith",
  "ice",
  "rare_ore",
  "water",
  "oxygen",
  "nitrogen",
  "food",
  "iron",
  "silicon",
  "aluminum",
  "rare_metals",
  "electronics",
  "fuel",
]);
export type ResourceId = z.infer<typeof ResourceIdSchema>;

export const ResourceAmountMapSchema = z.record(ResourceIdSchema, z.number().nonnegative());
export type ResourceAmountMap = Partial<Record<ResourceId, number>>;

export const ResourceRateMapSchema = z.record(ResourceIdSchema, z.number());
export type ResourceRateMap = Partial<Record<ResourceId, number>>;

export const ResourceDefSchema = z.object({
  id: ResourceIdSchema,
  category: z.enum(["raw", "fluid", "gas", "bio", "metal", "manufactured", "chemical"]),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  icon: z.string().min(1),
});
export type ResourceDef = z.infer<typeof ResourceDefSchema>;

export const BiomeSchema = z.enum([
  "plains",
  "crater",
  "dune",
  "rock",
  "ice_vein",
  "rare_vein",
  "dry_river",
]);
export type Biome = z.infer<typeof BiomeSchema>;

export const BuildingDefSchema = z.object({
  id: z.string().min(1),
  tier: z.number().int().min(0).max(5),
  category: z.enum([
    "special",
    "energy",
    "life",
    "mining",
    "logistics",
    "industry",
    "research",
    "utility",
    "robotics",
    "chemistry",
    "colonization",
    "defense",
    "space",
  ]),
  buildable: z.boolean(),
  footprint: z.tuple([z.number().int().min(1).max(4), z.number().int().min(1).max(4)]),
  maxHp: z.number().positive(),
  powerKw: z.number(),
  daylightOnly: z.boolean().optional(),
  batteryKwh: z.number().nonnegative().optional(),
  crewSlots: z.number().int().min(0).max(6),
  housingCapacity: z.number().int().nonnegative().optional(),
  sciencePerSol: z.number().nonnegative().optional(),
  pressurized: z.boolean().optional(),
  radiationShielded: z.boolean().optional(),
  voxelGenerator: z.string().min(1),
  cost: ResourceAmountMapSchema,
  inputsPerSol: ResourceAmountMapSchema,
  outputsPerSol: ResourceAmountMapSchema,
  bufferCapacity: z.number().nonnegative(),
  requiredTech: z.string().nullable(),
  requiredBiomes: z.array(BiomeSchema).nullable(),
});
export type BuildingDef = z.infer<typeof BuildingDefSchema>;

export const RobotDefSchema = z.object({
  id: z.string().min(1),
  tier: z.number().int().min(1).max(5),
  speedCellsPerSec: z.number().positive(),
  cargoCapacity: z.number().positive(),
  powerDrawKw: z.number().nonnegative(),
  capabilities: z.array(z.string().min(1)).min(1),
  cost: ResourceAmountMapSchema,
});
export type RobotDef = z.infer<typeof RobotDefSchema>;

export const WeatherTypeSchema = z.enum(["dust_storm", "sand_storm", "magnetic_storm", "solar_flare"]);
export type WeatherType = z.infer<typeof WeatherTypeSchema>;

export const WeatherStateSchema = z.object({
  phase: z.enum(["clear", "warning", "active"]),
  type: WeatherTypeSchema.nullable(),
  remainingSols: z.number().nonnegative(),
  totalSols: z.number().nonnegative(),
  nextStormInSols: z.number().nonnegative(),
});
export type WeatherState = z.infer<typeof WeatherStateSchema>;

export const ShuttleRewardBundleSchema = z.enum(["colonists", "supplies", "science_data"]);
export type ShuttleRewardBundle = z.infer<typeof ShuttleRewardBundleSchema>;

export const ShuttleStateSchema = z.object({
  built: z.boolean(),
  phase: z.enum(["idle", "outbound", "returning"]),
  remainingSols: z.number().nonnegative(),
  alignmentOpen: z.boolean(),
  nextWindowInSols: z.number().nonnegative(),
  windowRemainingSols: z.number().nonnegative(),
  roundTripsCompleted: z.number().int().nonnegative(),
  returnedCrewCount: z.number().int().nonnegative(),
  rewardBundle: ShuttleRewardBundleSchema,
});
export type ShuttleState = z.infer<typeof ShuttleStateSchema>;

export const AchievementCountersSchema = z.object({
  positiveO2Sols: z.number().int().nonnegative(),
  foodProduced: z.number().nonnegative(),
  ironProduced: z.number().nonnegative(),
  electronicsProduced: z.number().nonnegative(),
  fuelProduced: z.number().nonnegative(),
  stormsSurvived: z.number().int().nonnegative(),
  solarFlareZeroCasualties: z.number().int().nonnegative(),
  deaths: z.number().int().nonnegative(),
  childrenBorn: z.number().int().nonnegative(),
  childrenMatured: z.number().int().nonnegative(),
  multiplayerSols: z.number().int().nonnegative(),
});
export type AchievementCounters = z.infer<typeof AchievementCountersSchema>;

export const WeatherDefSchema = z.object({
  id: WeatherTypeSchema,
  baseWarningSols: z.number().positive(),
  minDurationSols: z.number().positive(),
  maxDurationSols: z.number().positive(),
  solarMultiplier: z.number().min(0).max(2),
  robotSpeedMultiplier: z.number().min(0.1).max(2),
  electronicsFaultChancePerSol: z.number().min(0).max(1),
  radiationPerSol: z.number().min(0),
  buildingWearPerSol: z.number().min(0),
  clearsFootprints: z.boolean(),
});
export type WeatherDef = z.infer<typeof WeatherDefSchema>;

export const ArtifactDefSchema = z.object({
  id: z.string().min(1),
  biomes: z.array(BiomeSchema).min(1),
  requiresDeepMine: z.boolean(),
  scienceReward: z.number().nonnegative(),
  resourceCache: ResourceAmountMapSchema,
  passiveBonus: z
    .object({
      stat: z.string().min(1),
      delta: z.number(),
    })
    .nullable(),
});
export type ArtifactDef = z.infer<typeof ArtifactDefSchema>;

export const TechBranchSchema = z.enum([
  "ENERGY",
  "LIFE",
  "CONSTRUCTION",
  "ROBOTICS",
  "CHEMISTRY",
  "COLONIZATION",
]);
export type TechBranch = z.infer<typeof TechBranchSchema>;

export const TechNodeSchema = z.object({
  id: z.string().min(1),
  branch: TechBranchSchema,
  cost: z.number().positive(),
  prereqs: z.array(z.string().min(1)),
  x: z.number(),
  y: z.number(),
  keystoneGroup: z.string().min(1).nullable(),
  effect: z.object({
    unlockBuilding: z.string().optional(),
    unlockRobot: z.string().optional(),
    stat: z.string().optional(),
    delta: z.number().optional(),
  }),
});
export type TechNode = z.infer<typeof TechNodeSchema>;

export const AchievementDefSchema = z.object({
  id: z.string().min(1),
  badge: z.enum(["laurel", "trophy"]),
  predicate: z.string().min(1),
  target: z.number().positive(),
  param: z.string().optional(),
});
export type AchievementDef = z.infer<typeof AchievementDefSchema>;

export const ColonistRoleSchema = z.enum([
  "botanist",
  "engineer",
  "scientist",
  "medic",
  "pilot",
  "worker",
]);
export type ColonistRole = z.infer<typeof ColonistRoleSchema>;

export const ColonistStateSchema = z.enum(["sheltered", "working", "commuting", "dead"]);
export type ColonistState = z.infer<typeof ColonistStateSchema>;

export const ColonistSnapshotSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  sex: z.enum(["M", "F"]),
  role: ColonistRoleSchema,
  hp: z.number().min(0).max(100),
  mh: z.number().min(0).max(100),
  efficiency: z.number().min(0).max(1.5),
  alive: z.boolean(),
  helmetOn: z.boolean(),
  face: PlanetFaceSchema,
  x: z.number(),
  y: z.number(),
  heading: z.number(),
  state: ColonistStateSchema,
  assignedBuildingId: z.number().int().positive().nullable(),
  inShelterId: z.number().int().positive().nullable(),
  causeOfDeath: z.string().nullable(),
});
export type ColonistSnapshot = z.infer<typeof ColonistSnapshotSchema>;

export const BuildingStatusReasonSchema = z.enum([
  "ok",
  "constructing",
  "deconstructing",
  "no_power_link",
  "brownout",
  "night_solar",
  "output_full",
  "missing_input",
  "no_crew",
  "fault",
  "damaged",
]);
export type BuildingStatusReason = z.infer<typeof BuildingStatusReasonSchema>;

export const BuildingSnapshotSchema = z.object({
  id: z.number().int().positive(),
  defId: z.string(),
  face: PlanetFaceSchema,
  x: z.number().int(),
  y: z.number().int(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  hp: z.number().nonnegative(),
  maxHp: z.number().positive(),
  constructionProgress: z.number().min(0).max(1).optional(),
  deconstructing: z.boolean().optional(),
  faulted: z.boolean().optional(),
  ownerId: z.string(),
  online: z.boolean(),
  efficiency: z.number().min(0).max(2),
  statusReason: BuildingStatusReasonSchema,
  inputBuffer: ResourceAmountMapSchema,
  outputBuffer: ResourceAmountMapSchema,
});
export type BuildingSnapshot = z.infer<typeof BuildingSnapshotSchema>;

export const RobotSnapshotSchema = z.object({
  id: z.number().int().positive(),
  defId: z.string(),
  face: PlanetFaceSchema,
  x: z.number(),
  y: z.number(),
  heading: z.number(),
  state: z.enum(["idle", "to_pickup", "to_dropoff"]),
  cargoResource: ResourceIdSchema.nullable(),
  cargoAmount: z.number().nonnegative(),
  ownerId: z.string(),
});
export type RobotSnapshot = z.infer<typeof RobotSnapshotSchema>;

export const PowerCableSegmentSchema = z.object({
  fromFace: PlanetFaceSchema,
  fromX: z.number(),
  fromY: z.number(),
  toFace: PlanetFaceSchema,
  toX: z.number(),
  toY: z.number(),
  lossPct: z.number().min(0).max(100),
});
export type PowerCableSegment = z.infer<typeof PowerCableSegmentSchema>;

export const PowerStatsSchema = z.object({
  supplyKw: z.number().nonnegative(),
  demandKw: z.number().nonnegative(),
  batteryKwh: z.number().nonnegative(),
  batteryMaxKwh: z.number().nonnegative(),
  brownoutRatio: z.number().min(0).max(1),
});
export type PowerStats = z.infer<typeof PowerStatsSchema>;

export const SaveSlotIdSchema = z.enum(["autosave", "slot1", "slot2", "slot3"]);
export type SaveSlotId = z.infer<typeof SaveSlotIdSchema>;

export const SaveSlotMetaSchema = z.object({
  slot: SaveSlotIdSchema,
  exists: z.boolean(),
  savedAt: z.string().nullable(),
  name: z.string().nullable(),
  sol: z.number().int().positive().nullable(),
  colonists: z.number().int().nonnegative().nullable(),
  buildings: z.number().int().nonnegative().nullable(),
  thumbnailBase64: z.string().nullable(),
});
export type SaveSlotMeta = z.infer<typeof SaveSlotMetaSchema>;

export const LogisticsPrioritiesSchema = z.record(ResourceIdSchema, z.number().int().min(1).max(5));
export type LogisticsPriorities = Partial<Record<ResourceId, number>>;

export const ClientIntentSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("hello"),
    seq: z.number().int().nonnegative(),
    playerName: z.string().min(1).max(24),
    preferredColor: z.enum(PLAYER_COLORS).optional(),
    reconnectToken: z.string().optional(),
  }),
  z.object({
    type: z.literal("speed"),
    seq: z.number().int().nonnegative(),
    multiplier: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(4)]),
  }),
  z.object({
    type: z.literal("build"),
    seq: z.number().int().nonnegative(),
    buildingId: z.string().min(1),
    face: PlanetFaceSchema,
    x: z.number().int(),
    y: z.number().int(),
    blueprint: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("upgrade"),
    seq: z.number().int().nonnegative(),
    entityId: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("demolish"),
    seq: z.number().int().nonnegative(),
    entityId: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("undo"),
    seq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("assign_role"),
    seq: z.number().int().nonnegative(),
    colonistId: z.number().int().positive(),
    role: ColonistRoleSchema,
  }),
  z.object({
    type: z.literal("set_priorities"),
    seq: z.number().int().nonnegative(),
    logisticsPriorities: LogisticsPrioritiesSchema,
  }),
  z.object({
    type: z.literal("craft_robot"),
    seq: z.number().int().nonnegative(),
    robotType: z.string().min(1),
  }),
  z.object({
    type: z.literal("unlock_tech"),
    seq: z.number().int().nonnegative(),
    techId: z.string().min(1),
  }),
  z.object({
    type: z.literal("repair_building"),
    seq: z.number().int().nonnegative(),
    entityId: z.number().int().positive(),
  }),
  z.object({
    type: z.literal("build_shuttle"),
    seq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("launch_shuttle"),
    seq: z.number().int().nonnegative(),
    exportManifest: ResourceAmountMapSchema,
    rewardBundle: ShuttleRewardBundleSchema,
    returnColonistIds: z.array(z.number().int().positive()).max(6),
  }),
  z.object({
    type: z.literal("scrap_hope"),
    seq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("scan_artifacts"),
    seq: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("save_game"),
    seq: z.number().int().nonnegative(),
    slot: SaveSlotIdSchema,
    name: z.string().min(1).max(40).optional(),
    thumbnailBase64: z.string().max(150000).optional(),
  }),
  z.object({
    type: z.literal("load_game"),
    seq: z.number().int().nonnegative(),
    slot: SaveSlotIdSchema,
  }),
  z.object({
    type: z.literal("cursor"),
    seq: z.number().int().nonnegative(),
    face: PlanetFaceSchema,
    x: z.number().int(),
    y: z.number().int(),
  }),
  z.object({
    type: z.literal("ping_world"),
    seq: z.number().int().nonnegative(),
    face: PlanetFaceSchema,
    x: z.number().int(),
    y: z.number().int(),
  }),
  z.object({
    type: z.literal("chat"),
    seq: z.number().int().nonnegative(),
    text: z.string().min(1).max(240),
  }),
]);
export type ClientIntent = z.infer<typeof ClientIntentSchema>;

export const SimSnapshotSummarySchema = z.object({
  tick: z.number().int().nonnegative(),
  sol: z.number().int().positive(),
  solProgress: z.number().min(0).max(1),
  isDay: z.boolean(),
  speed: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(4)]),
  seed: z.number().int().nonnegative(),
  preset: z.enum(["standard_lan", "hardcore_realism"]),
  colonyFailed: z.boolean(),
  buildingCount: z.number().int().nonnegative(),
  colonistCount: z.number().int().nonnegative(),
  housingCapacity: z.number().int().nonnegative(),
  science: z.number().nonnegative(),
  sciencePerSol: z.number().nonnegative(),
  unlockedTech: z.array(z.string()),
  weather: WeatherStateSchema,
  shuttle: ShuttleStateSchema,
  hopeScrapped: z.boolean(),
  discoveredArtifacts: z.array(z.string()),
  unlockedAchievements: z.array(z.string()),
  resources: ResourceAmountMapSchema,
  resourceRates: ResourceRateMapSchema.optional(),
  logisticsPriorities: LogisticsPrioritiesSchema,
  power: PowerStatsSchema,
  buildings: z.array(BuildingSnapshotSchema),
  robots: z.array(RobotSnapshotSchema),
  colonists: z.array(ColonistSnapshotSchema),
  cables: z.array(PowerCableSegmentSchema),
});
export type SimSnapshotSummary = z.infer<typeof SimSnapshotSummarySchema>;

export const PlayerHudInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.enum(PLAYER_COLORS),
  isHost: z.boolean(),
  cursorFace: PlanetFaceSchema.nullable(),
  cursorX: z.number().int().nullable(),
  cursorY: z.number().int().nullable(),
});
export type PlayerHudInfo = z.infer<typeof PlayerHudInfoSchema>;

export const ServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("welcome"),
    playerId: z.string(),
    reconnectToken: z.string(),
    isHost: z.boolean(),
    color: z.enum(PLAYER_COLORS),
    lanUrls: z.array(z.string()),
    snapshot: SimSnapshotSummarySchema,
    saves: z.array(SaveSlotMetaSchema),
  }),
  z.object({
    type: z.literal("snapshot"),
    snapshot: SimSnapshotSummarySchema,
    players: z.array(PlayerHudInfoSchema),
    serverTickMs: z.number().nonnegative(),
  }),
  z.object({
    type: z.literal("saves_updated"),
    saves: z.array(SaveSlotMetaSchema),
  }),
  z.object({
    type: z.literal("intent_ack"),
    seq: z.number().int().nonnegative(),
    ok: z.boolean(),
    reason: z.string().optional(),
  }),
  z.object({
    type: z.literal("chat_broadcast"),
    playerId: z.string(),
    name: z.string(),
    color: z.enum(PLAYER_COLORS),
    text: z.string(),
    tick: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("world_ping"),
    playerId: z.string(),
    color: z.enum(PLAYER_COLORS),
    face: PlanetFaceSchema,
    x: z.number().int(),
    y: z.number().int(),
    tick: z.number().int().nonnegative(),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export const SaveFileSchema = z.object({
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  savedAt: z.string(),
  meta: z
    .object({
      name: z.string(),
      sol: z.number().int().positive(),
      colonists: z.number().int().nonnegative(),
      buildings: z.number().int().nonnegative(),
      thumbnailBase64: z.string().nullable(),
    })
    .optional(),
  world: z.object({
    seed: z.number().int().nonnegative(),
    preset: z.enum(["standard_lan", "hardcore_realism"]),
    tick: z.number().int().nonnegative(),
    prngState: z.number().int().nonnegative(),
    nextEntityId: z.number().int().positive(),
    speed: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(4)]),
    batteryKwh: z.number().nonnegative(),
    science: z.number().nonnegative().optional(),
    unlockedTech: z.array(z.string()).optional(),
    weather: WeatherStateSchema.optional(),
    shuttle: ShuttleStateSchema.optional(),
    hopeScrapped: z.boolean().optional(),
    discoveredArtifacts: z.array(z.string()).optional(),
    unlockedAchievements: z.array(z.string()).optional(),
    counters: AchievementCountersSchema.optional(),
    resources: ResourceAmountMapSchema,
    logisticsPriorities: LogisticsPrioritiesSchema.optional(),
    buildings: z.array(
      z.object({
        id: z.number().int().positive(),
        defId: z.string(),
        face: PlanetFaceSchema,
        x: z.number().int(),
        y: z.number().int(),
        level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        hp: z.number().nonnegative(),
        constructionProgress: z.number().min(0).max(1).optional(),
        deconstructing: z.boolean().optional(),
        faulted: z.boolean().optional(),
        ownerId: z.string(),
        inputBuffer: ResourceAmountMapSchema,
        outputBuffer: ResourceAmountMapSchema,
      }),
    ),
    robots: z.array(
      z.object({
        id: z.number().int().positive(),
        defId: z.string(),
        face: PlanetFaceSchema,
        x: z.number(),
        y: z.number(),
        heading: z.number(),
        ownerId: z.string(),
        state: z.enum(["idle", "to_pickup", "to_dropoff"]),
        cargoResource: ResourceIdSchema.nullable(),
        cargoAmount: z.number().nonnegative(),
        jobSourceId: z.number().int().positive().nullable(),
        jobDestId: z.number().int().positive().nullable(),
        path: z.array(z.object({ face: PlanetFaceSchema, x: z.number().int(), y: z.number().int() })),
      }),
    ),
    colonists: z.array(
      z.object({
        id: z.number().int().positive(),
        name: z.string(),
        sex: z.enum(["M", "F"]),
        role: ColonistRoleSchema,
        hp: z.number().min(0).max(100),
        mh: z.number().min(0).max(100),
        alive: z.boolean(),
        helmetOn: z.boolean().optional(),
        face: PlanetFaceSchema,
        x: z.number(),
        y: z.number(),
        heading: z.number().optional(),
        state: ColonistStateSchema.optional(),
        assignedBuildingId: z.number().int().positive().nullable().optional(),
        inShelterId: z.number().int().positive().nullable().optional(),
        causeOfDeath: z.string().nullable().optional(),
      }),
    ),
  }),
});
export type SaveFile = z.infer<typeof SaveFileSchema>;
