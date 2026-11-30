export const SIM_TICK_HZ = 10;
export const SIM_TICK_MS = 1000 / SIM_TICK_HZ;

export const GRID_SIZE_CELLS = 64;
export const CELL_SIZE_METERS = 3;
export const VOXEL_SIZE_METERS = 0.5;
export const VOXELS_PER_CELL = CELL_SIZE_METERS / VOXEL_SIZE_METERS; // 6

export const CHUNK_SIZE_CELLS = 8;
export const CHUNK_SIZE_VOXELS = CHUNK_SIZE_CELLS * VOXELS_PER_CELL; // 48
export const CHUNK_HEIGHT_VOXELS = 32;
export const CHUNKS_PER_AXIS = GRID_SIZE_CELLS / CHUNK_SIZE_CELLS; // 8

export const WORLD_SIZE_METERS = GRID_SIZE_CELLS * CELL_SIZE_METERS; // 192
export const WORLD_SIZE_VOXELS = GRID_SIZE_CELLS * VOXELS_PER_CELL; // 384

export const FOOTPRINT_MAP_SIZE = 1024; // 1024x1024 R8 = 1 MB
export const PALETTE_MAX_COLORS = 255; // 0 = air, 1..255 = solid/transparent materials

export const SAVE_SCHEMA_VERSION = 1;
export const MAX_PLAYERS = 4;
export const CHAT_RATE_LIMIT_PER_SEC = 5;

export const WORLD_PRESETS = {
  standard_lan: {
    solDurationSec: 120,
    ticksPerSol: 1200,
    dayRatio: 0.6,
    pregnancySols: 60,
    maturationSols: 60,
    alignmentPeriodSols: 26,
    alignmentWindowSols: 4,
  },
  hardcore_realism: {
    solDurationSec: 120,
    ticksPerSol: 1200,
    dayRatio: 0.6,
    pregnancySols: 668,
    maturationSols: 668,
    alignmentPeriodSols: 26,
    alignmentWindowSols: 4,
  },
} as const;

export type WorldPresetId = keyof typeof WORLD_PRESETS;
export type SpeedMultiplier = 0 | 1 | 2 | 4;

export const PLAYER_COLORS = ["red", "blue", "green", "yellow"] as const;
export type PlayerColor = (typeof PLAYER_COLORS)[number];
