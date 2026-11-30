import { SIM_TICK_HZ, type BuildingDef, type PowerCableSegment, type PowerStats } from "@marscolony/shared";

export interface PowerNodeInput {
  id: number;
  def: BuildingDef;
  x: number;
  y: number;
  level: 1 | 2 | 3;
  hp: number;
}

export interface PowerNodeResult {
  connected: boolean;
  lossFraction: number;
}

export interface PowerSolveResult {
  nodes: Map<number, PowerNodeResult>;
  cables: PowerCableSegment[];
  stats: PowerStats;
  nextBatteryKwh: number;
}

const STANDARD_LINK_RADIUS = 6;
const JUNCTION_LINK_RADIUS = 10;
const LOSS_PER_CELL = 0.02;
const JUNCTION_TRUNK_LOSS_PER_CELL = 0.005;
const JUNCTION_FIXED_OVERHEAD = 0.05;

function centerOf(n: PowerNodeInput): [number, number] {
  return [n.x + n.def.footprint[0] / 2, n.y + n.def.footprint[1] / 2];
}

function levelPowerMultiplier(level: 1 | 2 | 3, isProducer: boolean): number {
  if (isProducer) {
    return level === 1 ? 1 : level === 2 ? 1.4 : 1.85;
  }
  return level === 1 ? 1 : level === 2 ? 1.25 : 1.5;
}

/**
 * Deterministic power grid solver:
 * - Links buildings automatically via nearest valid spans (6 cells standard, 10 cells via Cable Junction).
 * - Computes Dijkstra minimum transmission loss from power producers & batteries.
 * - Resolves daylight solar output, battery charge/discharge, and brownout ratio.
 */
export function solvePowerGrid(
  inputs: PowerNodeInput[],
  isDay: boolean,
  currentBatteryKwh: number,
): PowerSolveResult {
  const sorted = [...inputs].sort((a, b) => a.id - b.id);
  const byId = new Map(sorted.map((n) => [n.id, n]));

  // Build adjacency graph deterministically
  const adj = new Map<number, Array<{ to: number; dist: number; edgeLoss: number }>>();
  for (const n of sorted) adj.set(n.id, []);

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    const [ax, ay] = centerOf(a);
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      const [bx, by] = centerOf(b);
      const dist = Math.hypot(ax - bx, ay - by);
      const isJunctionEdge = a.def.id === "cable_junction" || b.def.id === "cable_junction";
      const maxRange = isJunctionEdge ? JUNCTION_LINK_RADIUS : STANDARD_LINK_RADIUS;
      if (dist <= maxRange) {
        const edgeLoss = isJunctionEdge
          ? JUNCTION_FIXED_OVERHEAD + dist * JUNCTION_TRUNK_LOSS_PER_CELL
          : dist * LOSS_PER_CELL;
        adj.get(a.id)!.push({ to: b.id, dist, edgeLoss });
        adj.get(b.id)!.push({ to: a.id, dist, edgeLoss });
      }
    }
  }

  // Dijkstra from all power sources (producers or batteries) to minimize cumulative loss
  const bestLoss = new Map<number, number>();
  const parent = new Map<number, number>();
  const visited = new Set<number>();

  for (const n of sorted) {
    const isSource = n.def.powerKw > 0 || (n.def.batteryKwh ?? 0) > 0;
    if (isSource) {
      bestLoss.set(n.id, 0);
    }
  }

  while (visited.size < sorted.length) {
    let curId: number | null = null;
    let curLoss = Infinity;
    for (const n of sorted) {
      if (visited.has(n.id)) continue;
      const loss = bestLoss.get(n.id);
      if (loss !== undefined && loss < curLoss) {
        curLoss = loss;
        curId = n.id;
      }
    }
    if (curId === null) break;
    visited.add(curId);

    const neighbors = adj.get(curId) ?? [];
    for (const edge of neighbors) {
      if (visited.has(edge.to)) continue;
      const candLoss = Math.min(0.85, curLoss + edge.edgeLoss);
      const prev = bestLoss.get(edge.to);
      if (prev === undefined || candLoss < prev) {
        bestLoss.set(edge.to, candLoss);
        parent.set(edge.to, curId);
      }
    }
  }

  // Build spanning cable visual segments from shortest-loss tree
  const cables: PowerCableSegment[] = [];
  for (const [childId, parentId] of parent.entries()) {
    const child = byId.get(childId);
    const par = byId.get(parentId);
    if (!child || !par) continue;
    const [fx, fy] = centerOf(par);
    const [tx, ty] = centerOf(child);
    cables.push({
      fromX: Number(fx.toFixed(2)),
      fromY: Number(fy.toFixed(2)),
      toX: Number(tx.toFixed(2)),
      toY: Number(ty.toFixed(2)),
      lossPct: Number(((bestLoss.get(childId) ?? 0) * 100).toFixed(1)),
    });
  }

  // Also link isolated power sources to each other if within range (so solar -> hope shows a cable)
  const linkedPairs = new Set(
    cables.map((c) => `${c.fromX},${c.fromY}-${c.toX},${c.toY}`),
  );
  const sources = sorted.filter((n) => n.def.powerKw > 0 || (n.def.batteryKwh ?? 0) > 0);
  for (let i = 1; i < sources.length; i++) {
    const s = sources[i]!;
    const neighbors = adj.get(s.id) ?? [];
    let bestNeighbor: { to: number; dist: number; edgeLoss: number } | null = null;
    for (const edge of neighbors) {
      if (edge.to < s.id && (!bestNeighbor || edge.dist < bestNeighbor.dist)) {
        bestNeighbor = edge;
      }
    }
    if (bestNeighbor) {
      const target = byId.get(bestNeighbor.to)!;
      const [fx, fy] = centerOf(target);
      const [tx, ty] = centerOf(s);
      const k = `${fx.toFixed(2)},${fy.toFixed(2)}-${tx.toFixed(2)},${ty.toFixed(2)}`;
      if (!linkedPairs.has(k)) {
        cables.push({
          fromX: Number(fx.toFixed(2)),
          fromY: Number(fy.toFixed(2)),
          toX: Number(tx.toFixed(2)),
          toY: Number(ty.toFixed(2)),
          lossPct: Number((bestNeighbor.edgeLoss * 100).toFixed(1)),
        });
      }
    }
  }

  const nodes = new Map<number, PowerNodeResult>();
  let supplyKw = 0;
  let demandKw = 0;
  let batteryMaxKwh = 0;

  for (const n of sorted) {
    const loss = bestLoss.get(n.id);
    const connected = loss !== undefined;
    nodes.set(n.id, { connected, lossFraction: loss ?? 1 });

    const hpFactor = Math.max(0, Math.min(1, n.hp / n.def.maxHp));
    if (connected) {
      batteryMaxKwh += (n.def.batteryKwh ?? 0) * (n.level === 1 ? 1 : n.level === 2 ? 1.4 : 1.85);
    }

    if (n.def.powerKw > 0) {
      const solarBlocked = n.def.daylightOnly && !isDay;
      if (!solarBlocked) {
        supplyKw += n.def.powerKw * levelPowerMultiplier(n.level, true) * hpFactor;
      }
    } else if (n.def.powerKw < 0 && connected) {
      const baseDemand = Math.abs(n.def.powerKw) * levelPowerMultiplier(n.level, false);
      const effectiveDemand = baseDemand / Math.max(0.15, 1 - (loss ?? 0));
      demandKw += effectiveDemand;
    }
  }

  // Battery charge/discharge step (1 tick = 0.1s; scale kWh smoothly so battery lasts ~1 Mars night)
  const clampedBattery = Math.min(batteryMaxKwh, Math.max(0, currentBatteryKwh));
  const netKw = supplyKw - demandKw;
  // Energy unit per tick: 1 kW for 1 sol (1200 ticks) = 10 kWh equivalent in game pacing
  const energyDelta = (netKw / SIM_TICK_HZ) * 0.08;

  let nextBatteryKwh = clampedBattery;
  let brownoutRatio = 1;

  if (netKw >= 0) {
    nextBatteryKwh = Math.min(batteryMaxKwh, clampedBattery + energyDelta);
    brownoutRatio = 1;
  } else {
    const needed = Math.abs(energyDelta);
    if (clampedBattery >= needed) {
      nextBatteryKwh = clampedBattery - needed;
      brownoutRatio = 1;
    } else {
      const batteryContributionKw = clampedBattery / (0.08 / SIM_TICK_HZ);
      nextBatteryKwh = 0;
      brownoutRatio = demandKw > 0 ? Math.min(1, (supplyKw + batteryContributionKw) / demandKw) : 1;
    }
  }

  return {
    nodes,
    cables,
    nextBatteryKwh: Number(nextBatteryKwh.toFixed(4)),
    stats: {
      supplyKw: Number(supplyKw.toFixed(1)),
      demandKw: Number(demandKw.toFixed(1)),
      batteryKwh: Number(nextBatteryKwh.toFixed(1)),
      batteryMaxKwh: Number(batteryMaxKwh.toFixed(1)),
      brownoutRatio: Number(brownoutRatio.toFixed(3)),
    },
  };
}
