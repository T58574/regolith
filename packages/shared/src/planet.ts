import {
  CELL_SIZE_METERS,
  CHUNKS_PER_AXIS,
  PLANET_FACES,
  PLANET_FACE_SIZE,
  PLANET_RADIUS_METERS,
} from "./constants.js";

export type PlanetFace = 0 | 1 | 2 | 3 | 4 | 5;

export interface PlanetCell {
  face: PlanetFace;
  x: number;
  y: number;
}

export interface PlanetFloatCoord {
  face: PlanetFace;
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface FaceBasis {
  readonly face: PlanetFace;
  readonly name: string;
  readonly normal: Vec3;
  readonly axisU: Vec3;
  readonly axisV: Vec3;
}

/**
 * Right-handed orthonormal basis for all 6 cube faces (`axisU x axisV === normal`):
 * - 0 (+Z): Prime Equatorial Plain (Landing Site)
 * - 1 (+X): Eastern Highlands
 * - 2 (-Z): Antipodal Basin
 * - 3 (-X): Western Canyons
 * - 4 (+Y): North Polar Cap
 * - 5 (-Y): South Polar Cap
 */
export const PLANET_FACE_BASES: readonly FaceBasis[] = [
  { face: 0, name: "Equatorial Prime", normal: { x: 0, y: 0, z: 1 }, axisU: { x: 1, y: 0, z: 0 }, axisV: { x: 0, y: 1, z: 0 } },
  { face: 1, name: "Eastern Highlands", normal: { x: 1, y: 0, z: 0 }, axisU: { x: 0, y: 0, z: -1 }, axisV: { x: 0, y: 1, z: 0 } },
  { face: 2, name: "Far Meridian", normal: { x: 0, y: 0, z: -1 }, axisU: { x: -1, y: 0, z: 0 }, axisV: { x: 0, y: 1, z: 0 } },
  { face: 3, name: "Western Canyons", normal: { x: -1, y: 0, z: 0 }, axisU: { x: 0, y: 0, z: 1 }, axisV: { x: 0, y: 1, z: 0 } },
  { face: 4, name: "North Polar Cap", normal: { x: 0, y: 1, z: 0 }, axisU: { x: 1, y: 0, z: 0 }, axisV: { x: 0, y: 0, z: -1 } },
  { face: 5, name: "South Polar Cap", normal: { x: 0, y: -1, z: 0 }, axisU: { x: 1, y: 0, z: 0 }, axisV: { x: 0, y: 0, z: 1 } },
] as const;

const QUARTER_PI = Math.PI / 4;
const INV_QUARTER_PI = 4 / Math.PI;
const FACE_CELLS = PLANET_FACE_SIZE * PLANET_FACE_SIZE;

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function isValidFace(face: number): face is PlanetFace {
  return Number.isInteger(face) && face >= 0 && face < PLANET_FACES;
}

export function isPlanetCellInBounds(face: number, x: number, y: number): boolean {
  return (
    isValidFace(face) &&
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < PLANET_FACE_SIZE &&
    y < PLANET_FACE_SIZE
  );
}

export function isPlanetFootprintInBounds(
  face: number,
  x: number,
  y: number,
  width: number,
  height: number,
): boolean {
  return (
    isPlanetCellInBounds(face, x, y) &&
    width >= 1 &&
    height >= 1 &&
    x + width <= PLANET_FACE_SIZE &&
    y + height <= PLANET_FACE_SIZE
  );
}

export function planetCellKey(face: PlanetFace, x: number, y: number): number {
  return face * FACE_CELLS + y * PLANET_FACE_SIZE + x;
}

export function unpackPlanetCellKey(key: number): PlanetCell {
  const face = Math.floor(key / FACE_CELLS) as PlanetFace;
  const rem = key % FACE_CELLS;
  const y = Math.floor(rem / PLANET_FACE_SIZE);
  const x = rem % PLANET_FACE_SIZE;
  return { face, x, y };
}

export function planetChunkKey(face: PlanetFace, cx: number, cy: number): number {
  return face * (CHUNKS_PER_AXIS * CHUNKS_PER_AXIS) + cy * CHUNKS_PER_AXIS + cx;
}

/**
 * Equiangular cubed-sphere projection: maps continuous face coordinates (fx, fy) in [0, 48]
 * to a unit direction vector on the sphere with minimal corner area distortion.
 */
export function faceCoordToUnitDir(face: PlanetFace, fx: number, fy: number): Vec3 {
  const basis = PLANET_FACE_BASES[face]!;
  const s = (fx / PLANET_FACE_SIZE) * 2 - 1;
  const t = (fy / PLANET_FACE_SIZE) * 2 - 1;
  const a = Math.tan(s * QUARTER_PI);
  const b = Math.tan(t * QUARTER_PI);

  return normalize3({
    x: basis.normal.x + a * basis.axisU.x + b * basis.axisV.x,
    y: basis.normal.y + a * basis.axisU.y + b * basis.axisV.y,
    z: basis.normal.z + a * basis.axisU.z + b * basis.axisV.z,
  });
}

export function faceCoordToSpherePoint(
  face: PlanetFace,
  fx: number,
  fy: number,
  elevationMeters = 0,
): Vec3 {
  const dir = faceCoordToUnitDir(face, fx, fy);
  const r = PLANET_RADIUS_METERS + elevationMeters;
  return { x: dir.x * r, y: dir.y * r, z: dir.z * r };
}

/**
 * Exact inverse of faceCoordToUnitDir: projects any 3D direction vector onto its
 * dominant cube face and continuous coordinates (fx, fy) in [0, 48].
 */
export function unitDirToFaceCoord(dx: number, dy: number, dz: number): PlanetFloatCoord {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);

  let face: PlanetFace;
  if (az >= ax && az >= ay) {
    face = dz >= 0 ? 0 : 2;
  } else if (ax >= ay && ax >= az) {
    face = dx >= 0 ? 1 : 3;
  } else {
    face = dy >= 0 ? 4 : 5;
  }

  const basis = PLANET_FACE_BASES[face]!;
  const dir: Vec3 = { x: dx, y: dy, z: dz };
  const denom = Math.max(1e-9, dot3(dir, basis.normal));
  const a = dot3(dir, basis.axisU) / denom;
  const b = dot3(dir, basis.axisV) / denom;

  const s = Math.atan(a) * INV_QUARTER_PI;
  const t = Math.atan(b) * INV_QUARTER_PI;

  const fx = Math.max(0, Math.min(PLANET_FACE_SIZE, (s + 1) * 0.5 * PLANET_FACE_SIZE));
  const fy = Math.max(0, Math.min(PLANET_FACE_SIZE, (t + 1) * 0.5 * PLANET_FACE_SIZE));
  return { face, x: fx, y: fy };
}

export function unitDirToPlanetCell(dx: number, dy: number, dz: number): PlanetCell {
  const fc = unitDirToFaceCoord(dx, dy, dz);
  return {
    face: fc.face,
    x: Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.floor(fc.x))),
    y: Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.floor(fc.y))),
  };
}

export function unitDirToLatLon(dx: number, dy: number, dz: number): { latDeg: number; lonDeg: number } {
  const len = Math.hypot(dx, dy, dz) || 1;
  const latDeg = Math.asin(Math.max(-1, Math.min(1, dy / len))) * (180 / Math.PI);
  const lonDeg = Math.atan2(dx / len, dz / len) * (180 / Math.PI);
  return {
    latDeg: Number(latDeg.toFixed(1)),
    lonDeg: Number(lonDeg.toFixed(1)),
  };
}

export interface TangentFrame {
  position: Vec3;
  normal: Vec3;
  tangentU: Vec3;
  tangentV: Vec3;
}

/**
 * Right-handed orthonormal surface frame (`tangentU x tangentV === normal`)
 * at continuous face coordinates (fx, fy) and height above base planet radius.
 */
export function getCellTangentFrame(
  face: PlanetFace,
  fx: number,
  fy: number,
  elevationMeters = 0,
): TangentFrame {
  const normal = faceCoordToUnitDir(face, fx, fy);
  const eps = 0.05;
  const pU = faceCoordToUnitDir(face, Math.min(PLANET_FACE_SIZE, fx + eps), fy);
  const pU0 = faceCoordToUnitDir(face, Math.max(0, fx - eps), fy);
  const rawU: Vec3 = { x: pU.x - pU0.x, y: pU.y - pU0.y, z: pU.z - pU0.z };
  const projU = dot3(rawU, normal);
  const tangentU = normalize3({
    x: rawU.x - projU * normal.x,
    y: rawU.y - projU * normal.y,
    z: rawU.z - projU * normal.z,
  });
  const tangentV = normalize3(cross3(normal, tangentU));
  const r = PLANET_RADIUS_METERS + elevationMeters;
  return {
    position: { x: normal.x * r, y: normal.y * r, z: normal.z * r },
    normal,
    tangentU,
    tangentV,
  };
}

/**
 * Exact symmetric 4-neighbor stepping across all 6 cubed-sphere faces.
 * Stepping across an edge projects 1/N past the shared cube boundary onto the adjacent face,
 * guaranteeing exact involution symmetry (`B in neighbors(A) <=> A in neighbors(B)`).
 */
export function stepPlanetCell(
  face: PlanetFace,
  x: number,
  y: number,
  dx: -1 | 0 | 1,
  dy: -1 | 0 | 1,
): PlanetCell {
  const nx = x + dx;
  const ny = y + dy;
  if (nx >= 0 && nx < PLANET_FACE_SIZE && ny >= 0 && ny < PLANET_FACE_SIZE) {
    return { face, x: nx, y: ny };
  }

  const basis = PLANET_FACE_BASES[face]!;
  const eps = 1 / PLANET_FACE_SIZE;
  let uEdge = ((x + 0.5) / PLANET_FACE_SIZE) * 2 - 1;
  let vEdge = ((y + 0.5) / PLANET_FACE_SIZE) * 2 - 1;

  if (nx < 0) uEdge = -1;
  else if (nx >= PLANET_FACE_SIZE) uEdge = 1;
  if (ny < 0) vEdge = -1;
  else if (ny >= PLANET_FACE_SIZE) vEdge = 1;

  // Step 1/N inward along the adjacent cube face
  const p: Vec3 = {
    x: basis.normal.x * (1 - eps) + basis.axisU.x * uEdge + basis.axisV.x * vEdge,
    y: basis.normal.y * (1 - eps) + basis.axisU.y * uEdge + basis.axisV.y * vEdge,
    z: basis.normal.z * (1 - eps) + basis.axisU.z * uEdge + basis.axisV.z * vEdge,
  };

  // Determine adjacent face by dominant axis of p
  const ax = Math.abs(p.x);
  const ay = Math.abs(p.y);
  const az = Math.abs(p.z);
  let adjFace: PlanetFace;
  if (az >= ax && az >= ay) adjFace = p.z >= 0 ? 0 : 2;
  else if (ax >= ay && ax >= az) adjFace = p.x >= 0 ? 1 : 3;
  else adjFace = p.y >= 0 ? 4 : 5;

  const adjBasis = PLANET_FACE_BASES[adjFace]!;
  const uAdj = dot3(p, adjBasis.axisU);
  const vAdj = dot3(p, adjBasis.axisV);

  const tx = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.floor(((uAdj + 1) * 0.5) * PLANET_FACE_SIZE)));
  const ty = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.floor(((vAdj + 1) * 0.5) * PLANET_FACE_SIZE)));
  return { face: adjFace, x: tx, y: ty };
}

export function getPlanetNeighbors(face: PlanetFace, x: number, y: number): PlanetCell[] {
  return [
    stepPlanetCell(face, x, y, 1, 0),
    stepPlanetCell(face, x, y, -1, 0),
    stepPlanetCell(face, x, y, 0, 1),
    stepPlanetCell(face, x, y, 0, -1),
  ];
}

/**
 * Great-circle surface distance between two points on the planet, measured in cell units (~3m/cell).
 */
export function planetSurfaceDistanceCells(
  aFace: PlanetFace,
  aFx: number,
  aFy: number,
  bFace: PlanetFace,
  bFx: number,
  bFy: number,
): number {
  const da = faceCoordToUnitDir(aFace, aFx, aFy);
  const db = faceCoordToUnitDir(bFace, bFx, bFy);
  const cosAngle = Math.max(-1, Math.min(1, dot3(da, db)));
  const arcMeters = PLANET_RADIUS_METERS * Math.acos(cosAngle);
  return arcMeters / CELL_SIZE_METERS;
}

/**
 * Advances a unit on the planet surface toward a target along the great-circle geodesic
 * by `stepCells` cell units, smoothly crossing cube-face seams when needed.
 */
export function advanceAlongPlanetSurface(
  curFace: PlanetFace,
  curX: number,
  curY: number,
  dstFace: PlanetFace,
  dstX: number,
  dstY: number,
  stepCells: number,
): { face: PlanetFace; x: number; y: number; heading: number; arrived: boolean } {
  const dirA = faceCoordToUnitDir(curFace, curX + 0.5, curY + 0.5);
  const dirB = faceCoordToUnitDir(dstFace, dstX + 0.5, dstY + 0.5);
  const cosAngle = Math.max(-1, Math.min(1, dot3(dirA, dirB)));
  const angle = Math.acos(cosAngle);
  const distCells = (PLANET_RADIUS_METERS * angle) / CELL_SIZE_METERS;

  if (distCells <= stepCells || angle < 1e-6) {
    return {
      face: dstFace,
      x: Number(dstX.toFixed(4)),
      y: Number(dstY.toFixed(4)),
      heading: 0,
      arrived: true,
    };
  }

  const t = stepCells / distCells;
  const sinAngle = Math.sin(angle);
  const wA = Math.sin((1 - t) * angle) / sinAngle;
  const wB = Math.sin(t * angle) / sinAngle;
  const nextDir = normalize3({
    x: dirA.x * wA + dirB.x * wB,
    y: dirA.y * wA + dirB.y * wB,
    z: dirA.z * wA + dirB.z * wB,
  });

  const nextCoord = unitDirToFaceCoord(nextDir.x, nextDir.y, nextDir.z);
  // Local tangent heading on the new face
  const frame = getCellTangentFrame(nextCoord.face, nextCoord.x, nextCoord.y, 0);
  const toDst: Vec3 = {
    x: dirB.x - nextDir.x,
    y: dirB.y - nextDir.y,
    z: dirB.z - nextDir.z,
  };
  const hu = dot3(toDst, frame.tangentU);
  const hv = dot3(toDst, frame.tangentV);
  const heading = Number(Math.atan2(hv, hu).toFixed(3));

  return {
    face: nextCoord.face,
    x: Number(Math.max(0, Math.min(PLANET_FACE_SIZE - 0.001, nextCoord.x - 0.5)).toFixed(4)),
    y: Number(Math.max(0, Math.min(PLANET_FACE_SIZE - 0.001, nextCoord.y - 0.5)).toFixed(4)),
    heading,
    arrived: false,
  };
}
