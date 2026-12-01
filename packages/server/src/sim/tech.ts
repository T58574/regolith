import type { ResourceAmountMap, ResourceId, TechNode } from "@marscolony/shared";

export interface TechModifiers {
  solarOutputMult: number;
  nuclearOutputMult: number;
  cableLossDelta: number;
  junctionOverheadDelta: number;
  batteryCapacityMult: number;
  solarStormResistance: number;
  waterConsumptionMult: number;
  oxygenConsumptionMult: number;
  radiationDamageMult: number;
  foodOutputMult: number;
  mhRecoveryMult: number;
  lifeSupportDrainMult: number;
  buildCostMult: number;
  upgradeCostMult: number;
  buildingHpMult: number;
  repairSpeedMult: number;
  l3BonusOutput: number;
  stormDamageTakenMult: number;
  robotSpeedMult: number;
  robotCargoMult: number;
  humanoidEfficiencyMult: number;
  chemistryYieldMult: number;
  bufferCapacityMult: number;
  electronicsYieldMult: number;
  fuelYieldMult: number;
  rareMetalsYieldMult: number;
  colonistEfficiencyMult: number;
  stormWarningBonus: number;
  scienceRateMult: number;
  unlockedRobots: Set<string>;
}

export function computeTechModifiers(
  unlockedTech: ReadonlySet<string>,
  techById: ReadonlyMap<string, TechNode>,
): TechModifiers {
  let solarOutputDelta = 0;
  let nuclearOutputDelta = 0;
  let cableLossDelta = 0;
  let junctionOverheadDelta = 0;
  let batteryCapacityDelta = 0;
  let solarStormResistance = 0;
  let waterConsumptionDelta = 0;
  let oxygenConsumptionDelta = 0;
  let radiationDamageDelta = 0;
  let foodOutputDelta = 0;
  let mhRecoveryDelta = 0;
  let lifeSupportDrainDelta = 0;
  let buildCostDelta = 0;
  let upgradeCostDelta = 0;
  let buildingHpDelta = 0;
  let repairSpeedDelta = 0;
  let l3BonusOutput = 0;
  let stormDamageTakenDelta = 0;
  let robotSpeedDelta = 0;
  let robotCargoDelta = 0;
  let humanoidEfficiencyDelta = 0;
  let chemistryYieldDelta = 0;
  let bufferCapacityDelta = 0;
  let electronicsYieldDelta = 0;
  let fuelYieldDelta = 0;
  let rareMetalsYieldDelta = 0;
  let colonistEfficiencyDelta = 0;
  let stormWarningBonus = 0;
  let scienceRateDelta = 0;

  const unlockedRobots = new Set<string>(["rover_mk1"]);

  for (const techId of unlockedTech) {
    const node = techById.get(techId);
    if (!node) continue;
    if (node.effect.unlockRobot) {
      unlockedRobots.add(node.effect.unlockRobot);
    }
    const stat = node.effect.stat;
    const delta = node.effect.delta ?? 0;
    if (!stat || delta === 0) continue;

    switch (stat) {
      case "solar_output":
        solarOutputDelta += delta;
        break;
      case "nuclear_output":
        nuclearOutputDelta += delta;
        break;
      case "cable_loss_per_cell":
        cableLossDelta += delta;
        break;
      case "junction_overhead":
        junctionOverheadDelta += delta;
        break;
      case "battery_capacity":
        batteryCapacityDelta += delta;
        break;
      case "solar_storm_resistance":
        solarStormResistance += delta;
        break;
      case "water_consumption":
        waterConsumptionDelta += delta;
        break;
      case "oxygen_consumption":
        oxygenConsumptionDelta += delta;
        break;
      case "radiation_damage":
        radiationDamageDelta += delta;
        break;
      case "food_output":
        foodOutputDelta += delta;
        break;
      case "mh_recovery":
        mhRecoveryDelta += delta;
        break;
      case "life_support_drain":
        lifeSupportDrainDelta += delta;
        break;
      case "build_cost":
        buildCostDelta += delta;
        break;
      case "upgrade_cost":
        upgradeCostDelta += delta;
        break;
      case "building_hp":
        buildingHpDelta += delta;
        break;
      case "repair_speed":
        repairSpeedDelta += delta;
        break;
      case "l3_bonus_output":
        l3BonusOutput += delta;
        break;
      case "storm_damage_taken":
        stormDamageTakenDelta += delta;
        break;
      case "robot_speed":
        robotSpeedDelta += delta;
        break;
      case "robot_cargo":
        robotCargoDelta += delta;
        break;
      case "humanoid_efficiency":
        humanoidEfficiencyDelta += delta;
        break;
      case "chemistry_yield":
        chemistryYieldDelta += delta;
        break;
      case "buffer_capacity":
        bufferCapacityDelta += delta;
        break;
      case "electronics_yield":
        electronicsYieldDelta += delta;
        break;
      case "fuel_yield":
        fuelYieldDelta += delta;
        break;
      case "rare_metals_yield":
        rareMetalsYieldDelta += delta;
        break;
      case "colonist_efficiency":
        colonistEfficiencyDelta += delta;
        break;
      case "storm_warning":
        stormWarningBonus += delta;
        break;
      case "science_rate":
        scienceRateDelta += delta;
        break;
      default:
        break;
    }
  }

  return {
    solarOutputMult: Math.max(0.5, 1 + solarOutputDelta),
    nuclearOutputMult: Math.max(0.5, 1 + nuclearOutputDelta),
    cableLossDelta,
    junctionOverheadDelta,
    batteryCapacityMult: Math.max(0.5, 1 + batteryCapacityDelta),
    solarStormResistance: Math.max(0, Math.min(0.8, solarStormResistance)),
    waterConsumptionMult: Math.max(0.3, 1 + waterConsumptionDelta + lifeSupportDrainDelta),
    oxygenConsumptionMult: Math.max(0.3, 1 + oxygenConsumptionDelta + lifeSupportDrainDelta),
    radiationDamageMult: Math.max(0.2, 1 + radiationDamageDelta),
    foodOutputMult: Math.max(0.5, 1 + foodOutputDelta),
    mhRecoveryMult: Math.max(0.5, 1 + mhRecoveryDelta),
    lifeSupportDrainMult: Math.max(0.3, 1 + lifeSupportDrainDelta),
    buildCostMult: Math.max(0.4, 1 + buildCostDelta),
    upgradeCostMult: Math.max(0.4, 1 + upgradeCostDelta),
    buildingHpMult: Math.max(0.5, 1 + buildingHpDelta),
    repairSpeedMult: Math.max(0.5, 1 + repairSpeedDelta),
    l3BonusOutput,
    stormDamageTakenMult: Math.max(0.2, 1 + stormDamageTakenDelta),
    robotSpeedMult: Math.max(0.5, 1 + robotSpeedDelta),
    robotCargoMult: Math.max(0.5, 1 + robotCargoDelta),
    humanoidEfficiencyMult: Math.max(0.5, 1 + humanoidEfficiencyDelta),
    chemistryYieldMult: Math.max(0.5, 1 + chemistryYieldDelta),
    bufferCapacityMult: Math.max(0.5, 1 + bufferCapacityDelta),
    electronicsYieldMult: Math.max(0.5, 1 + electronicsYieldDelta),
    fuelYieldMult: Math.max(0.5, 1 + fuelYieldDelta),
    rareMetalsYieldMult: Math.max(0.5, 1 + rareMetalsYieldDelta),
    colonistEfficiencyMult: Math.max(0.5, 1 + colonistEfficiencyDelta),
    stormWarningBonus: Math.max(0, stormWarningBonus),
    scienceRateMult: Math.max(0.5, 1 + scienceRateDelta),
    unlockedRobots,
  };
}

export function validateTechUnlock(
  techId: string,
  unlockedTech: ReadonlySet<string>,
  techById: ReadonlyMap<string, TechNode>,
  allTech: readonly TechNode[],
  science: number,
): { ok: true; node: TechNode } | { ok: false; reason: string } {
  const node = techById.get(techId);
  if (!node) return { ok: false, reason: "unknown_tech" };
  if (unlockedTech.has(techId)) return { ok: false, reason: "already_unlocked" };

  for (const prereq of node.prereqs) {
    if (!unlockedTech.has(prereq)) {
      return { ok: false, reason: "missing_prerequisite" };
    }
  }

  if (node.keystoneGroup) {
    for (const other of allTech) {
      if (other.id !== node.id && other.keystoneGroup === node.keystoneGroup && unlockedTech.has(other.id)) {
        return { ok: false, reason: "keystone_mutex_locked" };
      }
    }
  }

  if (science < node.cost) {
    return { ok: false, reason: "insufficient_science" };
  }

  return { ok: true, node };
}

export function scaleResourceCost(cost: ResourceAmountMap, multiplier: number): ResourceAmountMap {
  const out: ResourceAmountMap = {};
  for (const [k, v] of Object.entries(cost)) {
    const id = k as ResourceId;
    if ((v ?? 0) > 0) {
      out[id] = Math.max(1, Math.ceil((v ?? 0) * multiplier));
    }
  }
  return out;
}
