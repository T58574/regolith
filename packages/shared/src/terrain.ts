import { GRID_SIZE_CELLS } from "./constants.js";
import { cellKey } from "./coords.js";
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
  size: number;
  /** Voxel surface elevation per cell (integer 2..11). */
  heights: Uint8Array;
  /** Biome index into BIOME_LIST per cell. */
  biomes: Uint8Array;
}

function hash2d(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2d(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);

  const v00 = hash2d(x0, y0, seed);
  const v10 = hash2d(x0 + 1, y0, seed);
  const v01 = hash2d(x0, y0 + 1, seed);
  const v11 = hash2d(x0 + 1, y0 + 1, seed);

  const a = v00 + (v10 - v00) * fx;
  const b = v01 + (v11 - v01) * fx;
  return a + (b - a) * fy;
}

function fbm2d(x: number, y: number, seed: number): number {
  let value = 0;
  let amp = 0.55;
  let freq = 1;
  for (let oct = 0; oct < 4; oct++) {
    value += valueNoise2d(x * freq, y * freq, seed + oct * 97) * amp;
    freq *= 2;
    amp *= 0.5;
  }
  return value;
}

/**
 * Generates deterministic Mars heightmap + biomes shared identically
 * by both server simulation and client voxel chunk builder.
 */
export function generateMarsTerrain(seed: number): MarsTerrain {
  const size = GRID_SIZE_CELLS;
  const heights = new Uint8Array(size * size);
  const biomes = new Uint8Array(size * size);
  const prng = new Mulberry32(seed ^ 0x51a7c3);

  const center = size / 2;

  // Deterministic crater stamps outside landing apron
  const craters: Array<{ x: number; y: number; r: number; depth: number }> = [];
  for (let i = 0; i < 9; i++) {
    const angle = prng.next() * Math.PI * 2;
    const dist = 12 + prng.next() * 19;
    const cx = Math.round(center + Math.cos(angle) * dist);
    const cy = Math.round(center + Math.sin(angle) * dist);
    const r = 3.5 + prng.next() * 4.5;
    craters.push({ x: cx, y: cy, r, depth: 2.2 + prng.next() * 1.4 });
  }

  // Deterministic resource veins: guarantee at least one nearby ice_vein & rare_vein
  const icePatches: Array<{ x: number; y: number; r: number }> = [
    { x: 22, y: 24, r: 3.4 },
    { x: 44, y: 20, r: 4.0 },
    { x: 14, y: 48, r: 4.2 },
  ];
  const rarePatches: Array<{ x: number; y: number; r: number }> = [
    { x: 42, y: 40, r: 3.0 },
    { x: 16, y: 14, r: 3.4 },
    { x: 52, y: 50, r: 3.6 },
  ];

  // Slight deterministic jitter on patch centers
  for (const p of [...icePatches, ...rarePatches]) {
    p.x = Math.max(4, Math.min(size - 5, p.x + prng.nextInt(-3, 3)));
    p.y = Math.max(4, Math.min(size - 5, p.y + prng.nextInt(-3, 3)));
  }

  const riverOffset = prng.next() * 8;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = cellKey(x, y);
      const distCenter = Math.hypot(x - center + 0.5, y - center + 0.5);

      const n = fbm2d(x / 16, y / 16, seed);
      const duneWave = Math.sin((x * 0.32 + y * 0.14) + n * 2.5) * 0.5 + 0.5;

      let h = 4.0 + n * 3.8 + (duneWave > 0.65 ? 0.6 : 0);
      let biomeIdx = 0; // plains

      if (duneWave > 0.72 && n < 0.55) {
        biomeIdx = 2; // dune
      }
      if (n > 0.66) {
        biomeIdx = 3; // rock
        h += 1.4;
      }

      // Dry river winding channel
      const riverY = center + 15 + Math.sin(x * 0.16 + riverOffset) * 5.5;
      if (Math.abs(y - riverY) < 2.2) {
        biomeIdx = 6; // dry_river
        h -= 1.3;
      }

      // Craters
      for (const c of craters) {
        const d = Math.hypot(x - c.x, y - c.y);
        if (d < c.r) {
          const norm = d / c.r;
          h -= (1 - norm * norm) * c.depth;
          biomeIdx = 1; // crater
        } else if (d < c.r + 1.8) {
          h += (1 - (d - c.r) / 1.8) * 1.1;
          biomeIdx = 1;
        }
      }

      // Resource veins
      for (const p of icePatches) {
        if (Math.hypot(x - p.x, y - p.y) <= p.r) {
          biomeIdx = 4; // ice_vein
        }
      }
      for (const p of rarePatches) {
        if (Math.hypot(x - p.x, y - p.y) <= p.r) {
          biomeIdx = 5; // rare_vein
        }
      }

      // Flatten landing apron around Hope shuttle (center 30..34)
      if (distCenter < 7.5) {
        const blend = smoothstep(Math.min(1, Math.max(0, (distCenter - 4.2) / 3.3)));
        h = 5.0 * (1 - blend) + h * blend;
        if (distCenter < 4.5) {
          biomeIdx = 0; // plains
        }
      }

      heights[idx] = Math.max(2, Math.min(11, Math.round(h)));
      biomes[idx] = biomeIdx;
    }
  }

  return { seed: seed >>> 0, size, heights, biomes };
}

export function getBiomeAt(terrain: MarsTerrain, x: number, y: number): Biome {
  const idx = terrain.biomes[cellKey(x, y)] ?? 0;
  return BIOME_LIST[idx] ?? "plains";
}

export function getHeightAt(terrain: MarsTerrain, x: number, y: number): number {
  return terrain.heights[cellKey(x, y)] ?? 4;
}
