import { PAL, VOXELS_PER_CELL } from "@marscolony/shared";

export interface VoxelVolume {
  w: number;
  h: number;
  d: number;
  data: Uint8Array;
}

function createVolume(cellsW: number, heightVoxels: number, cellsD: number): VoxelVolume {
  const w = cellsW * VOXELS_PER_CELL;
  const d = cellsD * VOXELS_PER_CELL;
  return {
    w,
    h: heightVoxels,
    d,
    data: new Uint8Array(w * heightVoxels * d),
  };
}

function setV(v: VoxelVolume, x: number, y: number, z: number, color: number): void {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  if (xi < 0 || yi < 0 || zi < 0 || xi >= v.w || yi >= v.h || zi >= v.d) return;
  v.data[(yi * v.d + zi) * v.w + xi] = color;
}

function box(
  v: VoxelVolume,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  color: number,
): void {
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        setV(v, x, y, z, color);
      }
    }
  }
}

function dome(
  v: VoxelVolume,
  cx: number,
  y0: number,
  cz: number,
  radius: number,
  color: number,
  hollow = false,
): void {
  const r2 = radius * radius;
  const ir2 = (radius - 1.1) * (radius - 1.1);
  for (let dy = 0; dy <= Math.ceil(radius); dy++) {
    for (let dz = -Math.ceil(radius); dz <= Math.ceil(radius); dz++) {
      for (let dx = -Math.ceil(radius); dx <= Math.ceil(radius); dx++) {
        const d2 = dx * dx + dy * dy * 1.15 + dz * dz;
        if (d2 <= r2 && (!hollow || d2 >= ir2)) {
          setV(v, cx + dx, y0 + dy, cz + dz, color);
        }
      }
    }
  }
}

function cylinder(
  v: VoxelVolume,
  cx: number,
  y0: number,
  y1: number,
  cz: number,
  radius: number,
  color: number,
): void {
  const r2 = radius * radius;
  for (let y = y0; y <= y1; y++) {
    for (let dz = -Math.ceil(radius); dz <= Math.ceil(radius); dz++) {
      for (let dx = -Math.ceil(radius); dx <= Math.ceil(radius); dx++) {
        if (dx * dx + dz * dz <= r2) {
          setV(v, cx + dx, y, cz + dz, color);
        }
      }
    }
  }
}

/**
 * Procedural voxel generator per building type + upgrade level (L1/L2/L3).
 * Produces distinct readable silhouettes at 0.5m voxel resolution.
 */
export function generateBuildingVoxels(
  defId: string,
  footprint: [number, number],
  level: 1 | 2 | 3,
): VoxelVolume {
  const [cw, cd] = footprint;
  const v = createVolume(cw, 16, cd);

  switch (defId) {
    case "hope_shuttle": {
      // Landing struts
      for (const [lx, lz] of [
        [1, 1],
        [9, 1],
        [1, 9],
        [9, 9],
      ]) {
        box(v, lx!, 0, lz!, lx! + 1, 2, lz! + 1, PAL.STEEL_CHARCOAL);
      }
      // Main lander hull + gold thermal foil underbelly
      box(v, 2, 2, 2, 9, 2, 9, PAL.GOLD_FOIL);
      box(v, 2, 3, 2, 9, 7, 9, PAL.HULL_WHITE);
      box(v, 2, 5, 2, 9, 5, 9, PAL.ORANGE_TRIM);
      // Tapered upper deck + cockpit glow
      box(v, 3, 8, 3, 8, 10, 8, PAL.HULL_LIGHT);
      box(v, 4, 9, 2, 7, 9, 2, PAL.WINDOW_WARM);
      box(v, 4, 11, 4, 7, 12, 7, PAL.ORANGE_TRIM);
      // Comms mast
      box(v, 5, 13, 5, 5, 15, 5, PAL.HULL_GRAY);
      setV(v, 5, 15, 5, PAL.GLOW_CYAN);
      return v;
    }

    case "solar_panel": {
      // Support pedestal
      box(v, 2, 0, 2, 3, 1, 3, PAL.STEEL_DARK);
      // Tilted solar array (sloped across z)
      for (let z = 0; z < 6; z++) {
        const y = 2 + Math.floor(z / 2);
        box(v, 0, y, z, 5, y, z, PAL.SOLAR_FRAME);
        box(v, 1, y, z, 4, y, z, PAL.SOLAR_CELL);
      }
      if (level >= 2) {
        setV(v, 0, 5, 5, PAL.GLOW_CYAN);
        setV(v, 5, 5, 5, PAL.GLOW_CYAN);
      }
      if (level >= 3) {
        box(v, 2, 2, 2, 3, 5, 3, PAL.GOLD_FOIL);
      }
      return v;
    }

    case "battery_bank": {
      box(v, 0, 0, 0, 5, 0, 5, PAL.CONCRETE_PAD);
      box(v, 1, 1, 1, 2, 4 + level, 4, PAL.STEEL_DARK);
      box(v, 3, 1, 1, 4, 4 + level, 4, PAL.STEEL_CHARCOAL);
      // Glowing cyan charge indicator strips
      for (let y = 2; y <= 3 + level; y += 2) {
        setV(v, 1, y, 0, PAL.GLOW_CYAN);
        setV(v, 4, y, 0, PAL.GLOW_CYAN);
      }
      box(v, 1, 5 + level, 2, 4, 5 + level, 3, PAL.COPPER_COIL);
      return v;
    }

    case "cable_junction": {
      box(v, 1, 0, 1, 4, 1, 4, PAL.CONCRETE_PAD);
      box(v, 2, 2, 2, 3, 7 + level * 2, 3, PAL.STEEL_DARK);
      box(v, 1, 5 + level, 1, 4, 5 + level, 4, PAL.COPPER_COIL);
      box(v, 2, 8 + level * 2, 2, 3, 8 + level * 2, 3, PAL.GLOW_AMBER);
      return v;
    }

    case "habitat_dome":
    case "pressurized_dome":
    case "family_quarters": {
      box(v, 0, 0, 0, 11, 0, 11, PAL.CONCRETE_PAD);
      const primary = defId === "family_quarters" ? PAL.HULL_WHITE : PAL.HULL_LIGHT;
      dome(v, 5.5, 1, 5.5, 4.8, primary);
      // Orange airlock tunnel on front
      box(v, 4, 1, 0, 7, 3, 2, PAL.ORANGE_TRIM);
      box(v, 5, 1, 0, 6, 2, 0, PAL.STEEL_CHARCOAL);
      // Warm lit windows around equator
      setV(v, 2, 3, 1, PAL.WINDOW_WARM);
      setV(v, 9, 3, 1, PAL.WINDOW_WARM);
      setV(v, 1, 3, 5, PAL.WINDOW_WARM);
      setV(v, 10, 3, 5, PAL.WINDOW_WARM);
      if (level >= 2) {
        dome(v, 5.5, 5, 5.5, 2.5, PAL.HULL_WHITE);
      }
      if (level >= 3) {
        box(v, 5, 8, 5, 6, 10, 6, PAL.GLOW_CYAN);
      }
      return v;
    }

    case "regolith_extractor": {
      box(v, 0, 0, 0, 5, 0, 5, PAL.CONCRETE_PAD);
      box(v, 1, 1, 1, 4, 3, 4, PAL.RUST_PIPE);
      box(v, 2, 3, 2, 3, 4, 3, PAL.REGOLITH_PILE);
      // Overhead gantry & drill boom
      box(v, 0, 1, 2, 0, 6 + level, 3, PAL.HAZARD_YELLOW);
      box(v, 0, 6 + level, 2, 4, 6 + level, 3, PAL.STEEL_DARK);
      box(v, 3, 3, 2, 3, 5 + level, 2, PAL.HULL_GRAY);
      return v;
    }

    case "ice_extractor": {
      box(v, 0, 0, 0, 5, 0, 5, PAL.CONCRETE_PAD);
      cylinder(v, 2.5, 1, 6 + level, 2.5, 1.4, PAL.HULL_LIGHT);
      box(v, 1, 2, 1, 1, 5 + level, 1, PAL.ICE_SURFACE);
      box(v, 4, 2, 4, 4, 5 + level, 4, PAL.ICE_DEEP);
      setV(v, 2, 7 + level, 2, PAL.GLOW_CYAN);
      return v;
    }

    case "ice_melter": {
      box(v, 0, 0, 0, 5, 0, 5, PAL.CONCRETE_PAD);
      cylinder(v, 2.5, 1, 5 + level, 2.5, 2.0, PAL.STEEL_DARK);
      box(v, 1, 2, 0, 4, 3, 0, PAL.GLOW_AMBER);
      box(v, 4, 1, 4, 4, 7 + level, 4, PAL.WATER_BLUE);
      return v;
    }

    case "storage_depot": {
      box(v, 0, 0, 0, 11, 0, 11, PAL.CONCRETE_PAD);
      // Corner hazard bollards
      for (const [bx, bz] of [
        [0, 0],
        [11, 0],
        [0, 11],
        [11, 11],
      ]) {
        box(v, bx!, 1, bz!, bx!, 2, bz!, PAL.HAZARD_YELLOW);
      }
      // Cargo containers & tanks
      box(v, 2, 1, 2, 5, 3 + level, 5, PAL.ORANGE_TRIM);
      box(v, 7, 1, 2, 9, 2 + level, 4, PAL.HULL_LIGHT);
      box(v, 2, 1, 7, 4, 2 + level, 9, PAL.STEEL_DARK);
      box(v, 6, 1, 6, 9, 3, 9, PAL.COPPER_COIL);
      return v;
    }

    case "greenhouse": {
      box(v, 0, 0, 0, 11, 1, 11, PAL.STEEL_DARK);
      box(v, 2, 2, 2, 9, 3, 9, PAL.GREEN_FOLIAGE);
      dome(v, 5.5, 2, 5.5, 4.9, PAL.GLASS_TINT, true);
      if (level >= 2) {
        box(v, 5, 7, 5, 6, 7, 6, PAL.GLOW_GREEN);
      }
      return v;
    }

    case "smelter":
    case "ore_refinery": {
      box(v, 0, 0, 0, 11, 1, 11, PAL.CONCRETE_PAD);
      cylinder(v, 4.5, 2, 7 + level, 5.5, 3.2, PAL.STEEL_DARK);
      // Tall chimney stack
      box(v, 8, 2, 7, 10, 11 + level, 9, PAL.RUST_PIPE);
      box(v, 2, 2, 2, 6, 4, 2, PAL.GLOW_AMBER);
      return v;
    }

    case "comm_tower": {
      box(v, 1, 0, 1, 4, 1, 4, PAL.CONCRETE_PAD);
      box(v, 2, 2, 2, 3, 11 + level, 3, PAL.HULL_GRAY);
      // Dish head
      box(v, 0, 10 + level, 1, 5, 12 + level, 2, PAL.HULL_WHITE);
      setV(v, 2, 13 + level, 2, PAL.GLOW_RED);
      return v;
    }

    case "fission_reactor":
    case "fusion_reactor": {
      box(v, 0, 0, 0, 11, 1, 11, PAL.CONCRETE_PAD);
      dome(v, 5.5, 2, 5.5, 4.2, PAL.STEEL_CHARCOAL);
      // Radiator fins
      box(v, 0, 2, 5, 11, 7 + level, 6, PAL.HULL_GRAY);
      box(v, 5, 2, 0, 6, 7 + level, 11, PAL.HULL_GRAY);
      const core = defId === "fusion_reactor" ? PAL.GLOW_CYAN : PAL.GLOW_GREEN;
      box(v, 5, 6, 5, 6, 8 + level, 6, core);
      return v;
    }

    default: {
      // Clean industrial module silhouette for remaining T2-T5 types
      const maxX = v.w - 1;
      const maxZ = v.d - 1;
      box(v, 0, 0, 0, maxX, 0, maxZ, PAL.CONCRETE_PAD);
      box(v, 1, 1, 1, maxX - 1, 4 + level, maxZ - 1, PAL.HULL_LIGHT);
      box(v, 2, 5 + level, 2, maxX - 2, 6 + level, maxZ - 2, PAL.STEEL_DARK);
      setV(v, 1, 3, 1, PAL.ORANGE_TRIM);
      setV(v, maxX - 1, 3, 1, PAL.GLOW_CYAN);
      return v;
    }
  }
}
