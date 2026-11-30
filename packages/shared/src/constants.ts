export const SIM_TICK_HZ = 10;
export const SIM_TICK_MS = 1000 / SIM_TICK_HZ;

export const PLANET_FACES = 6;
export const PLANET_FACE_SIZE = 48; // 48x48 cells per cube face -> 6 * 2304 = 13,824 cells total
export const PLANET_TOTAL_CELLS = PLANET_FACES * PLANET_FACE_SIZE * PLANET_FACE_SIZE;
export const PLANET_RADIUS_METERS = 92; // Arc length per 90deg face = 144.5m (~3.01m per cell)

export const GRID_SIZE_CELLS = PLANET_FACE_SIZE;
export const CELL_SIZE_METERS = 3;
export const VOXEL_SIZE_METERS = 0.5;
export const BUILDING_VOXEL_SIZE_METERS = 0.25; // High-detail 12x12 micro-voxels per cell
export const VOXELS_PER_CELL = CELL_SIZE_METERS / VOXEL_SIZE_METERS; // 6 (terrain elevation scale)
export const BUILDING_VOXELS_PER_CELL = CELL_SIZE_METERS / BUILDING_VOXEL_SIZE_METERS; // 12

export const CHUNK_SIZE_CELLS = 8;
export const CHUNK_SIZE_VOXELS = CHUNK_SIZE_CELLS * VOXELS_PER_CELL; // 48
export const CHUNK_HEIGHT_VOXELS = 32;
export const CHUNKS_PER_AXIS = PLANET_FACE_SIZE / CHUNK_SIZE_CELLS; // 6 per face axis (36 per face, 216 total)
export const PLANET_TOTAL_CHUNKS = PLANET_FACES * CHUNKS_PER_AXIS * CHUNKS_PER_AXIS; // 216

export const WORLD_SIZE_METERS = GRID_SIZE_CELLS * CELL_SIZE_METERS;
export const WORLD_SIZE_VOXELS = GRID_SIZE_CELLS * VOXELS_PER_CELL;

export const FOOTPRINT_MAP_SIZE = 1024;
export const PALETTE_MAX_COLORS = 255; // 0 = air, 1..255 = solid/transparent materials

export const SAVE_SCHEMA_VERSION = 2;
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
