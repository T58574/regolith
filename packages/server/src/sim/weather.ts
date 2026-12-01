import type { Mulberry32, WeatherDef, WeatherState, WeatherType } from "@marscolony/shared";

export interface WeatherStepInput {
  state: WeatherState;
  weatherDefs: readonly WeatherDef[];
  weatherById: ReadonlyMap<WeatherType, WeatherDef>;
  ticksPerSol: number;
  prng: Mulberry32;
  commTowerLevel: number;
  stormWarningBonus: number;
}

export function createInitialWeatherState(prng: Mulberry32): WeatherState {
  return {
    phase: "clear",
    type: null,
    remainingSols: 0,
    totalSols: 0,
    nextStormInSols: Number((4.0 + prng.next() * 3.0).toFixed(3)),
  };
}

export function stepWeather(input: WeatherStepInput): {
  state: WeatherState;
  activeDef: WeatherDef | null;
} {
  const { state, weatherDefs, weatherById, ticksPerSol, prng, commTowerLevel, stormWarningBonus } =
    input;
  const dtSols = 1 / ticksPerSol;

  if (state.phase === "clear") {
    const nextIn = state.nextStormInSols - dtSols;
    if (nextIn > 0) {
      return {
        state: { ...state, nextStormInSols: Number(nextIn.toFixed(4)) },
        activeDef: null,
      };
    }

    const chosen = weatherDefs[prng.nextInt(0, weatherDefs.length - 1)]!;
    const commMult =
      commTowerLevel > 0 ? Math.min(2.6, 1 + 0.4 * commTowerLevel) : 1;
    const warningSols = Number(
      (chosen.baseWarningSols * commMult * (1 + stormWarningBonus)).toFixed(3),
    );
    return {
      state: {
        phase: "warning",
        type: chosen.id,
        remainingSols: warningSols,
        totalSols: warningSols,
        nextStormInSols: 0,
      },
      activeDef: null,
    };
  }

  if (state.phase === "warning") {
    const rem = state.remainingSols - dtSols;
    if (rem > 0) {
      return {
        state: { ...state, remainingSols: Number(rem.toFixed(4)) },
        activeDef: null,
      };
    }
    const def = state.type ? weatherById.get(state.type) ?? weatherDefs[0]! : weatherDefs[0]!;
    const duration = Number(
      (def.minDurationSols + prng.next() * (def.maxDurationSols - def.minDurationSols)).toFixed(3),
    );
    return {
      state: {
        phase: "active",
        type: def.id,
        remainingSols: duration,
        totalSols: duration,
        nextStormInSols: 0,
      },
      activeDef: def,
    };
  }

  // active
  const rem = state.remainingSols - dtSols;
  const def = state.type ? weatherById.get(state.type) ?? null : null;
  if (rem > 0) {
    return {
      state: { ...state, remainingSols: Number(rem.toFixed(4)) },
      activeDef: def,
    };
  }

  return {
    state: {
      phase: "clear",
      type: null,
      remainingSols: 0,
      totalSols: 0,
      nextStormInSols: Number((3.5 + prng.next() * 3.5).toFixed(3)),
    },
    activeDef: null,
  };
}
