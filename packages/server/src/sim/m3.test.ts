import { describe, expect, it } from "vitest";
import { loadGameData } from "../dataLoader.js";
import { SimEngine } from "./engine.js";

describe("M3 Tech Tree, Weather, Storms & Repair", () => {
  const data = loadGameData();

  it("enforces tech prerequisites, mutual exclusion keystones, and building/robot unlocks", () => {
    const sim = new SimEngine(data, 7001, "standard_lan");
    sim.addScienceForTest(500);

    // Cannot build greenhouse before unlocking l_hydroponics
    const blockedBuild = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 1,
      buildingId: "greenhouse",
      face: 0,
      x: 18,
      y: 23,
    });
    expect(blockedBuild.ok).toBe(false);
    expect(blockedBuild.reason).toBe("tech_required");

    // Cannot unlock l_hydroponics without l_electrolysis
    const missingPrereq = sim.applyIntent("host-1", true, {
      type: "unlock_tech",
      seq: 2,
      techId: "l_hydroponics",
    });
    expect(missingPrereq.ok).toBe(false);
    expect(missingPrereq.reason).toBe("missing_prerequisite");

    expect(
      sim.applyIntent("host-1", true, { type: "unlock_tech", seq: 3, techId: "l_electrolysis" }).ok,
    ).toBe(true);
    expect(
      sim.applyIntent("host-1", true, { type: "unlock_tech", seq: 4, techId: "l_hydroponics" }).ok,
    ).toBe(true);

    // Now greenhouse is buildable
    const allowedBuild = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 5,
      buildingId: "greenhouse",
      face: 0,
      x: 18,
      y: 23,
    });
    expect(allowedBuild.ok).toBe(true);

    // Test keystone mutual exclusion in ENERGY branch
    sim.addScienceForTest(1000);
    for (const id of [
      "e_solar_eff",
      "e_cables",
      "e_batteries",
      "e_dust_coating",
      "e_rtg",
      "e_smart_grid",
      "e_fission",
      "e_supercapacitors",
      "e_ks_fission_mastery",
    ]) {
      const res = sim.applyIntent("host-1", true, { type: "unlock_tech", seq: 10, techId: id });
      expect(res.ok).toBe(true);
    }
    const mutexBlocked = sim.applyIntent("host-1", true, {
      type: "unlock_tech",
      seq: 20,
      techId: "e_ks_solar_grid",
    });
    expect(mutexBlocked.ok).toBe(false);
    expect(mutexBlocked.reason).toBe("keystone_mutex_locked");
  });

  it("accumulates science over time and preserves tech & weather across save/load", () => {
    const sim = new SimEngine(data, 7002, "standard_lan");
    const initialScience = sim.getSummary().science;
    for (let i = 0; i < 300; i++) {
      sim.step();
    }
    expect(sim.getSummary().science).toBeGreaterThan(initialScience);

    sim.addScienceForTest(40);
    expect(
      sim.applyIntent("host-1", true, { type: "unlock_tech", seq: 1, techId: "e_solar_eff" }).ok,
    ).toBe(true);

    const save = sim.toSave(new Date().toISOString(), "M3 Save");
    const loaded = SimEngine.fromSave(data, save);
    expect(loaded.getSummary().unlockedTech).toContain("e_solar_eff");
    expect(loaded.hashState()).toBe(sim.hashState());
  });

  it("applies storm solar penalties, building erosion, faulted state, and repair_building", () => {
    const sim = new SimEngine(data, 7003, "standard_lan");
    sim.applyIntent("host-1", true, {
      type: "build",
      seq: 1,
      buildingId: "solar_panel",
      face: 0,
      x: 20,
      y: 23,
    });
    const buildingSolar = sim.getSummary().buildings.find((b) => b.defId === "solar_panel")!;
    expect(buildingSolar.constructionProgress).toBe(0);
    expect(buildingSolar.statusReason).toBe("constructing");
    for (let i = 0; i < 40; i++) {
      sim.step();
    }
    expect(sim.getSummary().buildings.find((b) => b.id === buildingSolar.id)?.constructionProgress).toBe(1);
    const clearSupply = sim.getSummary().power.supplyKw;

    // Trigger active sand_storm (solarMultiplier = 0.15, buildingWearPerSol = 8)
    sim.triggerStormForTest("sand_storm", "active", 1.5);
    for (let i = 0; i < 30; i++) {
      sim.step();
    }

    const stormSummary = sim.getSummary();
    expect(stormSummary.weather.phase).toBe("active");
    expect(stormSummary.power.supplyKw).toBeLessThan(clearSupply);

    const solar = stormSummary.buildings.find((b) => b.defId === "solar_panel")!;
    expect(solar.hp).toBeLessThan(solar.maxHp);

    // Mark faulted and repair
    const mutable = sim.getBuildingMutable(solar.id)!;
    mutable.faulted = true;
    sim.setResourceForTest("electronics", 20);
    sim.setResourceForTest("iron", 50);
    sim.setResourceForTest("silicon", 50);

    const repairRes = sim.applyIntent("host-1", true, {
      type: "repair_building",
      seq: 2,
      entityId: solar.id,
    });
    expect(repairRes.ok).toBe(true);
    const afterRepair = sim.getSummary().buildings.find((b) => b.id === solar.id)!;
    expect(afterRepair.hp).toBe(afterRepair.maxHp);
    expect(afterRepair.faulted).toBe(false);

    // Deconstruct solar_panel and verify 65% resource refund after deconstruction completes
    const ironBefore = sim.getSummary().resources.iron ?? 0;
    const demolishRes = sim.applyIntent("host-1", true, {
      type: "demolish",
      seq: 3,
      entityId: solar.id,
    });
    expect(demolishRes.ok).toBe(true);
    const deconstructing = sim.getSummary().buildings.find((b) => b.id === solar.id)!;
    expect(deconstructing.deconstructing).toBe(true);
    expect(deconstructing.statusReason).toBe("deconstructing");

    for (let i = 0; i < 30; i++) {
      sim.step();
    }
    expect(sim.getSummary().buildings.find((b) => b.id === solar.id)).toBeUndefined();
    expect(sim.getSummary().resources.iron ?? 0).toBeGreaterThan(ironBefore);
  });
});
