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
      intent: { type: "build", seq: 1, buildingId: "solar_panel", face: 0, x: 20, y: 23 },
    },
    {
      tick: 15,
      playerId: "guest-2",
      isHost: false,
      intent: { type: "build", seq: 2, buildingId: "regolith_extractor", face: 0, x: 21, y: 23 },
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

  it("physically hauls extracted regolith via courier rovers with spherical A*", () => {
    const sim = new SimEngine(data, 2049, "standard_lan");
    const initialRegolith = sim.getSummary().resources.regolith ?? 0;

    const placed = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 1,
      buildingId: "regolith_extractor",
      face: 0,
      x: 20,
      y: 23,
    });
    expect(placed.ok).toBe(true);

    for (let t = 0; t < 450; t++) {
      sim.step();
    }

    const finalRegolith = sim.getSummary().resources.regolith ?? 0;
    expect(finalRegolith).toBeGreaterThan(initialRegolith);
  });

  it("enforces host speed control, biome rules, polar ice build, upgrades, and demolition ownership", () => {
    const sim = new SimEngine(data, 2049);

    const guestSpeed = sim.applyIntent("guest-2", false, {
      type: "speed",
      seq: 1,
      multiplier: 4,
    });
    expect(guestSpeed.ok).toBe(false);
    expect(guestSpeed.reason).toBe("only_host_can_change_speed");

    // Ice extractor on equatorial landing plains must fail biome check
    const badBiome = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 2,
      buildingId: "ice_extractor",
      face: 0,
      x: 21,
      y: 23,
    });
    expect(badBiome.ok).toBe(false);
    expect(badBiome.reason).toBe("invalid_biome");

    // Ice extractor on North Polar Cap (face 4) succeeds!
    const polarIceOk = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 3,
      buildingId: "ice_extractor",
      face: 4,
      x: 24,
      y: 24,
    });
    expect(polarIceOk.ok).toBe(true);

    const buildOk = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 4,
      buildingId: "solar_panel",
      face: 0,
      x: 21,
      y: 23,
    });
    expect(buildOk.ok).toBe(true);

    const overlap = sim.applyIntent("guest-2", false, {
      type: "build",
      seq: 5,
      buildingId: "solar_panel",
      face: 0,
      x: 21,
      y: 23,
    });
    expect(overlap.ok).toBe(false);
    expect(overlap.reason).toBe("cell_occupied");

    const solar = sim.getSummary().buildings.find((b) => b.defId === "solar_panel")!;
    const hope = sim.getSummary().buildings.find((b) => b.defId === "hope_shuttle")!;

    const upgOk = sim.applyIntent("host-1", true, {
      type: "upgrade",
      seq: 6,
      entityId: solar.id,
    });
    expect(upgOk.ok).toBe(true);
    expect(sim.getSummary().buildings.find((b) => b.id === solar.id)?.level).toBe(2);

    const forbiddenDemolish = sim.applyIntent("guest-2", false, {
      type: "demolish",
      seq: 7,
      entityId: solar.id,
    });
    expect(forbiddenDemolish.ok).toBe(false);
    expect(forbiddenDemolish.reason).toBe("forbidden_not_owner");

    const hopeDemolish = sim.applyIntent("host-1", true, {
      type: "demolish",
      seq: 8,
      entityId: hope.id,
    });
    expect(hopeDemolish.ok).toBe(false);
    expect(hopeDemolish.reason).toBe("use_scrap_hope_action");

    const ownerDemolish = sim.applyIntent("host-1", true, {
      type: "demolish",
      seq: 9,
      entityId: solar.id,
    });
    expect(ownerDemolish.ok).toBe(true);
  });

  it("supports role reassignment, logistics priorities, robot crafting, and 1-level undo", () => {
    const sim = new SimEngine(data, 2049, "standard_lan");

    const worker = sim.getSummary().colonists.find((c) => c.role === "worker")!;
    const roleOk = sim.applyIntent("host-1", true, {
      type: "assign_role",
      seq: 1,
      colonistId: worker.id,
      role: "engineer",
    });
    expect(roleOk.ok).toBe(true);
    expect(sim.getSummary().colonists.find((c) => c.id === worker.id)?.role).toBe("engineer");

    const prioOk = sim.applyIntent("host-1", true, {
      type: "set_priorities",
      seq: 2,
      logisticsPriorities: { regolith: 5, oxygen: 1 },
    });
    expect(prioOk.ok).toBe(true);
    expect(sim.getSummary().logisticsPriorities.regolith).toBe(5);
    expect(sim.getSummary().logisticsPriorities.oxygen).toBe(1);

    const beforeRobots = sim.getSummary().robots.length;
    const craftT2Fail = sim.applyIntent("host-1", true, {
      type: "craft_robot",
      seq: 3,
      robotType: "rover_mk2",
    });
    expect(craftT2Fail.ok).toBe(false);
    expect(craftT2Fail.reason).toBe("requires_rover_bay");

    const craftT3Fail = sim.applyIntent("host-1", true, {
      type: "craft_robot",
      seq: 4,
      robotType: "engineer_bot",
    });
    expect(craftT3Fail.ok).toBe(false);
    expect(craftT3Fail.reason).toBe("requires_robot_factory");

    const craftT1Ok = sim.applyIntent("host-1", true, {
      type: "craft_robot",
      seq: 5,
      robotType: "rover_mk1",
    });
    expect(craftT1Ok.ok).toBe(true);
    expect(sim.getSummary().robots.length).toBe(beforeRobots + 1);

    const ironBeforeBuild = sim.getSummary().resources.iron ?? 0;
    const siliconBeforeBuild = sim.getSummary().resources.silicon ?? 0;
    const built = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 6,
      buildingId: "solar_panel",
      face: 0,
      x: 20,
      y: 23,
    });
    expect(built.ok).toBe(true);
    expect(sim.getSummary().buildings.some((b) => b.defId === "solar_panel")).toBe(true);

    const undoBuild = sim.applyIntent("host-1", true, { type: "undo", seq: 7 });
    expect(undoBuild.ok).toBe(true);
    expect(sim.getSummary().buildings.some((b) => b.defId === "solar_panel")).toBe(false);
    expect(sim.getSummary().resources.iron).toBe(ironBeforeBuild);
    expect(sim.getSummary().resources.silicon).toBe(siliconBeforeBuild);

    const undoEmpty = sim.applyIntent("host-1", true, { type: "undo", seq: 8 });
    expect(undoEmpty.ok).toBe(false);
    expect(undoEmpty.reason).toBe("nothing_to_undo");

    sim.applyIntent("host-1", true, {
      type: "build",
      seq: 9,
      buildingId: "solar_panel",
      face: 0,
      x: 20,
      y: 23,
    });
    const solar = sim.getSummary().buildings.find((b) => b.defId === "solar_panel")!;
    const ironBeforeUpg = sim.getSummary().resources.iron ?? 0;
    const upgOk = sim.applyIntent("host-1", true, {
      type: "upgrade",
      seq: 10,
      entityId: solar.id,
    });
    expect(upgOk.ok).toBe(true);
    expect(sim.getSummary().buildings.find((b) => b.id === solar.id)?.level).toBe(2);

    const undoUpg = sim.applyIntent("host-1", true, { type: "undo", seq: 11 });
    expect(undoUpg.ok).toBe(true);
    expect(sim.getSummary().buildings.find((b) => b.id === solar.id)?.level).toBe(1);
    expect(sim.getSummary().resources.iron).toBe(ironBeforeUpg);
  });

  it("preserves exact state and future PRNG trajectory across save/load", () => {
    const original = runScenario(7777);
    original.applyIntent("host-1", true, {
      type: "set_priorities",
      seq: 20,
      logisticsPriorities: { regolith: 5 },
    });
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
