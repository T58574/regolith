import { describe, expect, it } from "vitest";
import { planetCellKey } from "@marscolony/shared";
import { findGridPath, findNearestAdjacentCell } from "./astar.js";

describe("deterministic spherical planet A*", () => {
  it("routes cleanly around a vertical obstacle wall", () => {
    const blocked = new Set<number>();
    for (let y = 8; y <= 14; y++) {
      blocked.add(planetCellKey(0, 10, y));
    }

    const pathA = findGridPath(0, 8, 10, 0, 12, 10, blocked);
    const pathB = findGridPath(0, 8, 10, 0, 12, 10, blocked);

    expect(pathA.length).toBeGreaterThan(4);
    expect(pathA).toEqual(pathB);
    expect(pathA[pathA.length - 1]).toEqual({ face: 0, x: 12, y: 10 });
    for (const step of pathA) {
      expect(blocked.has(planetCellKey(step.face, step.x, step.y))).toBe(false);
    }
  });

  it("routes seamlessly across cube-face seams around the planet", () => {
    const blocked = new Set<number>();
    const path = findGridPath(0, 46, 24, 1, 2, 24, blocked);
    expect(path.length).toBe(4);
    expect(path.some((p) => p.face === 0)).toBe(true);
    expect(path[path.length - 1]).toEqual({ face: 1, x: 2, y: 24 });
  });

  it("picks the closest unblocked cell adjacent to a 2x2 building", () => {
    const blocked = new Set<number>([
      planetCellKey(0, 20, 20),
      planetCellKey(0, 21, 20),
      planetCellKey(0, 20, 21),
      planetCellKey(0, 21, 21),
    ]);
    const adj = findNearestAdjacentCell(0, 16, 20, 0, 20, 20, 2, 2, blocked);
    expect(adj).toEqual({ face: 0, x: 19, y: 20 });
  });

  it("moves diagonally across open terrain without corner-cutting", () => {
    const blocked = new Set<number>();
    const diagPath = findGridPath(0, 10, 10, 0, 14, 14, blocked);
    expect(diagPath).toEqual([
      { face: 0, x: 11, y: 11 },
      { face: 0, x: 12, y: 12 },
      { face: 0, x: 13, y: 13 },
      { face: 0, x: 14, y: 14 },
    ]);

    // Block (11, 10) so diagonal (10,10)->(11,11) cannot cut the corner
    blocked.add(planetCellKey(0, 11, 10));
    const safePath = findGridPath(0, 10, 10, 0, 11, 11, blocked);
    expect(safePath).toEqual([
      { face: 0, x: 10, y: 11 },
      { face: 0, x: 11, y: 11 },
    ]);
  });
});
