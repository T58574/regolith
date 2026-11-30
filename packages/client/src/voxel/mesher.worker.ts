import {
  CHUNK_SIZE_CELLS,
  PAL,
  PALETTE_TABLE,
  VOXEL_SIZE_METERS,
  faceCoordToSpherePoint,
  faceCoordToUnitDir,
  hexToRgbNormalized,
  planetCellKey,
  stepPlanetCell,
  type PlanetFace,
  type Vec3,
} from "@marscolony/shared";

export interface MeshPlanetChunkRequest {
  type: "mesh_planet_chunk";
  requestId: number;
  face: PlanetFace;
  cx: number;
  cy: number;
  heights: Uint8Array;
  biomes: Uint8Array;
}

export interface MeshPlanetChunkResponse {
  type: "planet_chunk_meshed";
  requestId: number;
  face: PlanetFace;
  cx: number;
  cy: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  triangles: number;
}

const RGB_CACHE = new Map<number, [number, number, number]>();

function getRgb(palIdx: number): [number, number, number] {
  let c = RGB_CACHE.get(palIdx);
  if (!c) {
    const entry = PALETTE_TABLE[palIdx];
    c = entry ? hexToRgbNormalized(entry.hex) : [0.7, 0.45, 0.3];
    RGB_CACHE.set(palIdx, c);
  }
  return c;
}

function hashCell(f: number, x: number, y: number, salt: number): number {
  let h = Math.imul(f + 7, 374761393) ^ Math.imul(x + 13, 668265263) ^ Math.imul(y + 29, 2147483647) ^ salt;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function biomeTopPalette(biomeIdx: number, jitter: number): number {
  switch (biomeIdx) {
    case 1: // crater
      return jitter > 0.65 ? PAL.CRATER_RIM : PAL.CRATER_FLOOR;
    case 2: // dune
      return jitter > 0.48 ? PAL.DUNE_GOLD : PAL.DUNE_OCHRE;
    case 3: // rock
      return jitter > 0.55 ? PAL.ROCK_LIGHT : PAL.ROCK_DARK;
    case 4: // ice_vein / polar cap
      return jitter > 0.42 ? PAL.ICE_SURFACE : PAL.ICE_DEEP;
    case 5: // rare_vein
      return jitter > 0.8 ? PAL.RARE_GLINT : PAL.RARE_VEIN;
    case 6: // dry_river / canyon
      return jitter > 0.55 ? PAL.DRY_RIVER : PAL.DUST_DARK;
    default: // plains
      return jitter > 0.72 ? PAL.DUST_LIGHT : jitter > 0.25 ? PAL.DUST_MID : PAL.DUST_DARK;
  }
}

function biomeCliffPalette(biomeIdx: number): number {
  switch (biomeIdx) {
    case 4:
      return PAL.ICE_DEEP;
    case 3:
      return PAL.ROCK_DARK;
    case 5:
      return PAL.RARE_VEIN;
    default:
      return PAL.DUST_SHADOW;
  }
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Meshes one 8x8 curved planetary chunk onto the Mars cubed-sphere with:
 * - Crisp terraced radial columns with exact neighbor cliff skirts (zero cracks across cube seams!)
 * - Subtle 2x2 micro-relief color variation & 4-corner cliff ambient occlusion
 * - Procedural 3D Martian boulders & crystal outcrops on rock/crater/vein cells
 */
function meshPlanetChunk(req: MeshPlanetChunkRequest): MeshPlanetChunkResponse {
  const { face, cx, cy, heights, biomes } = req;
  const startX = cx * CHUNK_SIZE_CELLS;
  const startY = cy * CHUNK_SIZE_CELLS;

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let vCount = 0;

  const pushQuad = (
    p0: Vec3,
    p1: Vec3,
    p2: Vec3,
    p3: Vec3,
    n: Vec3,
    rgb: [number, number, number],
    ao0: number,
    ao1: number,
    ao2: number,
    ao3: number,
    uvScaleU = 1,
    uvScaleV = 1,
  ) => {
    const pts = [p0, p1, p2, p3] as const;
    const aos = [ao0, ao1, ao2, ao3] as const;
    const qUvs: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [uvScaleU, 0],
      [uvScaleU, uvScaleV],
      [0, uvScaleV],
    ];
    for (let i = 0; i < 4; i++) {
      const p = pts[i]!;
      const a = aos[i]!;
      positions.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      colors.push(rgb[0] * a, rgb[1] * a, rgb[2] * a);
      uvs.push(qUvs[i]![0], qUvs[i]![1]);
    }
    indices.push(vCount, vCount + 1, vCount + 2, vCount, vCount + 2, vCount + 3);
    vCount += 4;
  };

  const sampleH = (f: PlanetFace, x: number, y: number): number =>
    heights[planetCellKey(f, x, y)] ?? 5;

  const neighborH = (x: number, y: number, dx: -1 | 0 | 1, dy: -1 | 0 | 1): number => {
    const nbr = stepPlanetCell(face, x, y, dx, dy);
    return sampleH(nbr.face, nbr.x, nbr.y);
  };

  for (let ly = 0; ly < CHUNK_SIZE_CELLS; ly++) {
    const gy = startY + ly;
    for (let lx = 0; lx < CHUNK_SIZE_CELLS; lx++) {
      const gx = startX + lx;
      const key = planetCellKey(face, gx, gy);
      const h = heights[key] ?? 5;
      const biome = biomes[key] ?? 0;
      const elev = h * VOXEL_SIZE_METERS;

      const hLeft = neighborH(gx, gy, -1, 0);
      const hRight = neighborH(gx, gy, 1, 0);
      const hDown = neighborH(gx, gy, 0, -1);
      const hUp = neighborH(gx, gy, 0, 1);

      // 4-corner ambient occlusion when adjacent cells rise higher than this cell
      const ao00 = 1 - (hLeft > h ? 0.14 : 0) - (hDown > h ? 0.14 : 0);
      const ao10 = 1 - (hRight > h ? 0.14 : 0) - (hDown > h ? 0.14 : 0);
      const ao11 = 1 - (hRight > h ? 0.14 : 0) - (hUp > h ? 0.14 : 0);
      const ao01 = 1 - (hLeft > h ? 0.14 : 0) - (hUp > h ? 0.14 : 0);

      // Subdivide each 3m cell into 2x2 micro-tiles for richer mineral texture & micro-variation
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const fx0 = gx + sx * 0.5;
          const fx1 = fx0 + 0.5;
          const fy0 = gy + sy * 0.5;
          const fy1 = fy0 + 0.5;

          const jitter = hashCell(face, gx * 2 + sx, gy * 2 + sy, 0x31f2);
          const pal = biomeTopPalette(biome, jitter);
          const baseRgb = getRgb(pal);
          const shadeJitter = 0.94 + jitter * 0.12;
          const rgb: [number, number, number] = [
            baseRgb[0] * shadeJitter,
            baseRgb[1] * shadeJitter,
            baseRgb[2] * shadeJitter,
          ];

          const p0 = faceCoordToSpherePoint(face, fx0, fy0, elev);
          const p1 = faceCoordToSpherePoint(face, fx1, fy0, elev);
          const p2 = faceCoordToSpherePoint(face, fx1, fy1, elev);
          const p3 = faceCoordToSpherePoint(face, fx0, fy1, elev);
          const nTop = faceCoordToUnitDir(face, fx0 + 0.25, fy0 + 0.25);

          // Bilinearly interpolate cell corner AO to the sub-tile corners
          const interpAo = (u: number, v: number) =>
            (1 - u) * (1 - v) * ao00 +
            u * (1 - v) * ao10 +
            u * v * ao11 +
            (1 - u) * v * ao01;

          pushQuad(
            p0,
            p1,
            p2,
            p3,
            nTop,
            rgb,
            interpAo(sx * 0.5, sy * 0.5),
            interpAo((sx + 1) * 0.5, sy * 0.5),
            interpAo((sx + 1) * 0.5, (sy + 1) * 0.5),
            interpAo(sx * 0.5, (sy + 1) * 0.5),
            1,
            1,
          );
        }
      }

      // Exposed cliff walls wherever neighbor is lower (strata-shaded vertical skirts)
      const cliffBaseRgb = getRgb(biomeCliffPalette(biome));
      const emitCliff = (
        ax0: number,
        ay0: number,
        ax1: number,
        ay1: number,
        lowerH: number,
      ) => {
        if (lowerH >= h) return;
        const lowElev = lowerH * VOXEL_SIZE_METERS - 0.08;
        const topA = faceCoordToSpherePoint(face, ax0, ay0, elev);
        const topB = faceCoordToSpherePoint(face, ax1, ay1, elev);
        const botB = faceCoordToSpherePoint(face, ax1, ay1, lowElev);
        const botA = faceCoordToSpherePoint(face, ax0, ay0, lowElev);
        // Outward normal: (topA - topB) x (botB - topB)
        const sideN = norm3(cross3(sub3(topA, topB), sub3(botB, topB)));
        const layers = Math.max(1, h - lowerH);
        pushQuad(topB, topA, botA, botB, sideN, cliffBaseRgb, 0.92, 0.92, 0.64, 0.64, 2, layers);
      };

      // Counter-clockwise winding viewed from outside the cliff
      emitCliff(gx + 1, gy, gx + 1, gy + 1, hRight); // +U wall
      emitCliff(gx, gy + 1, gx, gy, hLeft);          // -U wall
      emitCliff(gx + 1, gy + 1, gx, gy + 1, hUp);    // +V wall
      emitCliff(gx, gy, gx + 1, gy, hDown);          // -V wall

      // Decorative low-profile 3D Martian pebbles / ice crystals / ore glints outside landing center
      const isLandingApron = face === 0 && Math.hypot(gx - 23.5, gy - 23.5) < 6;
      const rockRoll = hashCell(face, gx, gy, 0x77b1);
      const spawnProp =
        !isLandingApron &&
        ((biome === 3 && rockRoll > 0.72) ||
          (biome === 1 && rockRoll > 0.84) ||
          (biome === 5 && rockRoll > 0.78) ||
          (biome === 4 && rockRoll > 0.86) ||
          (biome === 0 && rockRoll > 0.945));

      if (spawnProp) {
        const ox = 0.25 + hashCell(face, gx, gy, 0x11) * 0.45;
        const oy = 0.25 + hashCell(face, gx, gy, 0x22) * 0.45;
        const sizeF = 0.12 + hashCell(face, gx, gy, 0x33) * 0.14;
        const hProp = 0.25 + hashCell(face, gx, gy, 0x44) * 0.42;
        const propPal =
          biome === 5
            ? PAL.RARE_GLINT
            : biome === 4
              ? PAL.ICE_SURFACE
              : biome === 3
                ? PAL.ROCK_DARK
                : PAL.ROCK_LIGHT;
        const pRgb = getRgb(propPal);

        const b0 = faceCoordToSpherePoint(face, gx + ox, gy + oy, elev - 0.05);
        const b1 = faceCoordToSpherePoint(face, gx + ox + sizeF, gy + oy, elev - 0.05);
        const b2 = faceCoordToSpherePoint(face, gx + ox + sizeF, gy + oy + sizeF, elev - 0.05);
        const b3 = faceCoordToSpherePoint(face, gx + ox, gy + oy + sizeF, elev - 0.05);

        const t0 = faceCoordToSpherePoint(face, gx + ox + sizeF * 0.12, gy + oy + sizeF * 0.12, elev + hProp);
        const t1 = faceCoordToSpherePoint(face, gx + ox + sizeF * 0.88, gy + oy + sizeF * 0.12, elev + hProp);
        const t2 = faceCoordToSpherePoint(face, gx + ox + sizeF * 0.88, gy + oy + sizeF * 0.88, elev + hProp);
        const t3 = faceCoordToSpherePoint(face, gx + ox + sizeF * 0.12, gy + oy + sizeF * 0.88, elev + hProp);
        const pn = faceCoordToUnitDir(face, gx + ox + sizeF * 0.5, gy + oy + sizeF * 0.5);

        pushQuad(t0, t1, t2, t3, pn, pRgb, 1, 1, 1, 1, 1, 1);
        pushQuad(t1, t0, b0, b1, norm3(cross3(sub3(t0, t1), sub3(b1, t1))), pRgb, 0.9, 0.9, 0.65, 0.65, 1, 1);
        pushQuad(t2, t1, b1, b2, norm3(cross3(sub3(t1, t2), sub3(b2, t2))), pRgb, 0.85, 0.85, 0.62, 0.62, 1, 1);
        pushQuad(t3, t2, b2, b3, norm3(cross3(sub3(t2, t3), sub3(b3, t3))), pRgb, 0.8, 0.8, 0.6, 0.6, 1, 1);
        pushQuad(t0, t3, b3, b0, norm3(cross3(sub3(t3, t0), sub3(b0, t0))), pRgb, 0.85, 0.85, 0.62, 0.62, 1, 1);
      }
    }
  }

  return {
    type: "planet_chunk_meshed",
    requestId: req.requestId,
    face,
    cx,
    cy,
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    triangles: indices.length / 3,
  };
}

self.onmessage = (evt: MessageEvent<MeshPlanetChunkRequest>) => {
  const req = evt.data;
  if (req.type !== "mesh_planet_chunk") return;
  const res = meshPlanetChunk(req);
  self.postMessage(res, {
    transfer: [
      res.positions.buffer,
      res.normals.buffer,
      res.colors.buffer,
      res.uvs.buffer,
      res.indices.buffer,
    ],
  });
};
