import {
  CELL_SIZE_METERS,
  CHUNK_SIZE_CELLS,
  CHUNKS_PER_AXIS,
  GRID_SIZE_CELLS,
  VOXELS_PER_CELL,
} from "./constants.js";

export interface GridCoord {
  x: number;
  y: number;
}

export interface ChunkCoord {
  cx: number;
  cy: number;
}

export function isCellInBounds(x: number, y: number): boolean {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < GRID_SIZE_CELLS &&
    y < GRID_SIZE_CELLS
  );
}

export function isFootprintInBounds(
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  return (
    isCellInBounds(x, y) &&
    width >= 1 &&
    height >= 1 &&
    x + width <= GRID_SIZE_CELLS &&
    y + height <= GRID_SIZE_CELLS
  );
}

export function cellToChunk(x: number, y: number): ChunkCoord {
  return {
    cx: Math.floor(x / CHUNK_SIZE_CELLS),
    cy: Math.floor(y / CHUNK_SIZE_CELLS),
  };
}

export function chunkKey(cx: number, cy: number): number {
  return cy * CHUNKS_PER_AXIS + cx;
}

export function cellToVoxelOrigin(x: number, y: number): GridCoord {
  return {
    x: x * VOXELS_PER_CELL,
    y: y * VOXELS_PER_CELL,
  };
}

export function cellToWorldCenterMeters(x: number, y: number): { x: number; z: number } {
  return {
    x: (x + 0.5) * CELL_SIZE_METERS,
    z: (y + 0.5) * CELL_SIZE_METERS,
  };
}

export function cellKey(x: number, y: number): number {
  return y * GRID_SIZE_CELLS + x;
}
