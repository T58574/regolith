import { PALETTE_TABLE, VOXEL_SIZE_METERS, hexToRgbNormalized } from "@marscolony/shared";

export interface GreedyMeshBuffers {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

const FACE_SHADE = [
  0.86, // +X
  0.74, // -X
  1.0,  // +Y
  0.55, // -Y
  0.82, // +Z
  0.70, // -Z
] as const;

const COLOR_CACHE = new Map<number, [number, number, number]>();

function getColorRgb(paletteIdx: number): [number, number, number] {
  let cached = COLOR_CACHE.get(paletteIdx);
  if (!cached) {
    const entry = PALETTE_TABLE[paletteIdx];
    cached = entry ? hexToRgbNormalized(entry.hex) : [0.8, 0.55, 0.4];
    COLOR_CACHE.set(paletteIdx, cached);
  }
  return cached;
}

/**
 * 6-axis greedy mesher over a (sx x sy x sz) Uint8Array voxel chunk.
 * Merges coplanar identical-material exposed faces into maximal quads.
 */
export function greedyMeshChunk(
  voxels: Uint8Array,
  sx: number,
  sy: number,
  sz: number,
  offsetWorldX: number,
  offsetWorldZ: number,
): GreedyMeshBuffers {
  const dims = [sx, sy, sz] as const;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const at = (x: number, y: number, z: number): number => {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return 0;
    return voxels[(y * sz + z) * sx + x]!;
  };

  let vertexCount = 0;

  // Sweep along each primary axis d in {0: X, 1: Y, 2: Z}
  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3;
    const v = (d + 2) % 3;
    const du = dims[u]!;
    const dv = dims[v]!;
    const dd = dims[d]!;

    const mask = new Int16Array(du * dv);
    const x: [number, number, number] = [0, 0, 0];
    const q: [number, number, number] = [0, 0, 0];
    q[d] = 1;

    for (let xd = -1; xd < dd; ) {
      x[d] = xd;
      // Build 2D slice face mask: positive value = +d face, negative = -d face
      let n = 0;
      for (let xv = 0; xv < dv; xv++) {
        x[v] = xv;
        for (let xu = 0; xu < du; xu++) {
          x[u] = xu;
          const a = xd >= 0 ? at(x[0], x[1], x[2]) : 0;
          const b = xd < dd - 1 ? at(x[0] + q[0], x[1] + q[1], x[2] + q[2]) : 0;
          if ((a !== 0) === (b !== 0)) {
            mask[n++] = 0;
          } else if (a !== 0) {
            mask[n++] = a;
          } else {
            mask[n++] = -b;
          }
        }
      }

      xd++;
      x[d] = xd;

      // Greedily merge identical adjacent entries in mask
      n = 0;
      for (let j = 0; j < dv; j++) {
        for (let i = 0; i < du; ) {
          const c = mask[n]!;
          if (c === 0) {
            i++;
            n++;
            continue;
          }

          let w = 1;
          while (i + w < du && mask[n + w] === c) {
            w++;
          }

          let h = 1;
          let done = false;
          while (j + h < dv) {
            for (let k = 0; k < w; k++) {
              if (mask[n + k + h * du] !== c) {
                done = true;
                break;
              }
            }
            if (done) break;
            h++;
          }

          x[u] = i;
          x[v] = j;

          const duVec: [number, number, number] = [0, 0, 0];
          const dvVec: [number, number, number] = [0, 0, 0];
          duVec[u] = w;
          dvVec[v] = h;

          const backFace = c < 0;
          const paletteIdx = Math.abs(c);
          const shadeIdx = d * 2 + (backFace ? 1 : 0);
          const shade = FACE_SHADE[shadeIdx] ?? 1;
          const [r, g, bCol] = getColorRgb(paletteIdx);

          const nx = d === 0 ? (backFace ? -1 : 1) : 0;
          const ny = d === 1 ? (backFace ? -1 : 1) : 0;
          const nz = d === 2 ? (backFace ? -1 : 1) : 0;

          const v0: [number, number, number] = [x[0], x[1], x[2]];
          const v1: [number, number, number] = [x[0] + duVec[0], x[1] + duVec[1], x[2] + duVec[2]];
          const v2: [number, number, number] = [
            x[0] + duVec[0] + dvVec[0],
            x[1] + duVec[1] + dvVec[1],
            x[2] + duVec[2] + dvVec[2],
          ];
          const v3: [number, number, number] = [x[0] + dvVec[0], x[1] + dvVec[1], x[2] + dvVec[2]];

          for (const vert of [v0, v1, v2, v3]) {
            positions.push(
              offsetWorldX + vert[0] * VOXEL_SIZE_METERS,
              vert[1] * VOXEL_SIZE_METERS,
              offsetWorldZ + vert[2] * VOXEL_SIZE_METERS,
            );
            normals.push(nx, ny, nz);
            colors.push(r * shade, g * shade, bCol * shade);
          }

          if (!backFace) {
            indices.push(
              vertexCount,
              vertexCount + 1,
              vertexCount + 2,
              vertexCount,
              vertexCount + 2,
              vertexCount + 3,
            );
          } else {
            indices.push(
              vertexCount,
              vertexCount + 2,
              vertexCount + 1,
              vertexCount,
              vertexCount + 3,
              vertexCount + 2,
            );
          }
          vertexCount += 4;

          for (let l = 0; l < h; l++) {
            for (let k = 0; k < w; k++) {
              mask[n + k + l * du] = 0;
            }
          }

          i += w;
          n += w;
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
  };
}
