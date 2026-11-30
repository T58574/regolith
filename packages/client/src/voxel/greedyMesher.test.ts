import { describe, expect, it } from "vitest";
import { PAL } from "@marscolony/shared";
import { greedyMeshChunk } from "./greedyMesher.js";

describe("greedy voxel mesher", () => {
  it("merges a 4x1x4 solid slab into exactly 6 quads (12 triangles)", () => {
    const sx = 8;
    const sy = 4;
    const sz = 8;
    const voxels = new Uint8Array(sx * sy * sz);

    for (let z = 1; z <= 4; z++) {
      for (let x = 1; x <= 4; x++) {
        voxels[(0 * sz + z) * sx + x] = PAL.DUST_LIGHT;
      }
    }

    const mesh = greedyMeshChunk(voxels, sx, sy, sz, 0, 0);
    expect(mesh.indices.length / 3).toBe(12);
    expect(mesh.positions.length / 3).toBe(24);
  });
});
