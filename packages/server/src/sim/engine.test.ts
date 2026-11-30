import { describe, expect, it } from "vitest";
import { SaveFileSchema, type ClientIntent } from "@marscolony/shared";
import { loadGameData } from "../dataLoader.js";
import { SimEngine } from "./engine.js";

const data = loadGameData();

function runScenario(seed: number): SimEngine {
  const sim = new SimEngine(data, seed, "standard_lan");
  const script: Array<{ tick: number; playerId: string; isHost: boolean; intent: ClientIntent }> = [
    {
      tick: 5,
      playerId: "host-1",
      isHost: true,
      intent: { type: "build", seq: 1, buildingId: "solar_panel", x: 28, y: 31 },
    },
    {
      tick: 15,
      playerId: "guest-2",
      isHost: false,
      intent: { type: "build", seq: 2, buildingId: "regolith_extractor", x: 29, y: 31 },
    },
    {
      tick: 40,
      playerId: "host-1",
      isHost: true,
      intent: { type: "speed", seq: 3, multiplier: 2 },
    },
  ];

  let nextIdx = 0;
  for (let t = 0; t < 600; t++) {
    while (nextIdx < script.length && script[nextIdx]!.tick === t) {
      const item = script[nextIdx]!;
      sim.applyIntent(item.playerId, item.isHost, item.intent);
      nextIdx++;
    }
    sim.step();
  }
  return sim;
}

describe("SimEngine determinism, logistics, permissions & save round-trip", () => {
  it("produces bit-identical SHA-256 hashes for identical seeds and intent streams", () => {
    const a = runScenario(2049);
    const b = runScenario(2049);
    const c = runScenario(9999);

    expect(a.hashState()).toBe(b.hashState());
    expect(a.hashState()).not.toBe(c.hashState());
  });

  it("physically hauls extracted regolith via courier rovers with A*", () => {
    const sim = new SimEngine(data, 2049, "standard_lan");
    const initialRegolith = sim.getSummary().resources.regolith ?? 0;

    const placed = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 1,
      buildingId: "regolith_extractor",
      x: 28,
      y: 31,
    });
    expect(placed.ok).toBe(true);

    for (let t = 0; t < 450; t++) {
      sim.step();
    }

    const finalRegolith = sim.getSummary().resources.regolith ?? 0;
    expect(finalRegolith).toBeGreaterThan(initialRegolith);
  });

  it("enforces host speed control, biome rules, upgrades, and demolition ownership", () => {
    const sim = new SimEngine(data, 2049);

    const guestSpeed = sim.applyIntent("guest-2", false, {
      type: "speed",
      seq: 1,
      multiplier: 4,
    });
    expect(guestSpeed.ok).toBe(false);
    expect(guestSpeed.reason).toBe("only_host_can_change_speed");

    // Ice extractor on plains landing apron must fail biome check
    const badBiome = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 2,
      buildingId: "ice_extractor",
      x: 29,
      y: 31,
    });
    expect(badBiome.ok).toBe(false);
    expect(badBiome.reason).toBe("invalid_biome");

    const buildOk = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 3,
      buildingId: "solar_panel",
      x: 29,
      y: 31,
    });
    expect(buildOk.ok).toBe(true);

    const overlap = sim.applyIntent("guest-2", false, {
      type: "build",
      seq: 4,
      buildingId: "solar_panel",
      x: 29,
      y: 31,
    });
    expect(overlap.ok).toBe(false);
    expect(overlap.reason).toBe("cell_occupied");

    const solar = sim.getSummary().buildings.find((b) => b.defId === "solar_panel")!;
    const hope = sim.getSummary().buildings.find((b) => b.defId === "hope_shuttle")!;

    const upgOk = sim.applyIntent("host-1", true, {
      type: "upgrade",
      seq: 5,
      entityId: solar.id,
    });
    expect(upgOk.ok).toBe(true);
    expect(sim.getSummary().buildings.find((b) => b.id === solar.id)?.level).toBe(2);

    const forbiddenDemolish = sim.applyIntent("guest-2", false, {
      type: "demolish",
      seq: 6,
      entityId: solar.id,
    });
    expect(forbiddenDemolish.ok).toBe(false);
    expect(forbiddenDemolish.reason).toBe("forbidden_not_owner");

    const hopeDemolish = sim.applyIntent("host-1", true, {
      type: "demolish",
      seq: 7,
      entityId: hope.id,
    });
    expect(hopeDemolish.ok).toBe(false);
    expect(hopeDemolish.reason).toBe("use_scrap_hope_action");

    const ownerDemolish = sim.applyIntent("host-1", true, {
      type: "demolish",
      seq: 8,
      entityId: solar.id,
    });
    expect(ownerDemolish.ok).toBe(true);
  });

  it("preserves exact state and future PRNG trajectory across save/load", () => {
    const original = runScenario(7777);
    const rawSave = JSON.parse(JSON.stringify(original.toSave("2026-11-30T20:00:00Z")));
    const parsedSave = SaveFileSchema.parse(rawSave);
    const restored = SimEngine.fromSave(data, parsedSave);

    expect(restored.hashState()).toBe(original.hashState());

    for (let i = 0; i < 600; i++) {
      original.step();
      restored.step();
    }
    expect(restored.hashState()).toBe(original.hashState());
  });
});
