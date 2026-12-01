import { WORLD_PRESETS } from "@marscolony/shared";
import { describe, expect, it } from "vitest";
import { loadGameData } from "../dataLoader.js";
import { SimEngine } from "./engine.js";

describe("M4 Shuttles, Scrap Hope, Artifacts & Achievements", () => {
  const data = loadGameData();

  it("requires dome and lab to scrap Hope and unlocks hope_farewell achievement", () => {
    const sim = new SimEngine(data, 8001, "standard_lan");
    expect(sim.applyIntent("host-1", true, { type: "scrap_hope", seq: 1 }).ok).toBe(false);

    sim.setResourceForTest("iron", 500);
    sim.setResourceForTest("silicon", 500);
    sim.setResourceForTest("aluminum", 500);
    sim.setResourceForTest("electronics", 200);

    expect(
      sim.applyIntent("host-1", true, {
        type: "build",
        seq: 2,
        buildingId: "habitat_dome",
        face: 0,
        x: 19,
        y: 23,
      }).ok,
    ).toBe(true);
    expect(
      sim.applyIntent("host-1", true, {
        type: "build",
        seq: 3,
        buildingId: "science_lab",
        face: 0,
        x: 17,
        y: 23,
      }).ok,
    ).toBe(true);

    const scrapRes = sim.applyIntent("host-1", true, { type: "scrap_hope", seq: 4 });
    expect(scrapRes.ok).toBe(true);
    sim.step();

    const summary = sim.getSummary();
    expect(summary.hopeScrapped).toBe(true);
    expect(summary.buildings.some((b) => b.defId === "hope_shuttle")).toBe(false);
    expect(summary.unlockedAchievements).toContain("hope_farewell");
    expect(summary.unlockedAchievements).toContain("first_light");
  });

  it("builds and launches shuttle during alignment window, returns crew, and delivers rewards", () => {
    const sim = new SimEngine(data, 8002, "standard_lan");
    sim.addScienceForTest(2000);
    for (const tid of [
      "co_comms",
      "co_shift_schedules",
      "co_artifact_scan",
      "co_storm_protocols",
      "co_archive_methods",
      "co_orbital_pads",
      "co_shuttle_craft",
    ]) {
      expect(sim.applyIntent("host-1", true, { type: "unlock_tech", seq: 1, techId: tid }).ok).toBe(
        true,
      );
    }

    sim.setResourceForTest("iron", 1000);
    sim.setResourceForTest("regolith", 1000);
    sim.setResourceForTest("aluminum", 1000);
    sim.setResourceForTest("electronics", 500);
    sim.setResourceForTest("rare_metals", 500);
    sim.setResourceForTest("silicon", 500);
    sim.setResourceForTest("fuel", 400);

    expect(
      sim.applyIntent("host-1", true, {
        type: "build",
        seq: 10,
        buildingId: "shuttle_factory",
        face: 0,
        x: 18,
        y: 22,
      }).ok,
    ).toBe(true);
    expect(
      sim.applyIntent("host-1", true, {
        type: "build",
        seq: 11,
        buildingId: "launch_pad",
        face: 0,
        x: 26,
        y: 22,
      }).ok,
    ).toBe(true);
    expect(
      sim.applyIntent("host-1", true, {
        type: "build",
        seq: 12,
        buildingId: "landing_pad",
        face: 0,
        x: 26,
        y: 25,
      }).ok,
    ).toBe(true);

    for (let i = 0; i < 110; i++) {
      sim.step();
    }

    expect(sim.applyIntent("host-1", true, { type: "build_shuttle", seq: 13 }).ok).toBe(true);
    sim.openShuttleWindowForTest();

    const firstColonist = sim.getSummary().colonists[0]!;
    const launchRes = sim.applyIntent("host-1", true, {
      type: "launch_shuttle",
      seq: 14,
      exportManifest: { rare_metals: 10 },
      rewardBundle: "science_data",
      returnColonistIds: [firstColonist.id],
    });
    expect(launchRes.ok).toBe(true);
    expect(sim.getSummary().shuttle.phase).toBe("outbound");
    expect(sim.getSummary().colonistCount).toBe(5);

    // Advance 20.5 sols to complete outbound (8) + return (12)
    const ticksPerSol = WORLD_PRESETS.standard_lan.ticksPerSol;
    const sciBefore = sim.getSummary().science;
    for (let i = 0; i < Math.ceil(ticksPerSol * 20.2); i++) {
      sim.step();
    }

    const after = sim.getSummary();
    expect(after.shuttle.phase).toBe("idle");
    expect(after.shuttle.roundTripsCompleted).toBe(1);
    expect(after.science).toBeGreaterThan(sciBefore + 100);
    expect(after.unlockedAchievements).toContain("earth_link");
    expect(after.unlockedAchievements).toContain("homeward_bound");
  });

  it("discovers artifacts via scan_artifacts and preserves M4 state across save/load", () => {
    const sim = new SimEngine(data, 8003, "standard_lan");
    sim.addScienceForTest(50);
    expect(
      sim.applyIntent("host-1", true, { type: "unlock_tech", seq: 1, techId: "co_comms" }).ok,
    ).toBe(true);
    expect(
      sim.applyIntent("host-1", true, {
        type: "build",
        seq: 2,
        buildingId: "comm_tower",
        face: 0,
        x: 20,
        y: 23,
      }).ok,
    ).toBe(true);

    for (let i = 0; i < 50; i++) {
      sim.step();
    }

    const scanRes = sim.applyIntent("host-1", true, { type: "scan_artifacts", seq: 3 });
    expect(scanRes.ok).toBe(true);
    sim.step();

    const summary = sim.getSummary();
    expect(summary.discoveredArtifacts.length).toBe(1);
    expect(summary.unlockedAchievements).toContain("first_relic");

    const save = sim.toSave(new Date().toISOString(), "M4 Save");
    const loaded = SimEngine.fromSave(data, save);
    expect(loaded.hashState()).toBe(sim.hashState());
  });
});
