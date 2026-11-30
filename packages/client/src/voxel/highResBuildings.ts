import * as THREE from "three";
import {
  BUILDING_VOXELS_PER_CELL,
  BUILDING_VOXEL_SIZE_METERS,
  PAL,
} from "@marscolony/shared";
import { greedyMeshChunk, type GreedyMeshBuffers } from "./greedyMesher.js";

class MicroVoxelGrid {
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly data: Uint8Array;

  constructor(sx: number, sy: number, sz: number) {
    this.sx = sx;
    this.sy = sy;
    this.sz = sz;
    this.data = new Uint8Array(sx * sy * sz);
  }

  set(x: number, y: number, z: number, mat: number): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= this.sx || iy >= this.sy || iz >= this.sz) return;
    this.data[(iy * this.sz + iz) * this.sx + ix] = mat;
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: number): void {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          this.set(x, y, z, mat);
        }
      }
    }
  }

  hollowBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: number): void {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (x === x0 || x === x1 || y === y0 || y === y1 || z === z0 || z === z1) {
            this.set(x, y, z, mat);
          }
        }
      }
    }
  }

  cylinder(cx: number, y0: number, y1: number, cz: number, radius: number, mat: number): void {
    const r2 = radius * radius;
    const minX = Math.floor(cx - radius - 1);
    const maxX = Math.ceil(cx + radius + 1);
    const minZ = Math.floor(cz - radius - 1);
    const maxZ = Math.ceil(cz + radius + 1);
    for (let y = y0; y <= y1; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const dx = x + 0.5 - cx;
          const dz = z + 0.5 - cz;
          if (dx * dx + dz * dz <= r2) this.set(x, y, z, mat);
        }
      }
    }
  }

  dome(cx: number, yBase: number, cz: number, radius: number, mat: number, ribMat?: number): void {
    const r2 = radius * radius;
    const minX = Math.floor(cx - radius - 1);
    const maxX = Math.ceil(cx + radius + 1);
    const minZ = Math.floor(cz - radius - 1);
    const maxZ = Math.ceil(cz + radius + 1);
    const maxY = Math.ceil(yBase + radius + 1);
    for (let y = yBase; y <= maxY; y++) {
      const dy = y - yBase;
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const dx = x + 0.5 - cx;
          const dz = z + 0.5 - cz;
          const d2 = dx * dx + dy * dy * 1.15 + dz * dz;
          if (d2 <= r2) {
            const isRib =
              ribMat !== undefined &&
              (Math.abs(dx) < 0.8 || Math.abs(dz) < 0.8 || Math.abs(Math.abs(dx) - Math.abs(dz)) < 0.75);
            this.set(x, y, z, isRib ? ribMat : mat);
          }
        }
      }
    }
  }
}

/**
 * Generates high-detail 0.25m micro-voxel aerospace structures (12x12 voxels per cell).
 * Base foundation sits at y=0 (with subterranean skirt y=-2..0 added at placement if needed)
 * so every building sits cleanly on curved Martian terrain.
 */
function populateHighResBuilding(
  g: MicroVoxelGrid,
  defId: string,
  fw: number,
  fh: number,
  level: 1 | 2 | 3,
): void {
  const w = fw * BUILDING_VOXELS_PER_CELL;
  const d = fh * BUILDING_VOXELS_PER_CELL;
  const cx = w / 2;
  const cz = d / 2;

  // Heavy foundation plinth (y = 0..1) + subterranean anchor skirt (y = 0)
  const addPad = (hazardCorners = true) => {
    g.box(0, 0, 0, w - 1, 1, d - 1, PAL.STEEL_CHARCOAL);
    g.box(1, 2, 1, w - 2, 2, d - 2, PAL.CONCRETE_PAD);
    if (hazardCorners) {
      g.box(0, 1, 0, 1, 2, 1, PAL.HAZARD_YELLOW);
      g.box(w - 2, 1, 0, w - 1, 2, 1, PAL.HAZARD_YELLOW);
      g.box(0, 1, d - 2, 1, 2, d - 1, PAL.HAZARD_YELLOW);
      g.box(w - 2, 1, d - 2, w - 1, 2, d - 1, PAL.HAZARD_YELLOW);
    }
  };

  switch (defId) {
    case "hope_shuttle": {
      // Landing pad ring
      addPad(true);
      // 4 Splayed landing legs & hydraulic pistons
      const legCoords = [
        [2, 2, 5, 5],
        [w - 3, 2, w - 6, 5],
        [2, d - 3, 5, d - 6],
        [w - 3, d - 3, w - 6, d - 6],
      ] as const;
      for (const [lx, lz, ix, iz] of legCoords) {
        g.box(lx - 1, 2, lz - 1, lx + 1, 3, lz + 1, PAL.STEEL_DARK);
        for (let step = 0; step <= 5; step++) {
          const sx = Math.round(lx + ((ix - lx) * step) / 5);
          const sz = Math.round(lz + ((iz - lz) * step) / 5);
          g.box(sx, 3 + step, sz, sx + 1, 4 + step, sz + 1, PAL.HULL_GRAY);
        }
      }
      // Heat-shield belly + engine bells
      g.cylinder(cx, 3, 5, cz, 6.2, PAL.STEEL_CHARCOAL);
      g.cylinder(cx - 2.5, 2, 4, cz - 2.5, 1.4, PAL.STEEL_DARK);
      g.cylinder(cx + 2.5, 2, 4, cz + 2.5, 1.4, PAL.STEEL_DARK);
      g.cylinder(cx - 2.5, 2, 4, cz + 2.5, 1.4, PAL.STEEL_DARK);
      g.cylinder(cx + 2.5, 2, 4, cz - 2.5, 1.4, PAL.STEEL_DARK);

      // Main cylindrical pressurized lander fuselage
      g.cylinder(cx, 6, 17, cz, 6.8, PAL.HULL_WHITE);
      g.cylinder(cx, 9, 10, cz, 7.0, PAL.ORANGE_TRIM);
      g.cylinder(cx, 6, 7, cz, 7.0, PAL.GOLD_FOIL);
      // Upper tapered command module
      g.cylinder(cx, 18, 22, cz, 5.2, PAL.HULL_LIGHT);
      g.cylinder(cx, 23, 25, cz, 3.6, PAL.ORANGE_TRIM);
      g.cylinder(cx, 26, 27, cz, 2.2, PAL.HULL_WHITE);

      // Illuminated cabin viewport windows (4 cardinal sides)
      g.box(cx - 2, 13, 18, cx + 1, 15, 19, PAL.WINDOW_WARM);
      g.box(cx - 2, 13, 4, cx + 1, 15, 5, PAL.WINDOW_WARM);
      g.box(18, 13, cz - 2, 19, 15, cz + 1, PAL.WINDOW_WARM);
      g.box(4, 13, cz - 2, 5, 15, cz + 1, PAL.WINDOW_WARM);
      // Upper cockpit slit windows
      g.box(cx - 2, 19, 16, cx + 1, 20, 17, PAL.GLOW_CYAN);
      g.box(cx - 2, 19, 6, cx + 1, 20, 7, PAL.GLOW_CYAN);

      // Pressurized boarding airlock + ramp on +Z side
      g.box(cx - 2, 3, 18, cx + 1, 9, 21, PAL.HULL_GRAY);
      g.box(cx - 1, 4, 21, cx, 7, 21, PAL.STEEL_DARK);
      g.box(cx - 1, 2, 21, cx, 3, 23, PAL.CONCRETE_PAD);

      // Rooftop comms dish + glowing cyan beacon
      g.box(cx - 1, 28, cz - 1, cx, 31, cz, PAL.HULL_GRAY);
      g.box(cx - 3, 30, cz - 1, cx - 1, 32, cz + 1, PAL.HULL_WHITE);
      g.set(cx, 32, cz, PAL.GLOW_CYAN);
      g.set(cx, 33, cz, PAL.GLOW_CYAN);
      break;
    }

    case "solar_panel": {
      // Anchor concrete foot & pedestal
      g.box(3, 0, 3, 8, 1, 8, PAL.CONCRETE_PAD);
      g.box(5, 2, 5, 6, 5, 6, PAL.STEEL_DARK);
      // Inverter box with glowing green status LED
      g.box(4, 2, 7, 7, 4, 8, PAL.HULL_GRAY);
      g.set(5, 3, 9, PAL.GLOW_GREEN);
      // Tilted dual-wing photovoltaic array with crisp silver busbars
      for (let z = 1; z <= 10; z++) {
        const y = 5 + Math.floor(z / 2.2);
        for (let x = 1; x <= 10; x++) {
          const isFrame = x === 1 || x === 10 || z === 1 || z === 10 || x === 5 || x === 6 || z === 5;
          g.set(x, y, z, isFrame ? PAL.SOLAR_FRAME : PAL.SOLAR_CELL);
          if (y > 2) g.set(x, y - 1, z, PAL.STEEL_CHARCOAL);
        }
      }
      if (level >= 2) {
        g.box(1, 10, 10, 10, 11, 10, PAL.GOLD_FOIL);
        g.set(2, 11, 10, PAL.GLOW_CYAN);
        g.set(9, 11, 10, PAL.GLOW_CYAN);
      }
      if (level >= 3) {
        g.box(5, 10, 5, 6, 13, 6, PAL.HULL_LIGHT);
        g.set(5, 14, 5, PAL.GLOW_CYAN);
      }
      break;
    }

    case "battery_bank": {
      addPad(false);
      g.box(1, 2, 1, 10, 3, 10, PAL.STEEL_DARK);
      // 4 High-density cylindrical power cells with copper busbars & cyan charge LEDs
      for (const [bx, bz] of [
        [3.5, 3.5],
        [8.5, 3.5],
        [3.5, 8.5],
        [8.5, 8.5],
      ] as const) {
        g.cylinder(bx, 3, 10 + level * 2, bz, 1.9, PAL.HULL_GRAY);
        g.cylinder(bx, 10 + level * 2, 11 + level * 2, bz, 1.4, PAL.COPPER_COIL);
      }
      // Top copper busbar cross
      g.box(3, 11 + level * 2, 3, 8, 11 + level * 2, 4, PAL.GOLD_FOIL);
      g.box(3, 11 + level * 2, 8, 8, 11 + level * 2, 9, PAL.GOLD_FOIL);
      // Glowing cyan charge indicator column on front
      g.box(5, 4, 10, 6, 9 + level, 10, PAL.GLOW_CYAN);
      g.box(5, 4, 1, 6, 9 + level, 1, PAL.GLOW_CYAN);
      break;
    }

    case "cable_junction": {
      g.box(2, 0, 2, 9, 1, 9, PAL.CONCRETE_PAD);
      g.box(4, 2, 4, 7, 5, 7, PAL.STEEL_DARK);
      // Copper transformer coils
      g.box(3, 4, 3, 8, 6, 8, PAL.COPPER_COIL);
      // Tall steel pylon mast
      g.box(5, 6, 5, 6, 15 + level * 2, 6, PAL.HULL_GRAY);
      // Cross arms with ceramic insulators & glowing cyan terminal ring
      g.box(2, 13 + level * 2, 5, 9, 13 + level * 2, 6, PAL.STEEL_DARK);
      g.box(5, 13 + level * 2, 2, 6, 13 + level * 2, 9, PAL.STEEL_DARK);
      g.set(2, 14 + level * 2, 5, PAL.GLOW_CYAN);
      g.set(9, 14 + level * 2, 5, PAL.GLOW_CYAN);
      g.set(5, 14 + level * 2, 2, PAL.GLOW_CYAN);
      g.set(5, 14 + level * 2, 9, PAL.GLOW_CYAN);
      g.box(5, 16 + level * 2, 5, 6, 17 + level * 2, 6, PAL.GLOW_CYAN);
      break;
    }

    case "habitat_dome":
    case "family_quarters": {
      addPad(true);
      const isFamily = defId === "family_quarters";
      // Main ribbed geodesic dome
      g.dome(cx, 3, cz, 9.6, isFamily ? PAL.HULL_WHITE : PAL.HULL_LIGHT, PAL.HULL_GRAY);
      // Glowing warm panoramic viewport ring around equator of dome
      for (let ang = 0; ang < 12; ang++) {
        const a = (ang / 12) * Math.PI * 2;
        const wx = Math.round(cx + Math.cos(a) * 8.6);
        const wz = Math.round(cz + Math.sin(a) * 8.6);
        g.box(wx - 1, 5, wz - 1, wx, 6, wz, PAL.WINDOW_WARM);
      }
      // Pressurized airlock vestibule on +Z side
      g.box(cx - 2, 3, 19, cx + 1, 8, 22, PAL.HULL_WHITE);
      g.box(cx - 1, 4, 22, cx, 7, 22, PAL.STEEL_DARK);
      g.set(cx, 9, 21, PAL.GLOW_AMBER);
      // External twin O2/N2 life-support tanks
      g.cylinder(4.5, 3, 9, 5, 1.8, PAL.GLOW_CYAN);
      g.cylinder(4.5, 3, 9, 9, 1.8, PAL.ORANGE_TRIM);
      // Roof solar/comms spire
      g.box(cx - 1, 12, cz - 1, cx, 15 + level * 2, cz, PAL.HULL_GRAY);
      g.set(cx, 16 + level * 2, cz, isFamily ? PAL.GLOW_GREEN : PAL.GLOW_CYAN);
      break;
    }

    case "greenhouse": {
      addPad(true);
      // White structural base wall
      g.hollowBox(2, 3, 2, w - 3, 5, d - 3, PAL.HULL_WHITE);
      // Lush hydroponic rows inside
      for (const rz of [5, 10, 15, 19]) {
        g.box(4, 3, rz, w - 5, 4, rz + 1, PAL.CONCRETE_PAD);
        g.box(4, 5, rz, w - 5, 6, rz + 1, PAL.GREEN_FOLIAGE);
      }
      // Arched glazed greenhouse ribs + warm grow lights
      for (let z = 2; z <= d - 3; z++) {
        const isRib = z === 2 || z === d - 3 || z % 5 === 2;
        for (let x = 2; x <= w - 3; x++) {
          const normX = (x - cx) / (cx - 2);
          const archY = Math.round(6 + Math.sqrt(Math.max(0, 1 - normX * normX)) * (7 + level));
          if (isRib || x === 2 || x === w - 3) {
            g.set(x, archY, z, PAL.HULL_WHITE);
          } else if (z % 2 === 0 && x % 2 === 0) {
            g.set(x, archY, z, PAL.GLASS_TINT);
          }
        }
        if (z % 4 === 0) {
          g.box(cx - 4, 11, z, cx + 3, 11, z, PAL.WINDOW_WARM);
        }
      }
      // Side water tank
      g.cylinder(3, 3, 10, d - 4, 2.0, PAL.WATER_BLUE);
      break;
    }

    case "regolith_extractor":
    case "rare_extractor":
    case "deep_mine": {
      addPad(true);
      const isRare = defId === "rare_extractor" || defId === "deep_mine";
      // Steel A-frame drill derrick
      for (let y = 3; y <= 16 + level * 2; y++) {
        const inset = Math.floor(y / 6);
        g.set(2 + inset, y, 2 + inset, PAL.STEEL_DARK);
        g.set(w - 3 - inset, y, 2 + inset, PAL.STEEL_DARK);
        g.set(2 + inset, y, d - 3 - inset, PAL.STEEL_DARK);
        g.set(w - 3 - inset, y, d - 3 - inset, PAL.STEEL_DARK);
        if (y % 4 === 0) {
          g.box(2 + inset, y, 2 + inset, w - 3 - inset, y, 2 + inset, PAL.HULL_GRAY);
          g.box(2 + inset, y, d - 3 - inset, w - 3 - inset, y, d - 3 - inset, PAL.HULL_GRAY);
        }
      }
      // Central rotary drill auger shaft
      g.cylinder(cx, 2, 16 + level * 2, cz, 1.3, isRare ? PAL.GOLD_FOIL : PAL.STEEL_CHARCOAL);
      // Side hopper filled with mined ore/regolith
      g.box(w - 5, 3, 3, w - 2, 7, 8, PAL.ORANGE_TRIM);
      g.box(w - 4, 7, 4, w - 3, 8, 7, isRare ? PAL.RARE_GLINT : PAL.REGOLITH_PILE);
      // Hazard beacon on crown
      g.set(cx, 17 + level * 2, cz, isRare ? PAL.GLOW_CYAN : PAL.GLOW_AMBER);
      break;
    }

    case "ice_extractor": {
      addPad(true);
      // Cryo drill mast + insulated blue/white tanks
      g.cylinder(4, 3, 15 + level * 2, 4, 2.1, PAL.ICE_SURFACE);
      g.cylinder(4, 15 + level * 2, 16 + level * 2, 4, 1.4, PAL.HULL_WHITE);
      g.cylinder(8.5, 3, 12 + level, 8, 2.0, PAL.ICE_DEEP);
      // Drill head & frosted pipe manifold
      g.box(5, 2, 5, 6, 13, 6, PAL.STEEL_DARK);
      g.box(4, 9, 4, 8, 10, 8, PAL.HULL_WHITE);
      g.set(4, 17 + level * 2, 4, PAL.GLOW_CYAN);
      break;
    }

    case "ice_melter":
    case "water_recycler": {
      addPad(false);
      // Thermal boiler drum
      g.cylinder(4.5, 3, 11 + level * 2, 6, 2.8, PAL.HULL_GRAY);
      // Glowing amber heating coils around lower drum
      g.cylinder(4.5, 4, 5, 6, 3.0, PAL.GLOW_AMBER);
      // Blue purified water tank on side
      g.cylinder(9, 3, 10 + level, 6, 1.8, PAL.WATER_BLUE);
      g.box(5, 8, 6, 9, 9, 6, PAL.RUST_PIPE);
      // Exhaust stack
      g.box(3, 11 + level * 2, 5, 4, 15 + level * 2, 6, PAL.STEEL_DARK);
      g.set(3, 16 + level * 2, 5, PAL.GLOW_CYAN);
      break;
    }

    case "oxygen_electrolyzer": {
      addPad(false);
      g.cylinder(3.5, 3, 12 + level * 2, 4.5, 2.1, PAL.HULL_WHITE);
      g.cylinder(8.5, 3, 12 + level * 2, 4.5, 2.1, PAL.HULL_WHITE);
      g.cylinder(3.5, 7, 8, 4.5, 2.3, PAL.GLOW_CYAN);
      g.cylinder(8.5, 7, 8, 4.5, 2.3, PAL.GLOW_CYAN);
      g.box(2, 3, 8, 9, 9, 10, PAL.STEEL_DARK);
      g.box(4, 5, 10, 7, 7, 10, PAL.COPPER_COIL);
      g.set(5, 10, 9, PAL.GLOW_GREEN);
      break;
    }

    case "storage_depot":
    case "warehouse": {
      addPad(true);
      // Stacked ISO cargo containers in aerospace colors
      g.box(3, 3, 3, 10, 7, 9, PAL.ORANGE_TRIM);
      g.box(12, 3, 3, 20, 7, 9, PAL.HULL_GRAY);
      g.box(3, 3, 12, 10, 7, 20, PAL.SOLAR_FRAME);
      g.box(12, 3, 12, 20, 7, 20, PAL.GOLD_FOIL);
      g.box(4, 8, 4, 11, 11, 10, PAL.HULL_WHITE);
      if (level >= 2) {
        g.box(13, 8, 12, 19, 11, 19, PAL.ORANGE_TRIM);
      }
      // Yellow overhead gantry crane spanning the yard
      g.box(2, 3, 2, 3, 14 + level * 2, 3, PAL.HAZARD_YELLOW);
      g.box(w - 4, 3, 2, w - 3, 14 + level * 2, 3, PAL.HAZARD_YELLOW);
      g.box(2, 3, d - 4, 3, 14 + level * 2, d - 3, PAL.HAZARD_YELLOW);
      g.box(w - 4, 3, d - 4, w - 3, 14 + level * 2, d - 3, PAL.HAZARD_YELLOW);
      g.box(2, 13 + level * 2, 2, w - 3, 14 + level * 2, 3, PAL.HAZARD_YELLOW);
      g.box(2, 13 + level * 2, d - 4, w - 3, 14 + level * 2, d - 3, PAL.HAZARD_YELLOW);
      g.box(10, 12 + level * 2, 2, 13, 14 + level * 2, d - 3, PAL.STEEL_DARK);
      g.set(11, 15 + level * 2, 2, PAL.GLOW_AMBER);
      g.set(11, 15 + level * 2, d - 3, PAL.GLOW_AMBER);
      break;
    }

    case "smelter":
    case "refinery":
    case "electronics_fab":
    case "fuel_plant": {
      addPad(true);
      // Heavy industrial processing hall
      g.box(3, 3, 4, w - 4, 11 + level, d - 5, PAL.STEEL_DARK);
      g.box(4, 11 + level, 5, w - 5, 13 + level, d - 6, PAL.HULL_GRAY);
      // Molten furnace glow or glowing plasma window
      const glow = defId === "smelter" ? PAL.GLOW_AMBER : defId === "electronics_fab" ? PAL.GLOW_CYAN : PAL.GLOW_GREEN;
      g.box(6, 5, d - 5, w - 7, 7, d - 4, glow);
      g.box(6, 5, 3, w - 7, 7, 4, glow);
      // Twin smokestacks / distillation towers
      g.cylinder(6, 11, 20 + level * 2, 7, 1.8, PAL.HULL_GRAY);
      g.cylinder(w - 6, 11, 18 + level * 2, 7, 1.8, PAL.HULL_GRAY);
      g.cylinder(6, 18 + level * 2, 19 + level * 2, 7, 2.0, PAL.ORANGE_TRIM);
      // Piping along front
      g.box(4, 4, d - 3, w - 5, 5, d - 3, PAL.RUST_PIPE);
      g.set(6, 21 + level * 2, 7, PAL.GLOW_RED);
      break;
    }

    case "research_lab":
    case "comm_tower": {
      addPad(true);
      // Clean white aerospace lab hull
      g.box(3, 3, 3, w - 4, 11 + level, d - 4, PAL.HULL_WHITE);
      g.box(3, 8, 3, w - 4, 9, d - 4, PAL.ORANGE_TRIM);
      // Panoramic cyan/warm lab windows
      g.box(5, 5, d - 4, w - 6, 7, d - 3, PAL.WINDOW_WARM);
      g.box(5, 5, 3, w - 6, 7, 4, PAL.WINDOW_WARM);
      g.box(3, 5, 5, 4, 7, d - 6, PAL.GLOW_CYAN);
      // Rooftop deep-space parabolic antenna dish
      g.cylinder(cx, 12 + level, 15 + level, cz, 1.4, PAL.STEEL_DARK);
      g.cylinder(cx, 15 + level, 17 + level, cz, 4.4, PAL.HULL_LIGHT);
      g.cylinder(cx, 16 + level, 18 + level, cz, 3.2, PAL.HULL_WHITE);
      g.box(cx - 1, 18 + level, cz - 1, cx, 21 + level * 2, cz, PAL.STEEL_DARK);
      g.set(cx, 22 + level * 2, cz, PAL.GLOW_CYAN);
      break;
    }

    case "rover_bay":
    case "robot_factory": {
      addPad(true);
      // Hangar shell with recessed open vehicle bay
      g.box(2, 3, 2, w - 3, 12 + level, d - 3, PAL.HULL_GRAY);
      // Hollow out garage doorway on +Z side
      g.box(5, 3, d - 8, w - 6, 9, d - 2, PAL.AIR);
      g.box(4, 9, d - 3, w - 5, 10, d - 2, PAL.HAZARD_YELLOW);
      // Warm bay worklights inside garage
      g.box(7, 8, d - 6, w - 8, 8, d - 6, PAL.WINDOW_WARM);
      // Roof assembly gantry & antenna
      g.box(4, 12 + level, 4, w - 5, 14 + level, d - 5, PAL.STEEL_DARK);
      g.box(cx - 1, 14 + level, cz - 1, cx, 19 + level * 2, cz, PAL.HULL_WHITE);
      g.set(cx, 20 + level * 2, cz, PAL.GLOW_CYAN);
      break;
    }

    case "medical_bay": {
      addPad(true);
      g.dome(cx, 3, cz, 8.8, PAL.HULL_WHITE, PAL.HULL_LIGHT);
      // Glowing medical cross on roof
      g.box(cx - 3, 11, cz - 1, cx + 2, 12, cz, PAL.GLOW_RED);
      g.box(cx - 1, 11, cz - 3, cx, 12, cz + 2, PAL.GLOW_RED);
      g.box(cx - 3, 5, d - 5, cx + 2, 7, d - 4, PAL.WINDOW_WARM);
      break;
    }

    case "nuclear_reactor":
    case "fusion_reactor": {
      addPad(true);
      const isFusion = defId === "fusion_reactor";
      // Containment base
      g.cylinder(cx, 3, 10, cz, 8.5, PAL.STEEL_DARK);
      // Magnetic torus / reactor core glow
      g.cylinder(cx, 10, 14, cz, 6.8, isFusion ? PAL.GLOW_CYAN : PAL.GLOW_AMBER);
      // Armored vertical rib cage around glowing core
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rx = Math.round(cx + Math.cos(a) * 7.5);
        const rz = Math.round(cz + Math.sin(a) * 7.5);
        g.box(rx - 1, 4, rz - 1, rx + 1, 17 + level * 2, rz + 1, PAL.HULL_GRAY);
      }
      g.cylinder(cx, 15 + level, 19 + level * 2, cz, 5.2, PAL.HULL_WHITE);
      g.cylinder(cx, 19 + level * 2, 21 + level * 2, cz, 2.2, isFusion ? PAL.GLOW_CYAN : PAL.GLOW_GREEN);
      break;
    }

    default: {
      // High-detail generic aerospace facility for remaining T2-T5 buildings
      addPad(true);
      g.box(2, 3, 2, w - 3, 9 + level * 2, d - 3, PAL.HULL_LIGHT);
      g.box(2, 6, 2, w - 3, 7, d - 3, PAL.ORANGE_TRIM);
      g.box(4, 4, d - 3, w - 5, 5, d - 2, PAL.WINDOW_WARM);
      g.box(4, 4, 2, w - 5, 5, 3, PAL.WINDOW_WARM);
      g.cylinder(cx, 10 + level * 2, 14 + level * 2, cz, Math.min(w, d) * 0.28, PAL.HULL_GRAY);
      g.box(cx - 1, 14 + level * 2, cz - 1, cx, 17 + level * 2, cz, PAL.STEEL_DARK);
      g.set(cx, 18 + level * 2, cz, PAL.GLOW_CYAN);
      break;
    }
  }
}

export interface CompiledBuildingGeos {
  solid: THREE.BufferGeometry;
  emissive: THREE.BufferGeometry | null;
}

const BUILDING_GEO_CACHE = new Map<string, CompiledBuildingGeos>();

function buffersToGeometry(buf: GreedyMeshBuffers): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(buf.positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(buf.normals, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(buf.colors, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(buf.uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(buf.indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Compiles & caches shared high-res 0.25m micro-voxel geometries (solid + emissive)
 * centered at local (0, 0, 0) with base at y=0 so every instance sits radially upright on the planet.
 */
export function getHighResBuildingGeos(
  defId: string,
  footprint: readonly [number, number],
  level: 1 | 2 | 3,
): CompiledBuildingGeos {
  const key = `${defId}:${footprint[0]}x${footprint[1]}:L${level}`;
  const cached = BUILDING_GEO_CACHE.get(key);
  if (cached) return cached;

  const [fw, fh] = footprint;
  const sx = fw * BUILDING_VOXELS_PER_CELL;
  const sz = fh * BUILDING_VOXELS_PER_CELL;
  const sy = 36;
  const grid = new MicroVoxelGrid(sx, sy, sz);
  populateHighResBuilding(grid, defId, fw, fh, level);

  const halfX = -(sx * BUILDING_VOXEL_SIZE_METERS) / 2;
  const halfZ = -(sz * BUILDING_VOXEL_SIZE_METERS) / 2;

  const solidBuf = greedyMeshChunk(
    grid.data,
    sx,
    sy,
    sz,
    halfX,
    halfZ,
    BUILDING_VOXEL_SIZE_METERS,
    "solid",
    -0.25, // Sink 0.25m foundation skirt into curved crust so zero gap on slopes
  );
  const emBuf = greedyMeshChunk(
    grid.data,
    sx,
    sy,
    sz,
    halfX,
    halfZ,
    BUILDING_VOXEL_SIZE_METERS,
    "emissive",
    -0.25,
  );

  const compiled: CompiledBuildingGeos = {
    solid: buffersToGeometry(solidBuf),
    emissive: emBuf.indices.length > 0 ? buffersToGeometry(emBuf) : null,
  };
  BUILDING_GEO_CACHE.set(key, compiled);
  return compiled;
}

/**
 * Generates a subtle 64x64 seamless procedural micro-grain & bevel canvas texture
 * so voxel faces have crisp aerospace/mineral tactility instead of flat plastic quads.
 */
export function createVoxelMicroTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);

  let seed = 1337;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      const innerEdge = x === 1 || y === 1 || x === size - 2 || y === size - 2;
      const grain = (nextRand() - 0.5) * 18;
      let v = 242 + grain;
      if (edge) v -= 24;
      else if (innerEdge) v += 8;
      const c = Math.max(185, Math.min(255, Math.round(v)));
      const idx = (y * size + x) * 4;
      img.data[idx] = c;
      img.data[idx + 1] = c;
      img.data[idx + 2] = c;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
