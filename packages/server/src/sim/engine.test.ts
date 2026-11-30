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
      intent: { type: "build", seq: 1, buildingId: "solar_panel", x: 25, y: 25 },
    },
    {
      tick: 20,
      playerId: "guest-2",
      isHost: false,
      intent: { type: "build", seq: 2, buildingId: "battery_bank", x: 27, y: 25 },
    },
    {
      tick: 40,
      playerId: "host-1",
      isHost: true,
      intent: { type: "speed", seq: 3, multiplier: 2 },
    },
  ];

  let nextIdx = 0;
  for (let t = 0; t < 2500; t++) {
    while (nextIdx < script.length && script[nextIdx]!.tick === t) {
      const item = script[nextIdx]!;
      sim.applyIntent(item.playerId, item.isHost, item.intent);
      nextIdx++;
    }
    sim.step();
  }
  return sim;
}

describe("SimEngine determinism, permissions & save round-trip", () => {
  it("produces bit-identical SHA-256 hashes for identical seeds and intent streams", () => {
    const a = runScenario(2049);
    const b = runScenario(2049);
    const c = runScenario(9999);

    expect(a.hashState()).toBe(b.hashState());
    expect(a.hashState()).not.toBe(c.hashState());
  });

  it("enforces host speed control and building demolition ownership", () => {
    const sim = new SimEngine(data, 2049);

    const guestSpeed = sim.applyIntent("guest-2", false, {
      type: "speed",
      seq: 1,
      multiplier: 4,
    });
    expect(guestSpeed.ok).toBe(false);
    expect(guestSpeed.reason).toBe("only_host_can_change_speed");

    const buildOk = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 2,
      buildingId: "solar_panel",
      x: 10,
      y: 10,
    });
    expect(buildOk.ok).toBe(true);

    const overlap = sim.applyIntent("guest-2", false, {
      type: "build",
      seq: 3,
      buildingId: "solar_panel",
      x: 10,
      y: 10,
    });
    expect(overlap.ok).toBe(false);
    expect(overlap.reason).toBe("cell_occupied");

    const save = sim.toSave("2026-11-30T20:00:00Z");
    const solar = save.world.buildings.find((b) => b.defId === "solar_panel")!;
    const hope = save.world.buildings.find((b) => b.defId === "hope_shuttle")!;

    const forbiddenDemolish = sim.applyIntent("guest-2", false, {
      type: "demolish",
      seq: 4,
      entityId: solar.id,
    });
    expect(forbiddenDemolish.ok).toBe(false);
    expect(forbiddenDemolish.reason).toBe("forbidden_not_owner");

    const hopeDemolish = sim.applyIntent("host-1", true, {
      type: "demolish",
      seq: 5,
      entityId: hope.id,
    });
    expect(hopeDemolish.ok).toBe(false);
    expect(hopeDemolish.reason).toBe("use_scrap_hope_action");

    const ownerDemolish = sim.applyIntent("host-1", true, {
      type: "demolish",
      seq: 6,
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

    for (let i = 0; i < 1200; i++) {
      original.step();
      restored.step();
    }
    expect(restored.hashState()).toBe(original.hashState());
  });
});
