import {
  SIM_TICK_HZ,
  advanceAlongPlanetSurface,
  planetSurfaceDistanceCells,
  type BuildingDef,
  type ColonistRole,
  type ColonistState,
  type PlanetFace,
  type ResourceId,
} from "@marscolony/shared";

export interface ColonistEntity {
  id: number;
  name: string;
  sex: "M" | "F";
  role: ColonistRole;
  hp: number;
  mh: number;
  alive: boolean;
  helmetOn: boolean;
  face: PlanetFace;
  x: number;
  y: number;
  heading: number;
  state: ColonistState;
  assignedBuildingId: number | null;
  inShelterId: number | null;
  causeOfDeath: string | null;
}

export interface StaffableBuilding {
  id: number;
  def: BuildingDef;
  face: PlanetFace;
  x: number;
  y: number;
  online: boolean;
}

export function colonistEfficiency(hp: number, mh: number): number {
  const raw = 0.5 + hp / 200 + mh / 250;
  return Number(Math.max(0.5, Math.min(1.4, raw)).toFixed(3));
}

function preferredRoleForBuilding(def: BuildingDef): ColonistRole {
  switch (def.category) {
    case "research":
      return "scientist";
    case "space":
      return "pilot";
    case "life":
      if (def.id === "greenhouse") return "botanist";
      if (def.id === "medical_bay") return "medic";
      return "engineer";
    case "energy":
    case "industry":
    case "robotics":
    case "chemistry":
      return "engineer";
    default:
      return "worker";
  }
}

function buildingCenter(b: StaffableBuilding): [number, number] {
  return [b.x + b.def.footprint[0] / 2, b.y + b.def.footprint[1] / 2];
}

export interface ColonistStepOutput {
  staffingMultiplier: Map<number, number>;
  housingCapacity: number;
  aliveCount: number;
}

export interface ColonistStepModifiers {
  waterConsumptionMult?: number;
  oxygenConsumptionMult?: number;
  radiationDamageMult?: number;
  mhRecoveryMult?: number;
  colonistEfficiencyMult?: number;
  stormAlert?: boolean;
  radiationPerSol?: number;
}

const COLONIST_WALK_CELLS_PER_SEC = 1.4;

export function stepColonists(
  colonists: ColonistEntity[],
  buildings: StaffableBuilding[],
  resources: Record<ResourceId, number>,
  ticksPerSol: number,
  isDay: boolean,
  modifiers?: ColonistStepModifiers,
): ColonistStepOutput {
  const waterMult = modifiers?.waterConsumptionMult ?? 1;
  const o2Mult = modifiers?.oxygenConsumptionMult ?? 1;
  const radDmgMult = modifiers?.radiationDamageMult ?? 1;
  const mhRecMult = modifiers?.mhRecoveryMult ?? 1;
  const colEffMult = modifiers?.colonistEfficiencyMult ?? 1;
  const stormAlert = modifiers?.stormAlert ?? false;
  const radiationPerSol = modifiers?.radiationPerSol ?? 0;
  const sortedColonists = [...colonists].sort((a, b) => a.id - b.id);
  const sortedBuildings = [...buildings].sort((a, b) => a.id - b.id);
  const buildingById = new Map(sortedBuildings.map((b) => [b.id, b]));

  const shelters = sortedBuildings.filter(
    (b) => b.online && b.def.pressurized && (b.def.housingCapacity ?? 0) > 0,
  );
  const housingCapacity = shelters.reduce((sum, s) => sum + (s.def.housingCapacity ?? 0), 0);

  const hasMedicalBay = sortedBuildings.some((b) => b.online && b.def.id === "medical_bay");
  const hasAliveMedic = sortedColonists.some((c) => c.alive && c.role === "medic");
  const medBonus = hasMedicalBay && hasAliveMedic ? 2.5 : 1;

  const assignedByBuilding = new Map<number, ColonistEntity[]>();
  const staffable = sortedBuildings.filter((b) => b.online && b.def.crewSlots > 0);
  const usedColonists = new Set<number>();

  // Pass A: exact role match
  for (const b of staffable) {
    const wanted = preferredRoleForBuilding(b.def);
    const list: ColonistEntity[] = [];
    for (const c of sortedColonists) {
      if (!c.alive || usedColonists.has(c.id)) continue;
      if (c.role === wanted && list.length < b.def.crewSlots) {
        list.push(c);
        usedColonists.add(c.id);
        c.assignedBuildingId = b.id;
      }
    }
    assignedByBuilding.set(b.id, list);
  }

  // Pass B: fill remaining slots with any unassigned alive colonist
  for (const b of staffable) {
    const list = assignedByBuilding.get(b.id) ?? [];
    for (const c of sortedColonists) {
      if (!c.alive || usedColonists.has(c.id)) continue;
      if (list.length < b.def.crewSlots) {
        list.push(c);
        usedColonists.add(c.id);
        c.assignedBuildingId = b.id;
      }
    }
    assignedByBuilding.set(b.id, list);
  }

  for (const c of sortedColonists) {
    if (!c.alive || !usedColonists.has(c.id)) {
      c.assignedBuildingId = null;
    }
  }

  const aliveColonists = sortedColonists.filter((c) => c.alive);
  const overcrowded = aliveColonists.length > housingCapacity;
  const stepMove = COLONIST_WALK_CELLS_PER_SEC / SIM_TICK_HZ;
  const perTickNeed = 1 / ticksPerSol;

  let aliveCount = 0;

  for (const c of sortedColonists) {
    if (!c.alive) {
      c.state = "dead";
      c.assignedBuildingId = null;
      continue;
    }

    const assigned = c.assignedBuildingId ? buildingById.get(c.assignedBuildingId) ?? null : null;
    let nearestShelter: StaffableBuilding | null = null;
    let bestShelterScore = Infinity;
    for (const s of shelters) {
      const [sx, sy] = buildingCenter(s);
      const d = planetSurfaceDistanceCells(c.face, c.x + 0.5, c.y + 0.5, s.face, sx, sy);
      // Prefer radiation-shielded shelters when radiation hazard is active
      const score = radiationPerSol > 0 && s.def.radiationShielded ? d * 0.5 : d;
      if (score < bestShelterScore) {
        bestShelterScore = score;
        nearestShelter = s;
      }
    }

    const canWorkHere = assigned && (isDay || assigned.def.pressurized) && (!stormAlert || assigned.def.pressurized);
    const workingTarget = canWorkHere ? assigned : null;
    const goalBuilding = workingTarget ?? nearestShelter;

    if (goalBuilding) {
      const [gx, gy] = buildingCenter(goalBuilding);
      const dist = planetSurfaceDistanceCells(c.face, c.x + 0.5, c.y + 0.5, goalBuilding.face, gx, gy);

      if (dist <= 1.2) {
        c.face = goalBuilding.face;
        c.x = Number((gx - 0.5).toFixed(3));
        c.y = Number((gy - 0.5).toFixed(3));
        c.inShelterId = goalBuilding.def.pressurized ? goalBuilding.id : null;
        c.state = workingTarget ? "working" : "sheltered";
      } else {
        const moved = advanceAlongPlanetSurface(
          c.face,
          c.x,
          c.y,
          goalBuilding.face,
          gx - 0.5,
          gy - 0.5,
          stepMove,
        );
        c.face = moved.face;
        c.x = Number(moved.x.toFixed(3));
        c.y = Number(moved.y.toFixed(3));
        c.heading = moved.heading;
        c.inShelterId = null;
        c.state = "commuting";
      }
    } else {
      c.inShelterId = null;
      c.state = "commuting";
    }

    // Instant death condition: outside pressurized shelter with no helmet
    if (c.inShelterId === null && !c.helmetOn) {
      c.hp = 0;
      c.alive = false;
      c.state = "dead";
      c.assignedBuildingId = null;
      c.causeOfDeath = "depressurization_no_helmet";
      continue;
    }

    const o2Need = perTickNeed * o2Mult;
    let hasO2 = false;
    if ((resources.oxygen ?? 0) >= o2Need) {
      resources.oxygen = Number((resources.oxygen - o2Need).toFixed(4));
      hasO2 = true;
    } else {
      resources.oxygen = 0;
    }

    const waterNeed = perTickNeed * waterMult;
    let hasWater = false;
    if ((resources.water ?? 0) >= waterNeed) {
      resources.water = Number((resources.water - waterNeed).toFixed(4));
      hasWater = true;
    } else {
      resources.water = 0;
    }

    let hasFood = false;
    if ((resources.food ?? 0) >= perTickNeed) {
      resources.food = Number((resources.food - perTickNeed).toFixed(4));
      hasFood = true;
    } else {
      resources.food = 0;
    }

    let hpDelta = 0;
    let mhDelta = 0;
    let lethalCause: string | null = null;

    if (!hasO2) {
      hpDelta -= 18 / ticksPerSol;
      mhDelta -= 25 / ticksPerSol;
      lethalCause = "suffocation";
    }
    if (!hasWater) {
      hpDelta -= 10 / ticksPerSol;
      mhDelta -= 15 / ticksPerSol;
      lethalCause = lethalCause ?? "dehydration";
    }
    if (!hasFood) {
      hpDelta -= 7 / ticksPerSol;
      mhDelta -= 12 / ticksPerSol;
      lethalCause = lethalCause ?? "starvation";
    }

    if (radiationPerSol > 0) {
      const shelterBldg = c.inShelterId !== null ? buildingById.get(c.inShelterId) ?? null : null;
      const radFactor = shelterBldg
        ? shelterBldg.def.radiationShielded
          ? 0
          : 0.15
        : 1;
      if (radFactor > 0) {
        hpDelta -= (radiationPerSol * radFactor * radDmgMult) / ticksPerSol;
        mhDelta -= (6 * radFactor) / ticksPerSol;
        lethalCause = lethalCause ?? "radiation";
      }
    }

    if (hasO2 && hasWater && hasFood) {
      if (c.inShelterId !== null) {
        hpDelta += (4 * medBonus) / ticksPerSol;
        mhDelta += (overcrowded ? -4 : 4 * medBonus * mhRecMult) / ticksPerSol;
      } else {
        mhDelta -= 1.5 / ticksPerSol;
      }
    }

    c.hp = Number(Math.max(0, Math.min(100, c.hp + hpDelta)).toFixed(4));
    c.mh = Number(Math.max(0, Math.min(100, c.mh + mhDelta)).toFixed(4));

    if (c.hp <= 0) {
      c.hp = 0;
      c.alive = false;
      c.state = "dead";
      c.assignedBuildingId = null;
      c.causeOfDeath = lethalCause ?? "exposure";
      continue;
    }

    aliveCount++;
  }

  const staffingMultiplier = new Map<number, number>();
  for (const b of staffable) {
    const crew = assignedByBuilding.get(b.id) ?? [];
    const activeCrew = crew.filter((c) => c.alive);
    if (activeCrew.length === 0) {
      staffingMultiplier.set(b.id, 0);
      continue;
    }
    const avgEff =
      activeCrew.reduce((acc, c) => acc + colonistEfficiency(c.hp, c.mh), 0) / activeCrew.length;
    const coverage = activeCrew.length / b.def.crewSlots;
    staffingMultiplier.set(b.id, Number((avgEff * coverage * colEffMult).toFixed(3)));
  }

  return {
    staffingMultiplier,
    housingCapacity,
    aliveCount,
  };
}
