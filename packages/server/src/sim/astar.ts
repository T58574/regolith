import {
  PLANET_FACE_SIZE,
  PLANET_TOTAL_CELLS,
  getPlanetNeighbors,
  planetCellKey,
  planetSurfaceDistanceCells,
  stepPlanetCell,
  unpackPlanetCellKey,
  type PlanetCell,
  type PlanetFace,
} from "@marscolony/shared";

/**
 * Deterministic 4-neighbor spherical A* across all 6 cubed-sphere planet faces (13,824 cells).
 * Uses great-circle surface distance as admissible heuristic and strictly tie-breaks by planetCellKey.
 */
export function findGridPath(
  startFace: PlanetFace,
  startX: number,
  startY: number,
  goalFace: PlanetFace,
  goalX: number,
  goalY: number,
  blockedCells: ReadonlySet<number>,
  maxExpansions = 2400,
): PlanetCell[] {
  const sx = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.round(startX)));
  const sy = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.round(startY)));
  const gx = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.round(goalX)));
  const gy = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.round(goalY)));

  const startKey = planetCellKey(startFace, sx, sy);
  const goalKey = planetCellKey(goalFace, gx, gy);
  if (startKey === goalKey) return [];

  const gScore = new Float32Array(PLANET_TOTAL_CELLS).fill(Infinity);
  const fScore = new Float32Array(PLANET_TOTAL_CELLS).fill(Infinity);
  const cameFrom = new Int32Array(PLANET_TOTAL_CELLS).fill(-1);
  const closed = new Uint8Array(PLANET_TOTAL_CELLS);
  const inOpen = new Uint8Array(PLANET_TOTAL_CELLS);

  gScore[startKey] = 0;
  fScore[startKey] = planetSurfaceDistanceCells(startFace, sx + 0.5, sy + 0.5, goalFace, gx + 0.5, gy + 0.5);
  const open: number[] = [startKey];
  inOpen[startKey] = 1;

  let expansions = 0;

  while (open.length > 0 && expansions < maxExpansions) {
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
      const path: PlanetCell[] = [];
      let cur = goalKey;
      while (cur !== startKey && cur !== -1) {
        path.push(unpackPlanetCellKey(cur));
        cur = cameFrom[cur]!;
      }
      path.reverse();
      return path;
    }

    closed[bestKey] = 1;
    expansions++;

    const curCell = unpackPlanetCellKey(bestKey);
    const baseG = gScore[bestKey]!;

    const tryNeighbor = (nbrFace: PlanetFace, nbrX: number, nbrY: number, stepCost: number) => {
      const nk = planetCellKey(nbrFace, nbrX, nbrY);
      if (closed[nk]) return;
      if (nk !== goalKey && blockedCells.has(nk)) return;

      const tentativeG = baseG + stepCost;
      if (tentativeG < gScore[nk]!) {
        cameFrom[nk] = bestKey;
        gScore[nk] = tentativeG;
        const h = planetSurfaceDistanceCells(nbrFace, nbrX + 0.5, nbrY + 0.5, goalFace, gx + 0.5, gy + 0.5);
        fScore[nk] = tentativeG + h;
        if (!inOpen[nk]) {
          open.push(nk);
          inOpen[nk] = 1;
        }
      }
    };

    for (const nbr of getPlanetNeighbors(curCell.face, curCell.x, curCell.y)) {
      tryNeighbor(nbr.face, nbr.x, nbr.y, 1);
    }

    // 8-way diagonal movement within face bounds (preventing corner-cutting)
    for (const dx of [-1, 1] as const) {
      for (const dy of [-1, 1] as const) {
        const nx = curCell.x + dx;
        const ny = curCell.y + dy;
        if (nx < 0 || nx >= PLANET_FACE_SIZE || ny < 0 || ny >= PLANET_FACE_SIZE) continue;
        const orthA = planetCellKey(curCell.face, nx, curCell.y);
        const orthB = planetCellKey(curCell.face, curCell.x, ny);
        if (blockedCells.has(orthA) || blockedCells.has(orthB)) continue;
        tryNeighbor(curCell.face, nx, ny, Math.SQRT2);
      }
    }
  }

  return [];
}

/** Finds the closest walkable cell adjacent to a building footprint (including across face seams). */
export function findNearestAdjacentCell(
  fromFace: PlanetFace,
  fromX: number,
  fromY: number,
  bFace: PlanetFace,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  blockedCells: ReadonlySet<number>,
): PlanetCell | null {
  const candidates = new Map<number, PlanetCell>();
  for (let dy = 0; dy < bh; dy++) {
    for (let dx = 0; dx < bw; dx++) {
      const cx = bx + dx;
      const cy = by + dy;
      for (const [sx, sy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nbr = stepPlanetCell(bFace, cx, cy, sx, sy);
        const inside =
          nbr.face === bFace &&
          nbr.x >= bx &&
          nbr.x < bx + bw &&
          nbr.y >= by &&
          nbr.y < by + bh;
        if (inside) continue;
        const key = planetCellKey(nbr.face, nbr.x, nbr.y);
        if (!blockedCells.has(key)) {
          candidates.set(key, nbr);
        }
      }
    }
  }

  let best: PlanetCell | null = null;
  let bestDist = Infinity;
  let bestKey = Infinity;

  for (const [key, cell] of candidates.entries()) {
    const d = planetSurfaceDistanceCells(
      fromFace,
      fromX + 0.5,
      fromY + 0.5,
      cell.face,
      cell.x + 0.5,
      cell.y + 0.5,
    );
    if (d < bestDist - 1e-5 || (Math.abs(d - bestDist) <= 1e-5 && key < bestKey)) {
      bestDist = d;
      bestKey = key;
      best = cell;
    }
  }

  return best;
}
