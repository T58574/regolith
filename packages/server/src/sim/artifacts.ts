import type { ArtifactDef, Biome } from "@marscolony/shared";

export interface ArtifactModifiers {
  robotSpeedBonus: number;
  rtgDurabilityBonus: number;
  solarStormResistanceBonus: number;
  scienceRateBonus: number;
  iceYieldBonus: number;
  mhRecoveryBonus: number;
  stormWarningBonus: number;
}

export function computeArtifactModifiers(
  discovered: ReadonlySet<string>,
  artifactsById: ReadonlyMap<string, ArtifactDef>,
): ArtifactModifiers {
  const mods: ArtifactModifiers = {
    robotSpeedBonus: 0,
    rtgDurabilityBonus: 0,
    solarStormResistanceBonus: 0,
    scienceRateBonus: 0,
    iceYieldBonus: 0,
    mhRecoveryBonus: 0,
    stormWarningBonus: 0,
  };

  for (const id of discovered) {
    const def = artifactsById.get(id);
    if (!def?.passiveBonus) continue;
    const { stat, delta } = def.passiveBonus;
    switch (stat) {
      case "robot_speed":
        mods.robotSpeedBonus += delta;
        break;
      case "rtg_durability":
        mods.rtgDurabilityBonus += delta;
        break;
      case "solar_storm_resistance":
        mods.solarStormResistanceBonus += delta;
        break;
      case "science_rate":
        mods.scienceRateBonus += delta;
        break;
      case "ice_yield":
        mods.iceYieldBonus += delta;
        break;
      case "habitat_mh_recovery":
        mods.mhRecoveryBonus += delta;
        break;
      case "storm_warning":
        mods.stormWarningBonus += delta;
        break;
      default:
        break;
    }
  }
  return mods;
}

export function findDiscoverableArtifact(
  allArtifacts: readonly ArtifactDef[],
  discovered: ReadonlySet<string>,
  biome: Biome,
  hasDeepMine: boolean,
): ArtifactDef | null {
  for (const art of allArtifacts) {
    if (discovered.has(art.id)) continue;
    if (art.requiresDeepMine && !hasDeepMine) continue;
    if (art.biomes.includes(biome)) {
      return art;
    }
  }
  return null;
}
