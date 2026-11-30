import { PALETTE_TABLE, VOXEL_SIZE_METERS, hexToRgbNormalized } from "@marscolony/shared";

export interface GreedyMeshBuffers {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export type MeshFilterMode = "all" | "solid" | "emissive";

const FACE_SHADE = [
  0.92, // +X
  0.76, // -X
  1.0,  // +Y
  0.54, // -Y
  0.86, // +Z
  0.72, // -Z
] as const;

const AO_CURVE = [0.44, 0.68, 0.86, 1.0] as const;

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

function isEmissiveIndex(paletteIdx: number): boolean {
  return Boolean(PALETTE_TABLE[paletteIdx]?.emissive);
}

/**
 * 6-axis greedy mesher over a (sx x sy x sz) Uint8Array voxel volume.
 * Merges coplanar identical-material exposed faces into maximal quads with per-vertex AO and UVs.
 */
export function greedyMeshChunk(
  voxels: Uint8Array,
  sx: number,
  sy: number,
  sz: number,
  offsetWorldX: number,
  offsetWorldZ: number,
  voxelSize = VOXEL_SIZE_METERS,
  filterMode: MeshFilterMode = "all",
  offsetWorldY = 0,
): GreedyMeshBuffers {
  const dims = [sx, sy, sz] as const;
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const at = (x: number, y: number, z: number): number => {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return 0;
    return voxels[(y * sz + z) * sx + x]!;
  };

  const isSolid = (x: number, y: number, z: number): number => (at(x, y, z) !== 0 ? 1 : 0);

  const passesFilter = (palIdx: number): boolean => {
    if (palIdx === 0) return false;
    if (filterMode === "all") return true;
    const em = isEmissiveIndex(palIdx);
    return filterMode === "emissive" ? em : !em;
  };

  let vertexCount = 0;

  for (let d = 0; d < 3; d++) {
    const u = (d + 1) % 3;
    const v = (d + 2) % 3;
    const du = dims[u]!;
    const dv = dims[v]!;
    const dd = dims[d]!;

    const mask = new Int16Array(du * dv);
    const aoMask = new Uint8Array(du * dv);
    const x: [number, number, number] = [0, 0, 0];
    const q: [number, number, number] = [0, 0, 0];
    q[d] = 1;

    const sampleAO = (planeD: number, iu: number, iv: number, su: number, sv: number): number => {
      const p1: [number, number, number] = [0, 0, 0];
      p1[d] = planeD;
      p1[u] = iu + su;
      p1[v] = iv;
      const side1 = isSolid(p1[0], p1[1], p1[2]);

      const p2: [number, number, number] = [0, 0, 0];
      p2[d] = planeD;
      p2[u] = iu;
      p2[v] = iv + sv;
      const side2 = isSolid(p2[0], p2[1], p2[2]);

      if (side1 && side2) return 0;

      const pc: [number, number, number] = [0, 0, 0];
      pc[d] = planeD;
      pc[u] = iu + su;
      pc[v] = iv + sv;
      const corner = isSolid(pc[0], pc[1], pc[2]);
      return 3 - (side1 + side2 + corner);
    };

    for (let xd = -1; xd < dd; ) {
      x[d] = xd;
      let n = 0;
      for (let xv = 0; xv < dv; xv++) {
        x[v] = xv;
        for (let xu = 0; xu < du; xu++) {
          x[u] = xu;
          const a = xd >= 0 ? at(x[0], x[1], x[2]) : 0;
          const b = xd < dd - 1 ? at(x[0] + q[0], x[1] + q[1], x[2] + q[2]) : 0;
          if ((a !== 0) === (b !== 0)) {
            mask[n] = 0;
            aoMask[n] = 0;
          } else {
            const matIdx = a !== 0 ? a : b;
            if (!passesFilter(matIdx)) {
              mask[n] = 0;
              aoMask[n] = 0;
            } else {
              const val = a !== 0 ? a : -b;
              const aoPlane = a !== 0 ? xd + 1 : xd;
              const ao0 = sampleAO(aoPlane, xu, xv, -1, -1);
              const ao1 = sampleAO(aoPlane, xu, xv, 1, -1);
              const ao2 = sampleAO(aoPlane, xu, xv, 1, 1);
              const ao3 = sampleAO(aoPlane, xu, xv, -1, 1);
              mask[n] = val;
              aoMask[n] = ao0 | (ao1 << 2) | (ao2 << 4) | (ao3 << 6);
            }
          }
          n++;
        }
      }

      xd++;
      x[d] = xd;

      n = 0;
      for (let j = 0; j < dv; j++) {
        for (let i = 0; i < du; ) {
          const c = mask[n]!;
          if (c === 0) {
            i++;
            n++;
            continue;
          }
          const aoPack = aoMask[n]!;

          let w = 1;
          while (i + w < du && mask[n + w] === c && aoMask[n + w] === aoPack) {
            w++;
          }

          let h = 1;
          let done = false;
          while (j + h < dv) {
            for (let k = 0; k < w; k++) {
              const idx = n + k + h * du;
              if (mask[idx] !== c || aoMask[idx] !== aoPack) {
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
          const shade = filterMode === "emissive" ? 1 : (FACE_SHADE[shadeIdx] ?? 1);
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

          const ao0 = aoPack & 3;
          const ao1 = (aoPack >> 2) & 3;
          const ao2 = (aoPack >> 4) & 3;
          const ao3 = (aoPack >> 6) & 3;
          const aoVerts = [ao0, ao1, ao2, ao3] as const;

          const quadUvs: ReadonlyArray<readonly [number, number]> = [
            [0, 0],
            [w, 0],
            [w, h],
            [0, h],
          ];

          const verts = [v0, v1, v2, v3] as const;
          for (let k = 0; k < 4; k++) {
            const vert = verts[k]!;
            const aoMul = filterMode === "emissive" ? 1 : shade * (AO_CURVE[aoVerts[k]!] ?? 1);
            positions.push(
              offsetWorldX + vert[0] * voxelSize,
              offsetWorldY + vert[1] * voxelSize,
              offsetWorldZ + vert[2] * voxelSize,
            );
            normals.push(nx, ny, nz);
            colors.push(r * aoMul, g * aoMul, bCol * aoMul);
            uvs.push(quadUvs[k]![0], quadUvs[k]![1]);
          }

          const flipDiag = ao0 + ao2 < ao1 + ao3;
          if (!backFace) {
            if (flipDiag) {
              indices.push(
                vertexCount + 1,
                vertexCount + 2,
                vertexCount + 3,
                vertexCount + 1,
                vertexCount + 3,
                vertexCount,
              );
            } else {
              indices.push(
                vertexCount,
                vertexCount + 1,
                vertexCount + 2,
                vertexCount,
                vertexCount + 2,
                vertexCount + 3,
              );
            }
          } else if (flipDiag) {
            indices.push(
              vertexCount + 1,
              vertexCount + 3,
              vertexCount + 2,
              vertexCount + 1,
              vertexCount,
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
              aoMask[n + k + l * du] = 0;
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
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
  };
}
