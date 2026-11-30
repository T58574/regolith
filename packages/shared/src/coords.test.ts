import { describe, expect, it } from "vitest";
import {
  CELL_SIZE_METERS,
  CHUNK_SIZE_CELLS,
  CHUNK_SIZE_VOXELS,
  CHUNKS_PER_AXIS,
  GRID_SIZE_CELLS,
  VOXELS_PER_CELL,
  WORLD_SIZE_METERS,
  WORLD_SIZE_VOXELS,
} from "./constants.js";
import {
  cellToChunk,
  cellToVoxelOrigin,
  isCellInBounds,
  isFootprintInBounds,
} from "./coords.js";

describe("coordinate & chunk invariants", () => {
  it("maintains exact metric and voxel ratios without mismatch", () => {
    expect(VOXELS_PER_CELL).toBe(6);
    expect(CHUNK_SIZE_VOXELS).toBe(CHUNK_SIZE_CELLS * VOXELS_PER_CELL);
    expect(CHUNKS_PER_AXIS * CHUNK_SIZE_CELLS).toBe(GRID_SIZE_CELLS);
    expect(WORLD_SIZE_METERS).toBe(GRID_SIZE_CELLS * CELL_SIZE_METERS);
    expect(WORLD_SIZE_VOXELS).toBe(GRID_SIZE_CELLS * VOXELS_PER_CELL);
  });

  it("maps cells to chunks and voxel origins accurately", () => {
    expect(cellToChunk(0, 0)).toEqual({ cx: 0, cy: 0 });
    expect(cellToChunk(7, 7)).toEqual({ cx: 0, cy: 0 });
    expect(cellToChunk(8, 16)).toEqual({ cx: 1, cy: 2 });
    expect(cellToVoxelOrigin(10, 5)).toEqual({ x: 60, y: 30 });
  });

  it("validates single-cell and multi-cell footprint bounds", () => {
    expect(isCellInBounds(0, 0)).toBe(true);
    expect(isCellInBounds(47, 47)).toBe(true);
    expect(isCellInBounds(-1, 0)).toBe(false);
    expect(isCellInBounds(48, 0)).toBe(false);
    expect(isFootprintInBounds(46, 46, 2, 2)).toBe(true);
    expect(isFootprintInBounds(47, 46, 2, 2)).toBe(false);
  });
});
