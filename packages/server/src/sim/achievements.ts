import type { AchievementCounters, AchievementDef, TechNode } from "@marscolony/shared";

export interface AchievementEvalContext {
  sol: number;
  counters: AchievementCounters;
  connectedBuildings: number;
  powerSupplyKw: number;
  activeRobots: number;
  robotDefIds: ReadonlySet<string>;
  buildingDefIds: ReadonlySet<string>;
  activeBuildings: number;
  hopeScrapped: boolean;
  shuttleRoundTrips: number;
  returnedCrewCount: number;
  artifactsFound: number;
  unlockedTech: ReadonlySet<string>;
  techById: ReadonlyMap<string, TechNode>;
}

export function createInitialCounters(): AchievementCounters {
  return {
    positiveO2Sols: 0,
    foodProduced: 0,
    ironProduced: 0,
    electronicsProduced: 0,
    fuelProduced: 0,
    stormsSurvived: 0,
    solarFlareZeroCasualties: 0,
    deaths: 0,
    childrenBorn: 0,
    childrenMatured: 0,
    multiplayerSols: 0,
  };
}

export function evaluateAchievements(
  ctx: AchievementEvalContext,
  defs: readonly AchievementDef[],
  unlocked: Set<string>,
): string[] {
  const newlyUnlocked: string[] = [];

  let keystonesUnlocked = 0;
  for (const tid of ctx.unlockedTech) {
    if (ctx.techById.get(tid)?.keystoneGroup) {
      keystonesUnlocked++;
    }
  }

  for (const def of defs) {
    if (unlocked.has(def.id)) continue;

    let met = false;
    switch (def.predicate) {
      case "survive_sol":
        met = ctx.sol >= def.target;
        break;
      case "positive_o2_sols":
        met = ctx.counters.positiveO2Sols >= def.target;
        break;
      case "food_produced":
        met = ctx.counters.foodProduced >= def.target;
        break;
      case "iron_produced":
        met = ctx.counters.ironProduced >= def.target;
        break;
      case "electronics_produced":
        met = ctx.counters.electronicsProduced >= def.target;
        break;
      case "fuel_produced":
        met = ctx.counters.fuelProduced >= def.target;
        break;
      case "connected_buildings":
        met = ctx.connectedBuildings >= def.target;
        break;
      case "power_supply_kw":
        met = ctx.powerSupplyKw >= def.target;
        break;
      case "zero_deaths_sol":
        met = ctx.sol >= def.target && ctx.counters.deaths === 0;
        break;
      case "storms_survived":
        met = ctx.counters.stormsSurvived >= def.target;
        break;
      case "solar_flare_zero_casualties":
        met = ctx.counters.solarFlareZeroCasualties >= def.target;
        break;
      case "active_robots":
        met = ctx.activeRobots >= def.target;
        break;
      case "craft_robot_type":
        met = Boolean(def.param && ctx.robotDefIds.has(def.param));
        break;
      case "build_type":
        met = Boolean(def.param && ctx.buildingDefIds.has(def.param));
        break;
      case "scrap_hope":
        met = ctx.hopeScrapped;
        break;
      case "shuttle_roundtrips":
        met = ctx.shuttleRoundTrips >= def.target;
        break;
      case "return_crew_count":
        met = ctx.returnedCrewCount >= def.target;
        break;
      case "children_born":
        met = ctx.counters.childrenBorn >= def.target;
        break;
      case "children_matured":
        met = ctx.counters.childrenMatured >= def.target;
        break;
      case "artifacts_found":
        met = ctx.artifactsFound >= def.target;
        break;
      case "tech_unlocked_count":
        met = ctx.unlockedTech.size >= def.target;
        break;
      case "keystones_unlocked":
        met = keystonesUnlocked >= def.target;
        break;
      case "active_buildings":
        met = ctx.activeBuildings >= def.target;
        break;
      case "multiplayer_sols":
        met = ctx.counters.multiplayerSols >= def.target;
        break;
      default:
        break;
    }

    if (met) {
      unlocked.add(def.id);
      newlyUnlocked.push(def.id);
    }
  }

  return newlyUnlocked;
}
