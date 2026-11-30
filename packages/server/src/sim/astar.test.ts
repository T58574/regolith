import { describe, expect, it } from "vitest";
import { cellKey } from "@marscolony/shared";
import { findGridPath, findNearestAdjacentCell } from "./astar.js";

describe("deterministic grid A*", () => {
  it("routes cleanly around a vertical obstacle wall", () => {
    const blocked = new Set<number>();
    for (let y = 8; y <= 14; y++) {
      blocked.add(cellKey(10, y));
    }

    const pathA = findGridPath(8, 10, 12, 10, blocked);
    const pathB = findGridPath(8, 10, 12, 10, blocked);

    expect(pathA.length).toBeGreaterThan(4);
    expect(pathA).toEqual(pathB);
    expect(pathA[pathA.length - 1]).toEqual({ x: 12, y: 10 });
    for (const step of pathA) {
      expect(blocked.has(cellKey(step.x, step.y))).toBe(false);
    }
  });

  it("picks the closest unblocked cell adjacent to a 2x2 building", () => {
    const blocked = new Set<number>([
      cellKey(20, 20),
      cellKey(21, 20),
      cellKey(20, 21),
      cellKey(21, 21),
    ]);
    const adj = findNearestAdjacentCell(16, 20, 20, 20, 2, 2, blocked);
    expect(adj).toEqual({ x: 19, y: 20 });
  });
});
