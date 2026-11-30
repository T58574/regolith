import { z } from "zod";
import { PLAYER_COLORS, SAVE_SCHEMA_VERSION } from "./constants.js";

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

export const WeatherDefSchema = z.object({
  id: z.enum(["dust_storm", "sand_storm", "magnetic_storm", "solar_flare"]),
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
    x: z.number().int(),
    y: z.number().int(),
    blueprint: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("demolish"),
    seq: z.number().int().nonnegative(),
    entityId: z.number().int().positive(),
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
  buildingCount: z.number().int().nonnegative(),
  colonistCount: z.number().int().nonnegative(),
  resources: ResourceAmountMapSchema,
});
export type SimSnapshotSummary = z.infer<typeof SimSnapshotSummarySchema>;

export const ServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("welcome"),
    playerId: z.string(),
    reconnectToken: z.string(),
    isHost: z.boolean(),
    color: z.enum(PLAYER_COLORS),
    lanUrls: z.array(z.string()),
    snapshot: SimSnapshotSummarySchema,
  }),
  z.object({
    type: z.literal("snapshot"),
    snapshot: SimSnapshotSummarySchema,
    players: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        color: z.enum(PLAYER_COLORS),
        isHost: z.boolean(),
      }),
    ),
    serverTickMs: z.number().nonnegative(),
  }),
  z.object({
    type: z.literal("intent_ack"),
    seq: z.number().int().nonnegative(),
    ok: z.boolean(),
    reason: z.string().optional(),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export const SaveFileSchema = z.object({
  schemaVersion: z.literal(SAVE_SCHEMA_VERSION),
  savedAt: z.string(),
  world: z.object({
    seed: z.number().int().nonnegative(),
    preset: z.enum(["standard_lan", "hardcore_realism"]),
    tick: z.number().int().nonnegative(),
    prngState: z.number().int().nonnegative(),
    nextEntityId: z.number().int().positive(),
    speed: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(4)]),
    resources: ResourceAmountMapSchema,
    buildings: z.array(
      z.object({
        id: z.number().int().positive(),
        defId: z.string(),
        x: z.number().int(),
        y: z.number().int(),
        level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        hp: z.number().nonnegative(),
        ownerId: z.string(),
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
      }),
    ),
  }),
});
export type SaveFile = z.infer<typeof SaveFileSchema>;
