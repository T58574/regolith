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

function foundationPad(v: VoxelVolume, hazardCorners = false): void {
  const mx = v.w - 1;
  const mz = v.d - 1;
  box(v, 0, 0, 0, mx, 0, mz, PAL.CONCRETE_PAD);
  // Recessed dark perimeter curb
  for (let x = 0; x <= mx; x++) {
    setV(v, x, 0, 0, PAL.STEEL_CHARCOAL);
    setV(v, x, 0, mz, PAL.STEEL_CHARCOAL);
  }
  for (let z = 0; z <= mz; z++) {
    setV(v, 0, 0, z, PAL.STEEL_CHARCOAL);
    setV(v, mx, 0, z, PAL.STEEL_CHARCOAL);
  }
  if (hazardCorners) {
    for (const [cx, cz] of [
      [0, 0],
      [mx, 0],
      [0, mz],
      [mx, mz],
    ]) {
      setV(v, cx!, 0, cz!, PAL.HAZARD_YELLOW);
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
  ribColor?: number,
): void {
  const r2 = radius * radius;
  const ir2 = (radius - 1.15) * (radius - 1.15);
  for (let dy = 0; dy <= Math.ceil(radius); dy++) {
    for (let dz = -Math.ceil(radius); dz <= Math.ceil(radius); dz++) {
      for (let dx = -Math.ceil(radius); dx <= Math.ceil(radius); dx++) {
        const d2 = dx * dx + dy * dy * 1.15 + dz * dz;
        if (d2 <= r2 && (!hollow || d2 >= ir2)) {
          const isRib =
            ribColor !== undefined &&
            (Math.abs(dx) <= 0.5 || Math.abs(dz) <= 0.5 || dy === 0);
          setV(v, cx + dx, y0 + dy, cz + dz, isRib ? ribColor : color);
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
  bandColor?: number,
): void {
  const r2 = radius * radius;
  for (let y = y0; y <= y1; y++) {
    const col = bandColor !== undefined && (y === y0 || y === y1) ? bandColor : color;
    for (let dz = -Math.ceil(radius); dz <= Math.ceil(radius); dz++) {
      for (let dx = -Math.ceil(radius); dx <= Math.ceil(radius); dx++) {
        if (dx * dx + dz * dz <= r2) {
          setV(v, cx + dx, y, cz + dz, col);
        }
      }
    }
  }
}

/**
 * Procedural voxel generator per building type + upgrade level (L1/L2/L3).
 * Produces detailed aerospace & industrial silhouettes at 0.5m voxel resolution.
 */
export function generateBuildingVoxels(
  defId: string,
  footprint: [number, number],
  level: 1 | 2 | 3,
): VoxelVolume {
  const [cw, cd] = footprint;
  const v = createVolume(cw, 18, cd);
  const mx = v.w - 1;
  const mz = v.d - 1;

  switch (defId) {
    case "hope_shuttle": {
      foundationPad(v, true);
      // 4 splayed landing legs with wide footpads
      for (const [lx, lz, ix, iz] of [
        [0, 0, 2, 2],
        [10, 0, 8, 2],
        [0, 10, 2, 8],
        [10, 10, 8, 8],
      ]) {
        box(v, lx!, 0, lz!, lx! + 1, 1, lz! + 1, PAL.STEEL_CHARCOAL);
        setV(v, ix!, 2, iz!, PAL.STEEL_DARK);
        setV(v, (lx! + ix!) >> 1, 1, (lz! + iz!) >> 1, PAL.HULL_GRAY);
      }
      // Descent engine bell & gold Kapton MLI thermal skirt
      box(v, 4, 1, 4, 7, 2, 7, PAL.STEEL_CHARCOAL);
      box(v, 2, 2, 2, 9, 3, 9, PAL.GOLD_FOIL);
      // Main pressurized fuselage + RCS thruster pods
      box(v, 2, 4, 2, 9, 8, 9, PAL.HULL_WHITE);
      box(v, 2, 6, 2, 9, 6, 9, PAL.ORANGE_TRIM);
      for (const [rx, rz] of [
        [1, 5],
        [10, 5],
        [5, 1],
        [5, 10],
      ]) {
        box(v, rx!, 5, rz!, rx! + (rx === 5 ? 1 : 0), 6, rz! + (rz === 5 ? 1 : 0), PAL.STEEL_DARK);
      }
      // Recessed flight deck + warm cockpit windows
      box(v, 3, 9, 3, 8, 11, 8, PAL.HULL_LIGHT);
      box(v, 4, 10, 3, 7, 10, 3, PAL.WINDOW_WARM);
      box(v, 3, 10, 4, 3, 10, 7, PAL.WINDOW_WARM);
      // Dorsal airlock & solar wing stubs
      box(v, 4, 12, 4, 7, 13, 7, PAL.ORANGE_TRIM);
      box(v, 0, 7, 5, 1, 7, 6, PAL.SOLAR_CELL);
      box(v, 10, 7, 5, 11, 7, 6, PAL.SOLAR_CELL);
      // High-gain comms mast + telemetry beacon
      box(v, 5, 14, 5, 5, 16, 5, PAL.HULL_GRAY);
      setV(v, 6, 15, 5, PAL.HULL_WHITE);
      setV(v, 5, 17, 5, PAL.GLOW_CYAN);
      return v;
    }

    case "solar_panel": {
      box(v, 1, 0, 1, 4, 0, 4, PAL.CONCRETE_PAD);
      // Articulated tracking pedestal
      box(v, 2, 1, 2, 3, 2, 3, PAL.STEEL_CHARCOAL);
      setV(v, 2, 2, 1, PAL.COPPER_COIL);
      // Tilted photovoltaic wing with silver frame & busbars
      for (let z = 0; z < 6; z++) {
        const y = 2 + Math.floor(z / 2);
        box(v, 0, y, z, 5, y, z, PAL.SOLAR_FRAME);
        box(v, 1, y, z, 4, y, z, PAL.SOLAR_CELL);
        if (z === 2 || z === 4) {
          setV(v, 2, y, z, PAL.HULL_LIGHT);
          setV(v, 3, y, z, PAL.HULL_LIGHT);
        }
      }
      if (level >= 2) {
        setV(v, 0, 4, 5, PAL.GLOW_CYAN);
        setV(v, 5, 4, 5, PAL.GLOW_CYAN);
        box(v, 1, 1, 2, 4, 1, 3, PAL.STEEL_DARK);
      }
      if (level >= 3) {
        box(v, 2, 1, 2, 3, 3, 3, PAL.GOLD_FOIL);
        // Secondary upper concentrator wing
        box(v, 0, 6, 3, 5, 6, 5, PAL.SOLAR_CELL);
      }
      return v;
    }

    case "battery_bank": {
      foundationPad(v);
      // Dual armored Li-FePO4 racks with cooling fins
      box(v, 1, 1, 1, 2, 4 + level, 4, PAL.STEEL_DARK);
      box(v, 3, 1, 1, 4, 4 + level, 4, PAL.STEEL_CHARCOAL);
      // Top copper busbar bridge
      box(v, 1, 5 + level, 2, 4, 5 + level, 3, PAL.COPPER_COIL);
      // Front charge telemetry strips
      for (let y = 2; y <= 3 + level; y += 2) {
        setV(v, 1, y, 0, PAL.GLOW_CYAN);
        setV(v, 4, y, 0, PAL.GLOW_CYAN);
      }
      // Side radiator fins
      for (let z = 1; z <= 4; z += 2) {
        setV(v, 0, 2, z, PAL.HULL_GRAY);
        setV(v, 5, 2, z, PAL.HULL_GRAY);
      }
      return v;
    }

    case "cable_junction": {
      box(v, 1, 0, 1, 4, 0, 4, PAL.CONCRETE_PAD);
      box(v, 1, 1, 1, 4, 2, 4, PAL.STEEL_CHARCOAL);
      box(v, 2, 3, 2, 3, 7 + level * 2, 3, PAL.STEEL_DARK);
      // Ceramic insulator rings + copper transformer coils
      box(v, 1, 4 + level, 1, 4, 4 + level, 4, PAL.COPPER_COIL);
      box(v, 1, 6 + level, 1, 4, 6 + level, 4, PAL.HULL_WHITE);
      setV(v, 2, 8 + level * 2, 2, PAL.GLOW_AMBER);
      setV(v, 3, 8 + level * 2, 3, PAL.GLOW_CYAN);
      return v;
    }

    case "habitat_dome":
    case "pressurized_dome":
    case "family_quarters": {
      foundationPad(v, true);
      const primary =
        defId === "family_quarters"
          ? PAL.HULL_WHITE
          : defId === "pressurized_dome"
            ? PAL.HULL_GRAY
            : PAL.HULL_LIGHT;
      const rib = defId === "pressurized_dome" ? PAL.STEEL_DARK : PAL.HULL_GRAY;
      dome(v, 5.5, 1, 5.5, 4.9, primary, false, rib);
      // Pressurized airlock vestibule with hazard sill
      box(v, 4, 1, 0, 7, 3, 2, PAL.ORANGE_TRIM);
      box(v, 5, 1, 0, 6, 2, 0, PAL.STEEL_CHARCOAL);
      setV(v, 4, 3, 0, PAL.GLOW_AMBER);
      setV(v, 7, 3, 0, PAL.GLOW_AMBER);
      // External O2 / H2O life-support tanks
      box(v, 1, 1, 9, 2, 3, 10, PAL.HULL_WHITE);
      box(v, 9, 1, 9, 10, 3, 10, PAL.WATER_BLUE);
      // Warm lit viewport windows
      for (const [wx, wz] of [
        [2, 2],
        [9, 2],
        [1, 5],
        [1, 6],
        [10, 5],
        [10, 6],
      ]) {
        setV(v, wx!, 3, wz!, PAL.WINDOW_WARM);
      }
      if (level >= 2) {
        dome(v, 5.5, 5, 5.5, 2.7, PAL.HULL_WHITE, false, PAL.ORANGE_TRIM);
      }
      if (level >= 3) {
        box(v, 5, 8, 5, 6, 10, 6, PAL.STEEL_DARK);
        setV(v, 5, 11, 5, PAL.GLOW_CYAN);
        setV(v, 6, 11, 6, PAL.GLOW_CYAN);
      }
      return v;
    }

    case "regolith_extractor": {
      foundationPad(v, true);
      // Hopper & excavated regolith mound
      box(v, 1, 1, 1, 4, 2, 4, PAL.RUST_PIPE);
      box(v, 2, 2, 2, 3, 3, 3, PAL.REGOLITH_PILE);
      // Heavy yellow gantry & vertical auger drill
      box(v, 0, 1, 2, 0, 6 + level, 3, PAL.HAZARD_YELLOW);
      box(v, 0, 6 + level, 2, 4, 6 + level, 3, PAL.STEEL_DARK);
      box(v, 3, 3, 2, 3, 5 + level, 2, PAL.HULL_GRAY);
      setV(v, 0, 7 + level, 2, PAL.GLOW_AMBER);
      return v;
    }

    case "ice_extractor": {
      foundationPad(v);
      cylinder(v, 2.5, 1, 6 + level, 2.5, 1.5, PAL.HULL_LIGHT, PAL.STEEL_DARK);
      box(v, 1, 1, 1, 1, 4 + level, 1, PAL.ICE_SURFACE);
      box(v, 4, 1, 4, 4, 4 + level, 4, PAL.ICE_DEEP);
      setV(v, 2, 7 + level, 2, PAL.GLOW_CYAN);
      return v;
    }

    case "ice_melter": {
      foundationPad(v);
      cylinder(v, 2.5, 1, 5 + level, 2.5, 2.0, PAL.STEEL_DARK, PAL.HULL_GRAY);
      // Thermal heating elements + water condenser pipe
      box(v, 1, 2, 0, 4, 3, 0, PAL.GLOW_AMBER);
      box(v, 4, 1, 4, 5, 6 + level, 5, PAL.WATER_BLUE);
      setV(v, 2, 6 + level, 2, PAL.HULL_WHITE);
      return v;
    }

    case "storage_depot": {
      foundationPad(v, true);
      // Corner bollards
      for (const [bx, bz] of [
        [1, 1],
        [10, 1],
        [1, 10],
        [10, 10],
      ]) {
        box(v, bx!, 1, bz!, bx!, 2, bz!, PAL.HAZARD_YELLOW);
      }
      // ISO cargo containers + pressurized spheres
      box(v, 2, 1, 2, 5, 3 + level, 5, PAL.ORANGE_TRIM);
      box(v, 2, 2 + level, 2, 5, 2 + level, 5, PAL.HULL_GRAY);
      box(v, 7, 1, 2, 9, 2 + level, 4, PAL.HULL_LIGHT);
      box(v, 2, 1, 7, 4, 2 + level, 9, PAL.STEEL_DARK);
      cylinder(v, 7.5, 1, 3 + level, 7.5, 1.6, PAL.HULL_WHITE, PAL.COPPER_COIL);
      return v;
    }

    case "greenhouse": {
      foundationPad(v);
      box(v, 0, 1, 0, 11, 1, 11, PAL.STEEL_DARK);
      // Terraced hydroponic beds
      box(v, 2, 2, 2, 9, 2, 4, PAL.GREEN_FOLIAGE);
      box(v, 2, 2, 7, 9, 2, 9, PAL.GREEN_FOLIAGE);
      box(v, 2, 2, 5, 9, 2, 6, PAL.WATER_BLUE);
      // Ribbed glass canopy
      dome(v, 5.5, 2, 5.5, 4.9, PAL.GLASS_TINT, true, PAL.HULL_LIGHT);
      if (level >= 2) {
        box(v, 5, 7, 5, 6, 7, 6, PAL.GLOW_GREEN);
      }
      if (level >= 3) {
        setV(v, 2, 5, 5, PAL.GLOW_GREEN);
        setV(v, 9, 5, 5, PAL.GLOW_GREEN);
      }
      return v;
    }

    case "smelter":
    case "ore_refinery": {
      foundationPad(v, true);
      const bodyCol = defId === "ore_refinery" ? PAL.STEEL_CHARCOAL : PAL.STEEL_DARK;
      cylinder(v, 4.5, 1, 7 + level, 5.5, 3.2, bodyCol, PAL.HULL_GRAY);
      // Tall exhaust & scrubber stack
      box(v, 8, 1, 7, 10, 12 + level, 9, PAL.RUST_PIPE);
      box(v, 8, 11 + level, 7, 10, 11 + level, 9, PAL.HAZARD_YELLOW);
      // Molten slag furnace port
      box(v, 2, 2, 2, 6, 4, 2, PAL.GLOW_AMBER);
      // Overhead pipe bridge
      box(v, 5, 5 + level, 5, 9, 5 + level, 8, PAL.COPPER_COIL);
      return v;
    }

    case "electrolysis_plant":
    case "sabatier_reactor": {
      foundationPad(v, true);
      const vesselA = defId === "sabatier_reactor" ? PAL.ORANGE_TRIM : PAL.HULL_WHITE;
      const vesselB = defId === "sabatier_reactor" ? PAL.COPPER_COIL : PAL.WATER_BLUE;
      // Twin cylindrical chemical reaction vessels
      cylinder(v, 3.5, 1, 7 + level, 4.0, 2.1, vesselA, PAL.STEEL_DARK);
      cylinder(v, 8.0, 1, 6 + level, 7.5, 2.0, vesselB, PAL.STEEL_DARK);
      // Connecting manifold & compressor block
      box(v, 3, 5, 4, 8, 6, 7, PAL.HULL_GRAY);
      box(v, 2, 1, 8, 5, 3, 10, PAL.STEEL_CHARCOAL);
      setV(v, 3, 4, 8, PAL.GLOW_CYAN);
      setV(v, 8, 7 + level, 7, PAL.GLOW_AMBER);
      return v;
    }

    case "science_lab":
    case "medical_bay": {
      foundationPad(v);
      const accent = defId === "medical_bay" ? PAL.GLOW_RED : PAL.GLOW_CYAN;
      // Main modular research wing
      box(v, 1, 1, 2, 10, 5 + level, 9, PAL.HULL_WHITE);
      box(v, 1, 3, 2, 10, 3, 9, defId === "medical_bay" ? PAL.ORANGE_TRIM : PAL.HULL_GRAY);
      // Airlock entrance
      box(v, 4, 1, 0, 7, 3, 1, PAL.STEEL_DARK);
      // Lit laboratory windows
      box(v, 2, 4, 2, 4, 4, 2, PAL.WINDOW_WARM);
      box(v, 7, 4, 2, 9, 4, 2, PAL.WINDOW_WARM);
      // Roof sensor / beacon array
      box(v, 3, 6 + level, 4, 8, 6 + level, 7, PAL.STEEL_DARK);
      setV(v, 5, 7 + level, 5, accent);
      setV(v, 6, 7 + level, 6, accent);
      return v;
    }

    case "comm_tower": {
      foundationPad(v);
      box(v, 1, 1, 1, 4, 2, 4, PAL.STEEL_CHARCOAL);
      // Tapered lattice mast
      box(v, 2, 3, 2, 3, 12 + level, 3, PAL.HULL_GRAY);
      // Parabolic deep-space dish
      box(v, 0, 10 + level, 1, 5, 13 + level, 1, PAL.HULL_WHITE);
      box(v, 1, 11 + level, 2, 4, 12 + level, 2, PAL.GOLD_FOIL);
      setV(v, 2, 14 + level, 2, PAL.GLOW_RED);
      return v;
    }

    case "rover_bay":
    case "robot_factory": {
      foundationPad(v, true);
      const roofCol = defId === "robot_factory" ? PAL.ORANGE_TRIM : PAL.HULL_LIGHT;
      // Left & right structural walls + open garage bay
      box(v, 1, 1, 1, 2, 5 + level, 10, PAL.STEEL_DARK);
      box(v, 9, 1, 1, 10, 5 + level, 10, PAL.STEEL_DARK);
      box(v, 1, 1, 9, 10, 5 + level, 10, PAL.STEEL_CHARCOAL);
      // Overhead gantry roof
      box(v, 1, 5 + level, 1, 10, 6 + level, 10, roofCol);
      // Bay floor + diagnostic lights
      box(v, 3, 1, 1, 8, 1, 8, PAL.HULL_GRAY);
      setV(v, 2, 4, 1, PAL.GLOW_AMBER);
      setV(v, 9, 4, 1, PAL.GLOW_AMBER);
      if (defId === "robot_factory") {
        box(v, 4, 7 + level, 4, 7, 8 + level, 7, PAL.HULL_WHITE);
        setV(v, 5, 9 + level, 5, PAL.GLOW_CYAN);
      }
      return v;
    }

    case "atmo_collector": {
      foundationPad(v);
      box(v, 1, 1, 1, 4, 3, 4, PAL.STEEL_DARK);
      // Tall intake turbine shroud + cryo fins
      cylinder(v, 2.5, 4, 8 + level, 2.5, 1.8, PAL.HULL_LIGHT, PAL.ORANGE_TRIM);
      box(v, 2, 9 + level, 2, 3, 9 + level, 3, PAL.STEEL_CHARCOAL);
      setV(v, 1, 5, 0, PAL.GLOW_CYAN);
      setV(v, 4, 5, 0, PAL.GLOW_CYAN);
      return v;
    }

    case "electronics_fab": {
      foundationPad(v, true);
      // Cleanroom main block + roof HEPA/HVAC ducts
      box(v, 1, 1, 1, 10, 5 + level, 10, PAL.HULL_WHITE);
      box(v, 2, 6 + level, 2, 5, 7 + level, 9, PAL.HULL_GRAY);
      box(v, 7, 6 + level, 3, 9, 8 + level, 8, PAL.STEEL_DARK);
      // Silicon wafer silo & cyan status strips
      cylinder(v, 9.0, 1, 7 + level, 2.5, 1.4, PAL.SOLAR_CELL, PAL.GOLD_FOIL);
      box(v, 2, 3, 1, 6, 3, 1, PAL.GLOW_CYAN);
      return v;
    }

    case "rtg_array": {
      foundationPad(v, true);
      // Finned Pu-238 radioisotope heat-source cylinders
      box(v, 1, 1, 1, 4, 2, 4, PAL.STEEL_CHARCOAL);
      box(v, 2, 3, 2, 3, 6 + level, 3, PAL.GOLD_FOIL);
      // Radiator fin cross
      box(v, 0, 3, 2, 5, 5 + level, 3, PAL.STEEL_DARK);
      box(v, 2, 3, 0, 3, 5 + level, 5, PAL.STEEL_DARK);
      setV(v, 2, 7 + level, 2, PAL.GLOW_AMBER);
      setV(v, 3, 7 + level, 3, PAL.GLOW_RED);
      return v;
    }

    case "deep_mine": {
      foundationPad(v, true);
      // Shaft collar + headframe derrick
      box(v, 3, 1, 3, 8, 2, 8, PAL.STEEL_CHARCOAL);
      box(v, 4, 2, 4, 4, 11 + level, 4, PAL.HAZARD_YELLOW);
      box(v, 7, 2, 4, 7, 11 + level, 4, PAL.HAZARD_YELLOW);
      box(v, 4, 2, 7, 4, 11 + level, 7, PAL.HAZARD_YELLOW);
      box(v, 7, 2, 7, 7, 11 + level, 7, PAL.HAZARD_YELLOW);
      box(v, 3, 11 + level, 3, 8, 12 + level, 8, PAL.STEEL_DARK);
      // Ore crusher hopper
      box(v, 1, 1, 1, 3, 4, 4, PAL.RUST_PIPE);
      setV(v, 5, 13 + level, 5, PAL.GLOW_AMBER);
      return v;
    }

    case "shielded_bunker": {
      foundationPad(v, true);
      // Thick sloped radiation-shielded concrete shell
      box(v, 1, 1, 1, 10, 3, 10, PAL.CONCRETE_PAD);
      box(v, 2, 4, 2, 9, 5 + level, 9, PAL.STEEL_CHARCOAL);
      // Recessed blast door
      box(v, 4, 1, 1, 7, 3, 1, PAL.STEEL_DARK);
      setV(v, 3, 3, 1, PAL.GLOW_AMBER);
      setV(v, 8, 3, 1, PAL.GLOW_AMBER);
      // Periscope sensor mast
      box(v, 5, 6 + level, 5, 6, 8 + level, 6, PAL.HULL_GRAY);
      setV(v, 5, 9 + level, 5, PAL.GLOW_CYAN);
      return v;
    }

    case "fission_reactor":
    case "fusion_reactor": {
      foundationPad(v, true);
      dome(v, 5.5, 1, 5.5, 4.3, PAL.STEEL_CHARCOAL, false, PAL.STEEL_DARK);
      // 4-way thermal radiator fin wings
      box(v, 0, 2, 5, 11, 7 + level, 6, PAL.HULL_GRAY);
      box(v, 5, 2, 0, 6, 7 + level, 11, PAL.HULL_GRAY);
      const core = defId === "fusion_reactor" ? PAL.GLOW_CYAN : PAL.GLOW_GREEN;
      box(v, 5, 6, 5, 6, 9 + level, 6, core);
      if (defId === "fusion_reactor") {
        // Magnetic confinement ring
        box(v, 3, 6, 3, 8, 6, 8, PAL.GOLD_FOIL);
      }
      return v;
    }

    case "shuttle_factory": {
      foundationPad(v, true);
      // Massive high-bay assembly hangar
      box(v, 1, 1, 1, 10, 8 + level, 10, PAL.HULL_LIGHT);
      box(v, 2, 1, 1, 9, 6, 2, PAL.STEEL_CHARCOAL);
      box(v, 1, 8 + level, 1, 10, 9 + level, 10, PAL.ORANGE_TRIM);
      // Dorsal gantry crane
      box(v, 4, 10 + level, 2, 7, 11 + level, 9, PAL.HAZARD_YELLOW);
      setV(v, 2, 7, 1, PAL.GLOW_CYAN);
      setV(v, 9, 7, 1, PAL.GLOW_CYAN);
      return v;
    }

    case "launch_pad":
    case "landing_pad": {
      foundationPad(v, true);
      // Blast-resistant concrete apron & flame trench
      box(v, 1, 1, 1, 10, 1, 10, PAL.CONCRETE_PAD);
      box(v, 4, 1, 4, 7, 1, 7, PAL.STEEL_CHARCOAL);
      // Approach perimeter beacons
      for (const [bx, bz] of [
        [1, 1],
        [10, 1],
        [1, 10],
        [10, 10],
      ]) {
        setV(v, bx!, 2, bz!, defId === "launch_pad" ? PAL.GLOW_AMBER : PAL.GLOW_CYAN);
      }
      if (defId === "launch_pad") {
        // Umbilical launch tower
        box(v, 1, 2, 1, 2, 13 + level, 2, PAL.ORANGE_TRIM);
        box(v, 2, 10 + level, 1, 5, 11 + level, 2, PAL.HULL_GRAY);
        setV(v, 1, 14 + level, 1, PAL.GLOW_RED);
      }
      return v;
    }

    default: {
      foundationPad(v);
      box(v, 1, 1, 1, mx - 1, 4 + level, mz - 1, PAL.HULL_LIGHT);
      box(v, 2, 5 + level, 2, mx - 2, 6 + level, mz - 2, PAL.STEEL_DARK);
      setV(v, 1, 3, 1, PAL.ORANGE_TRIM);
      setV(v, mx - 1, 3, 1, PAL.GLOW_CYAN);
      return v;
    }
  }
}
