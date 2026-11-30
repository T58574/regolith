/**
 * Global 255-color Mars & Colony Voxel Palette (index 0 = air).
 * Shared between client greedy mesher and procedural building voxel generators.
 */
export interface PaletteEntry {
  hex: string;
  emissive?: boolean;
  alpha?: number;
}

export const PAL = {
  AIR: 0,
  // Mars terrain (1..19)
  DUST_LIGHT: 1,
  DUST_MID: 2,
  DUST_DARK: 3,
  DUST_SHADOW: 4,
  DUNE_GOLD: 5,
  DUNE_OCHRE: 6,
  CRATER_RIM: 7,
  CRATER_FLOOR: 8,
  ROCK_LIGHT: 9,
  ROCK_DARK: 10,
  ICE_SURFACE: 11,
  ICE_DEEP: 12,
  RARE_VEIN: 13,
  RARE_GLINT: 14,
  DRY_RIVER: 15,
  REGOLITH_PILE: 16,

  // Colony structures & metals (20..45)
  HULL_WHITE: 20,
  HULL_LIGHT: 21,
  HULL_GRAY: 22,
  STEEL_DARK: 23,
  STEEL_CHARCOAL: 24,
  ORANGE_TRIM: 25,
  RUST_PIPE: 26,
  SOLAR_CELL: 27,
  SOLAR_FRAME: 28,
  GLASS_TINT: 29,
  WINDOW_WARM: 30,
  GLOW_CYAN: 31,
  GLOW_AMBER: 32,
  GLOW_GREEN: 33,
  GLOW_RED: 34,
  GOLD_FOIL: 35,
  COPPER_COIL: 36,
  GREEN_FOLIAGE: 37,
  WATER_BLUE: 38,
  CONCRETE_PAD: 39,
  HAZARD_YELLOW: 40,
} as const;

export const PALETTE_TABLE: Record<number, PaletteEntry> = {
  [PAL.DUST_LIGHT]: { hex: "#cc9165" },
  [PAL.DUST_MID]: { hex: "#b4764f" },
  [PAL.DUST_DARK]: { hex: "#996042" },
  [PAL.DUST_SHADOW]: { hex: "#523021" },
  [PAL.DUNE_GOLD]: { hex: "#d69d6e" },
  [PAL.DUNE_OCHRE]: { hex: "#bd7f51" },
  [PAL.CRATER_RIM]: { hex: "#7d4b33" },
  [PAL.CRATER_FLOOR]: { hex: "#623a28" },
  [PAL.ROCK_LIGHT]: { hex: "#594c46" },
  [PAL.ROCK_DARK]: { hex: "#382a24" },
  [PAL.ICE_SURFACE]: { hex: "#b3d4e6" },
  [PAL.ICE_DEEP]: { hex: "#7fb3d5" },
  [PAL.RARE_VEIN]: { hex: "#6d5285" },
  [PAL.RARE_GLINT]: { hex: "#b68cd9", emissive: true },
  [PAL.DRY_RIVER]: { hex: "#85523b" },
  [PAL.REGOLITH_PILE]: { hex: "#a66b47" },

  [PAL.HULL_WHITE]: { hex: "#dde2e8" },
  [PAL.HULL_LIGHT]: { hex: "#b8c2cc" },
  [PAL.HULL_GRAY]: { hex: "#7c8794" },
  [PAL.STEEL_DARK]: { hex: "#434a54" },
  [PAL.STEEL_CHARCOAL]: { hex: "#282c32" },
  [PAL.ORANGE_TRIM]: { hex: "#df6f44" },
  [PAL.RUST_PIPE]: { hex: "#8f4b32" },
  [PAL.SOLAR_CELL]: { hex: "#1b3358" },
  [PAL.SOLAR_FRAME]: { hex: "#9aa5b1" },
  [PAL.GLASS_TINT]: { hex: "#7ec4cf", alpha: 0.55 },
  [PAL.WINDOW_WARM]: { hex: "#ffcf75", emissive: true },
  [PAL.GLOW_CYAN]: { hex: "#5eead4", emissive: true },
  [PAL.GLOW_AMBER]: { hex: "#f59e0b", emissive: true },
  [PAL.GLOW_GREEN]: { hex: "#4ade80", emissive: true },
  [PAL.GLOW_RED]: { hex: "#f87171", emissive: true },
  [PAL.GOLD_FOIL]: { hex: "#d4a441" },
  [PAL.COPPER_COIL]: { hex: "#b86b3d" },
  [PAL.GREEN_FOLIAGE]: { hex: "#4d8b31" },
  [PAL.WATER_BLUE]: { hex: "#3b82c4" },
  [PAL.CONCRETE_PAD]: { hex: "#6c6560" },
  [PAL.HAZARD_YELLOW]: { hex: "#e5b83b" },
};

export function hexToRgbNormalized(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
