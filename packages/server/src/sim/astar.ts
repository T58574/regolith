import { GRID_SIZE_CELLS, cellKey, isCellInBounds, type GridCoord } from "@marscolony/shared";

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Deterministic 4-neighbor A* on the 64x64 grid.
 * Tie-breaks strictly by cellKey so identical inputs always yield identical paths.
 */
export function findGridPath(
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  blockedCells: ReadonlySet<number>,
  maxExpansions = 1600,
): GridCoord[] {
  const sx = Math.max(0, Math.min(GRID_SIZE_CELLS - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(GRID_SIZE_CELLS - 1, Math.round(startY)));
  const gx = Math.max(0, Math.min(GRID_SIZE_CELLS - 1, Math.round(goalX)));
  const gy = Math.max(0, Math.min(GRID_SIZE_CELLS - 1, Math.round(goalY)));

  const startKey = cellKey(sx, sy);
  const goalKey = cellKey(gx, gy);
  if (startKey === goalKey) return [];

  const total = GRID_SIZE_CELLS * GRID_SIZE_CELLS;
  const gScore = new Float32Array(total).fill(Infinity);
  const fScore = new Float32Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  gScore[startKey] = 0;
  fScore[startKey] = Math.abs(gx - sx) + Math.abs(gy - sy);
  const open: number[] = [startKey];
  inOpen[startKey] = 1;

  let expansions = 0;

  while (open.length > 0 && expansions < maxExpansions) {
    // Pick lowest fScore, deterministic tie-break on cellKey
    let bestIdx = 0;
    let bestKey = open[0]!;
    let bestF = fScore[bestKey]!;
    for (let i = 1; i < open.length; i++) {
      const k = open[i]!;
      const f = fScore[k]!;
      if (f < bestF || (f === bestF && k < bestKey)) {
        bestF = f;
        bestKey = k;
        bestIdx = i;
      }
    }

    open.splice(bestIdx, 1);
    inOpen[bestKey] = 0;

    if (bestKey === goalKey) {
      const path: GridCoord[] = [];
      let cur = goalKey;
      while (cur !== startKey && cur !== -1) {
        path.push({
          x: cur % GRID_SIZE_CELLS,
          y: Math.floor(cur / GRID_SIZE_CELLS),
        });
        cur = cameFrom[cur]!;
      }
      path.reverse();
      return path;
    }

    closed[bestKey] = 1;
    expansions++;

    const cx = bestKey % GRID_SIZE_CELLS;
    const cy = Math.floor(bestKey / GRID_SIZE_CELLS);
    const baseG = gScore[bestKey]!;

    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isCellInBounds(nx, ny)) continue;
      const nk = cellKey(nx, ny);
      if (closed[nk]) continue;
      if (nk !== goalKey && blockedCells.has(nk)) continue;

      const tentativeG = baseG + 1;
      if (tentativeG < gScore[nk]!) {
        cameFrom[nk] = bestKey;
        gScore[nk] = tentativeG;
        fScore[nk] = tentativeG + Math.abs(gx - nx) + Math.abs(gy - ny);
        if (!inOpen[nk]) {
          open.push(nk);
          inOpen[nk] = 1;
        }
      }
    }
  }

  return [];
}

/** Finds the closest walkable cell adjacent to a building footprint. */
export function findNearestAdjacentCell(
  fromX: number,
  fromY: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  blockedCells: ReadonlySet<number>,
): GridCoord | null {
  let best: GridCoord | null = null;
  let bestDist = Infinity;

  for (let y = by - 1; y <= by + bh; y++) {
    for (let x = bx - 1; x <= bx + bw; x++) {
      const inside = x >= bx && x < bx + bw && y >= by && y < by + bh;
      if (inside) continue;
      if (!isCellInBounds(x, y)) continue;
      if (blockedCells.has(cellKey(x, y))) continue;

      const d = Math.abs(x - fromX) + Math.abs(y - fromY);
      if (
        d < bestDist ||
        (d === bestDist && best !== null && cellKey(x, y) < cellKey(best.x, best.y))
      ) {
        bestDist = d;
        best = { x, y };
      }
    }
  }

  return best;
}
