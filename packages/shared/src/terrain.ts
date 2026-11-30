import { PLANET_FACES, PLANET_FACE_SIZE, PLANET_TOTAL_CELLS } from "./constants.js";
import {
  faceCoordToUnitDir,
  planetCellKey,
  type PlanetFace,
  type Vec3,
} from "./planet.js";
import { Mulberry32 } from "./prng.js";
import type { Biome } from "./schemas.js";

export const BIOME_LIST: readonly Biome[] = [
  "plains",
  "crater",
  "dune",
  "rock",
  "ice_vein",
  "rare_vein",
  "dry_river",
] as const;

export interface MarsTerrain {
  seed: number;
  faces: number;
  faceSize: number;
  /** Voxel elevation per cell (integer 2..13, 0.5m steps above base planet radius). */
  heights: Uint8Array;
  /** Biome index into BIOME_LIST per cell. */
  biomes: Uint8Array;
}

function hash3d(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x, 374761393) ^
    Math.imul(y, 668265263) ^
    Math.imul(z, 2147483647) ^
    Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise3d(x: number, y: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);
  const fz = smoothstep(z - z0);

  const c000 = hash3d(x0, y0, z0, seed);
  const c100 = hash3d(x0 + 1, y0, z0, seed);
  const c010 = hash3d(x0, y0 + 1, z0, seed);
  const c110 = hash3d(x0 + 1, y0 + 1, z0, seed);
  const c001 = hash3d(x0, y0, z0 + 1, seed);
  const c101 = hash3d(x0 + 1, y0, z0 + 1, seed);
  const c011 = hash3d(x0, y0 + 1, z0 + 1, seed);
  const c111 = hash3d(x0 + 1, y0 + 1, z0 + 1, seed);

  const x00 = c000 + (c100 - c000) * fx;
  const x10 = c010 + (c110 - c010) * fx;
  const x01 = c001 + (c101 - c001) * fx;
  const x11 = c011 + (c111 - c011) * fx;

  const y0v = x00 + (x10 - x00) * fy;
  const y1v = x01 + (x11 - x01) * fy;
  return y0v + (y1v - y0v) * fz;
}

function fbm3d(x: number, y: number, z: number, seed: number): number {
  let value = 0;
  let amp = 0.52;
  let freq = 1;
  for (let oct = 0; oct < 4; oct++) {
    value += valueNoise3d(x * freq, y * freq, z * freq, seed + oct * 131) * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return value;
}

function randomUnitVec(prng: Mulberry32): Vec3 {
  const z = prng.next() * 2 - 1;
  const theta = prng.next() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - z * z));
  return { x: r * Math.cos(theta), y: z, z: r * Math.sin(theta) };
}

/**
 * Generates seamless 3D spherical Mars terrain across all 6 cube faces (13,824 cells):
 * - North & South polar ice caps (`|ny| > 0.78`)
 * - Equatorial canyon system (Valles Marineris)
 * - 28 spherical impact craters crossing face seams seamlessly
 * - Flat equatorial landing apron at Face 0 center (24, 24) with nearby ice & rare veins
 */
export function generateMarsTerrain(seed: number): MarsTerrain {
  const heights = new Uint8Array(PLANET_TOTAL_CELLS);
  const biomes = new Uint8Array(PLANET_TOTAL_CELLS);
  const prng = new Mulberry32(seed ^ 0x51a7c3);

  const landingDir = faceCoordToUnitDir(0, PLANET_FACE_SIZE / 2, PLANET_FACE_SIZE / 2);

  // 28 planetary craters distributed across the sphere (avoiding landing zone)
  const craters: Array<{ dir: Vec3; angularR: number; depth: number }> = [];
  for (let i = 0; i < 36 && craters.length < 28; i++) {
    const dir = randomUnitVec(prng);
    const dotLanding = dir.x * landingDir.x + dir.y * landingDir.y + dir.z * landingDir.z;
    if (dotLanding > 0.96) continue;
    const angularR = 0.065 + prng.next() * 0.11;
    craters.push({ dir, angularR, depth: 2.3 + prng.next() * 1.8 });
  }

  // Scattered rare metal & ice veins across all 6 faces
  const iceVeins: Array<{ dir: Vec3; angularR: number }> = [
    // Guaranteed nearby ice vein on Face 0 (north-west of landing apron)
    { dir: faceCoordToUnitDir(0, 15 + prng.nextInt(-1, 1), 16 + prng.nextInt(-1, 1)), angularR: 0.085 },
  ];
  const rareVeins: Array<{ dir: Vec3; angularR: number }> = [
    // Guaranteed nearby rare metal vein on Face 0 (south-east of landing apron)
    { dir: faceCoordToUnitDir(0, 34 + prng.nextInt(-1, 1), 32 + prng.nextInt(-1, 1)), angularR: 0.08 },
  ];

  for (let i = 0; i < 16; i++) {
    const dir = randomUnitVec(prng);
    const dotL = dir.x * landingDir.x + dir.y * landingDir.y + dir.z * landingDir.z;
    if (dotL > 0.975) continue;
    if (i % 2 === 0) {
      iceVeins.push({ dir, angularR: 0.075 + prng.next() * 0.05 });
    } else {
      rareVeins.push({ dir, angularR: 0.065 + prng.next() * 0.045 });
    }
  }

  const canyonPhase = prng.next() * Math.PI * 2;

  for (let f = 0; f < PLANET_FACES; f++) {
    const face = f as PlanetFace;
    for (let y = 0; y < PLANET_FACE_SIZE; y++) {
      for (let x = 0; x < PLANET_FACE_SIZE; x++) {
        const idx = planetCellKey(face, x, y);
        const dir = faceCoordToUnitDir(face, x + 0.5, y + 0.5);

        // Seamless 3D spherical fBM noise
        const nMacro = fbm3d(dir.x * 2.6 + 5.1, dir.y * 2.6 + 1.7, dir.z * 2.6 - 3.3, seed);
        const nDetail = fbm3d(dir.x * 8.5 - 2.2, dir.y * 8.5 + 4.4, dir.z * 8.5 + 1.1, seed ^ 0x9e37);
        const lon = Math.atan2(dir.x, dir.z);
        const lat = Math.asin(Math.max(-1, Math.min(1, dir.y)));
        const duneWave = Math.sin(lon * 16 + lat * 8 + nMacro * 3.5) * 0.5 + 0.5;

        let h = 4.2 + nMacro * 4.4 + (nDetail - 0.5) * 1.4;
        let biomeIdx = 0; // plains

        if (duneWave > 0.7 && nMacro < 0.56) {
          biomeIdx = 2; // dune
          h += 0.5;
        }
        if (nMacro > 0.64) {
          biomeIdx = 3; // rock highlands
          h += 1.9;
        }

        // Valles Marineris equatorial canyon belt (away from landing apron)
        const canyonLat = Math.sin(lon * 2.0 + canyonPhase) * 0.14;
        if (Math.abs(lat - canyonLat) < 0.065 && dir.z < 0.65) {
          biomeIdx = 6; // dry_river / canyon
          h -= 2.1;
        }

        // Polar Ice Caps (North & South Mars caps)
        const absY = Math.abs(dir.y);
        const polarThreshold = 0.78 + (nDetail - 0.5) * 0.08;
        if (absY > polarThreshold) {
          biomeIdx = 4; // ice_vein
          h = Math.max(h, 6.2 + (absY - polarThreshold) * 14);
        }

        // Impact craters (seamless across cube faces via dot product angle)
        for (const c of craters) {
          const d = Math.acos(Math.max(-1, Math.min(1, dir.x * c.dir.x + dir.y * c.dir.y + dir.z * c.dir.z)));
          if (d < c.angularR) {
            const norm = d / c.angularR;
            h -= (1 - norm * norm) * c.depth;
            biomeIdx = 1; // crater
          } else if (d < c.angularR * 1.38) {
            const rimT = 1 - (d - c.angularR) / (c.angularR * 0.38);
            h += rimT * 1.35;
            biomeIdx = 1;
          }
        }

        // Ice & Rare Metal veins
        for (const v of iceVeins) {
          const d = Math.acos(Math.max(-1, Math.min(1, dir.x * v.dir.x + dir.y * v.dir.y + dir.z * v.dir.z)));
          if (d <= v.angularR) biomeIdx = 4; // ice_vein
        }
        for (const v of rareVeins) {
          const d = Math.acos(Math.max(-1, Math.min(1, dir.x * v.dir.x + dir.y * v.dir.y + dir.z * v.dir.z)));
          if (d <= v.angularR) biomeIdx = 5; // rare_vein
        }

        // Flatten equatorial landing apron around Face 0 center (24, 24)
        const distLandingAngle = Math.acos(
          Math.max(-1, Math.min(1, dir.x * landingDir.x + dir.y * landingDir.y + dir.z * landingDir.z)),
        );
        const distLandingCells = (distLandingAngle * 92) / 3;
        if (distLandingCells < 7.8) {
          const blend = smoothstep(Math.min(1, Math.max(0, (distLandingCells - 4.5) / 3.3)));
          h = 5.0 * (1 - blend) + h * blend;
          if (distLandingCells < 4.8) {
            biomeIdx = 0; // plains
          }
        }

        heights[idx] = Math.max(2, Math.min(13, Math.round(h)));
        biomes[idx] = biomeIdx;
      }
    }
  }

  return {
    seed: seed >>> 0,
    faces: PLANET_FACES,
    faceSize: PLANET_FACE_SIZE,
    heights,
    biomes,
  };
}

export function getBiomeAt(terrain: MarsTerrain, face: PlanetFace, x: number, y: number): Biome {
  const cx = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.floor(x)));
  const cy = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.floor(y)));
  const idx = terrain.biomes[planetCellKey(face, cx, cy)] ?? 0;
  return BIOME_LIST[idx] ?? "plains";
}

export function getHeightAt(terrain: MarsTerrain, face: PlanetFace, x: number, y: number): number {
  const cx = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.floor(x)));
  const cy = Math.max(0, Math.min(PLANET_FACE_SIZE - 1, Math.floor(y)));
  return terrain.heights[planetCellKey(face, cx, cy)] ?? 5;
}
