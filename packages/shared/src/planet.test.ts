import { describe, expect, it } from "vitest";
import {
  PLANET_FACES,
  PLANET_FACE_SIZE,
  PLANET_TOTAL_CELLS,
} from "./constants.js";
import {
  faceCoordToUnitDir,
  getPlanetNeighbors,
  planetCellKey,
  planetSurfaceDistanceCells,
  unitDirToFaceCoord,
  type PlanetFace,
} from "./planet.js";
import { generateMarsTerrain, getBiomeAt } from "./terrain.js";

describe("Cubed-sphere planet geometry & seamless terrain", () => {
  it("bijectively maps face coordinates to sphere directions and back", () => {
    for (let f = 0; f < PLANET_FACES; f++) {
      const face = f as PlanetFace;
      for (const fx of [0.5, 12.25, 24, 35.75, 47.5]) {
        for (const fy of [0.5, 11.5, 24, 39.25, 47.5]) {
          const dir = faceCoordToUnitDir(face, fx, fy);
          const back = unitDirToFaceCoord(dir.x, dir.y, dir.z);
          expect(back.face).toBe(face);
          expect(back.x).toBeCloseTo(fx, 4);
          expect(back.y).toBeCloseTo(fy, 4);
        }
      }
    }
  });

  it("has 100% symmetric 4-neighbor adjacency and full 13,824-cell global connectivity", () => {
    // Verify symmetry on every single one of the 55,296 directed edges
    for (let f = 0; f < PLANET_FACES; f++) {
      const face = f as PlanetFace;
      for (let y = 0; y < PLANET_FACE_SIZE; y++) {
        for (let x = 0; x < PLANET_FACE_SIZE; x++) {
          const selfKey = planetCellKey(face, x, y);
          const nbrs = getPlanetNeighbors(face, x, y);
          expect(nbrs).toHaveLength(4);
          for (const n of nbrs) {
            const nk = planetCellKey(n.face, n.x, n.y);
            expect(nk).not.toBe(selfKey);
            const back = getPlanetNeighbors(n.face, n.x, n.y);
            const hasSelf = back.some((b) => planetCellKey(b.face, b.x, b.y) === selfKey);
            expect(hasSelf).toBe(true);
          }
        }
      }
    }

    // BFS from landing site must reach all 13,824 cells across all 6 faces
    const visited = new Uint8Array(PLANET_TOTAL_CELLS);
    const queue: number[] = [planetCellKey(0, 24, 24)];
    visited[queue[0]!] = 1;
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++]!;
      const f = Math.floor(cur / (PLANET_FACE_SIZE * PLANET_FACE_SIZE)) as PlanetFace;
      const rem = cur % (PLANET_FACE_SIZE * PLANET_FACE_SIZE);
      const y = Math.floor(rem / PLANET_FACE_SIZE);
      const x = rem % PLANET_FACE_SIZE;
      for (const n of getPlanetNeighbors(f, x, y)) {
        const nk = planetCellKey(n.face, n.x, n.y);
        if (!visited[nk]) {
          visited[nk] = 1;
          queue.push(nk);
        }
      }
    }
    expect(queue.length).toBe(PLANET_TOTAL_CELLS);
  });

  it("generates polar ice caps on faces 4 and 5 and flat landing plains on face 0", () => {
    const terrain = generateMarsTerrain(2049);
    expect(terrain.heights.length).toBe(PLANET_TOTAL_CELLS);
    expect(getBiomeAt(terrain, 0, 24, 24)).toBe("plains");
    expect(getBiomeAt(terrain, 4, 24, 24)).toBe("ice_vein");
    expect(getBiomeAt(terrain, 5, 24, 24)).toBe("ice_vein");

    // Cross-face distance between adjacent edge cells (0, 47, 24) and (1, 0, 24) should be ~1 cell
    const seamDist = planetSurfaceDistanceCells(0, 47.5, 24.5, 1, 0.5, 24.5);
    expect(seamDist).toBeGreaterThan(0.7);
    expect(seamDist).toBeLessThan(1.3);
  });
});
