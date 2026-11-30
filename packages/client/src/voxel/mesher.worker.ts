import {
  CELL_SIZE_METERS,
  CHUNK_HEIGHT_VOXELS,
  CHUNK_SIZE_CELLS,
  CHUNK_SIZE_VOXELS,
  PAL,
  VOXELS_PER_CELL,
  cellKey,
} from "@marscolony/shared";
import { generateBuildingVoxels } from "./generators.js";
import { greedyMeshChunk } from "./greedyMesher.js";

export interface ChunkBuildingInput {
  defId: string;
  x: number;
  y: number;
  footprint: [number, number];
  level: 1 | 2 | 3;
}

export interface MeshChunkRequest {
  type: "mesh_chunk";
  requestId: number;
  cx: number;
  cy: number;
  heights: Uint8Array;
  biomes: Uint8Array;
  buildings: ChunkBuildingInput[];
}

export interface MeshChunkResponse {
  type: "chunk_meshed";
  requestId: number;
  cx: number;
  cy: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  triangles: number;
}

function surfacePaletteForBiome(biomeIdx: number, vx: number, vz: number): number {
  const speck = Math.abs((vx * 31 + vz * 17) ^ (vx * 7)) % 5;
  switch (biomeIdx) {
    case 1: // crater
      return speck === 0 ? PAL.CRATER_FLOOR : PAL.CRATER_RIM;
    case 2: // dune
      return speck < 2 ? PAL.DUNE_GOLD : PAL.DUNE_OCHRE;
    case 3: // rock
      return speck < 2 ? PAL.ROCK_DARK : PAL.ROCK_LIGHT;
    case 4: // ice_vein
      return speck === 0 ? PAL.ICE_DEEP : PAL.ICE_SURFACE;
    case 5: // rare_vein
      return speck === 0 ? PAL.RARE_GLINT : PAL.RARE_VEIN;
    case 6: // dry_river
      return speck === 0 ? PAL.DUST_SHADOW : PAL.DRY_RIVER;
    default: // plains
      return speck === 0 ? PAL.DUST_LIGHT : speck < 3 ? PAL.DUST_MID : PAL.DUST_DARK;
  }
}

function buildChunkVoxels(req: MeshChunkRequest): Uint8Array {
  const sx = CHUNK_SIZE_VOXELS;
  const sy = CHUNK_HEIGHT_VOXELS;
  const sz = CHUNK_SIZE_VOXELS;
  const voxels = new Uint8Array(sx * sy * sz);

  const cellOriginX = req.cx * CHUNK_SIZE_CELLS;
  const cellOriginY = req.cy * CHUNK_SIZE_CELLS;

  // 1. Fill Mars terrain columns (6x6 voxels per cell)
  for (let lcy = 0; lcy < CHUNK_SIZE_CELLS; lcy++) {
    for (let lcx = 0; lcx < CHUNK_SIZE_CELLS; lcx++) {
      const gx = cellOriginX + lcx;
      const gy = cellOriginY + lcy;
      const idx = cellKey(gx, gy);
      const cellH = Math.min(sy - 12, req.heights[idx] ?? 4);
      const biomeIdx = req.biomes[idx] ?? 0;

      for (let vz = 0; vz < VOXELS_PER_CELL; vz++) {
        for (let vx = 0; vx < VOXELS_PER_CELL; vx++) {
          const lx = lcx * VOXELS_PER_CELL + vx;
          const lz = lcy * VOXELS_PER_CELL + vz;
          const topColor = surfacePaletteForBiome(biomeIdx, gx * 6 + vx, gy * 6 + vz);

          for (let y = 0; y < cellH; y++) {
            const color = y === cellH - 1 ? topColor : y >= cellH - 2 ? PAL.DUST_SHADOW : PAL.ROCK_DARK;
            voxels[(y * sz + lz) * sx + lx] = color;
          }
        }
      }
    }
  }

  // 2. Stamp buildings overlapping this chunk onto terrain surface
  const chunkMinVx = cellOriginX * VOXELS_PER_CELL;
  const chunkMinVz = cellOriginY * VOXELS_PER_CELL;

  for (const b of req.buildings) {
    const vol = generateBuildingVoxels(b.defId, b.footprint, b.level);
    const baseY = Math.min(sy - vol.h, req.heights[cellKey(b.x, b.y)] ?? 4);
    const bOriginVx = b.x * VOXELS_PER_CELL;
    const bOriginVz = b.y * VOXELS_PER_CELL;

    for (let by = 0; by < vol.h; by++) {
      const targetY = baseY + by;
      if (targetY < 0 || targetY >= sy) continue;
      for (let bz = 0; bz < vol.d; bz++) {
        const lz = bOriginVz + bz - chunkMinVz;
        if (lz < 0 || lz >= sz) continue;
        for (let bx = 0; bx < vol.w; bx++) {
          const lx = bOriginVx + bx - chunkMinVx;
          if (lx < 0 || lx >= sx) continue;
          const col = vol.data[(by * vol.d + bz) * vol.w + bx]!;
          if (col !== 0) {
            voxels[(targetY * sz + lz) * sx + lx] = col;
          }
        }
      }
    }
  }

  return voxels;
}

self.onmessage = (evt: MessageEvent<MeshChunkRequest>) => {
  const req = evt.data;
  if (req.type !== "mesh_chunk") return;

  const voxels = buildChunkVoxels(req);
  const offsetWorldX = req.cx * CHUNK_SIZE_CELLS * CELL_SIZE_METERS;
  const offsetWorldZ = req.cy * CHUNK_SIZE_CELLS * CELL_SIZE_METERS;
  const mesh = greedyMeshChunk(
    voxels,
    CHUNK_SIZE_VOXELS,
    CHUNK_HEIGHT_VOXELS,
    CHUNK_SIZE_VOXELS,
    offsetWorldX,
    offsetWorldZ,
  );

  const response: MeshChunkResponse = {
    type: "chunk_meshed",
    requestId: req.requestId,
    cx: req.cx,
    cy: req.cy,
    positions: mesh.positions,
    normals: mesh.normals,
    colors: mesh.colors,
    indices: mesh.indices,
    triangles: mesh.indices.length / 3,
  };

  self.postMessage(response, {
    transfer: [
      mesh.positions.buffer,
      mesh.normals.buffer,
      mesh.colors.buffer,
      mesh.indices.buffer,
    ],
  });
};
