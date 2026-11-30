import { describe, expect, it } from "vitest";
import { loadGameData } from "../dataLoader.js";
import { colonistEfficiency } from "./colonists.js";
import { SimEngine } from "./engine.js";

const data = loadGameData();

describe("Colonist survival, efficiency, and staffing", () => {
  it("computes colonist efficiency clamped to [0.5, 1.4] per spec", () => {
    expect(colonistEfficiency(0, 0)).toBe(0.5);
    expect(colonistEfficiency(100, 100)).toBe(1.4);
    expect(colonistEfficiency(100, 90)).toBe(1.36);
    expect(colonistEfficiency(50, 50)).toBe(0.95);
    expect(colonistEfficiency(-10, -20)).toBe(0.5);
    expect(colonistEfficiency(200, 200)).toBe(1.4);
  });

  it("kills a colonist instantly when outdoors without a helmet", () => {
    const sim = new SimEngine(data, 2049, "standard_lan");
    const built = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 1,
      buildingId: "regolith_extractor",
      face: 0,
      x: 19,
      y: 23,
    });
    expect(built.ok).toBe(true);

    const engineerSummary = sim.getSummary().colonists.find((c) => c.role === "engineer")!;
    const engineer = sim.getColonistMutable(engineerSummary.id)!;
    engineer.helmetOn = false;
    engineer.face = 0;
    engineer.x = 19;
    engineer.y = 23;
    engineer.inShelterId = null;

    sim.step();

    const updated = sim.getSummary().colonists.find((c) => c.id === engineerSummary.id)!;
    expect(updated.alive).toBe(false);
    expect(updated.hp).toBe(0);
    expect(updated.state).toBe("dead");
    expect(updated.causeOfDeath).toBe("depressurization_no_helmet");
    expect(sim.getSummary().colonistCount).toBe(5);
  });

  it("drains HP on oxygen depletion until suffocation and sets colonyFailed when all die", () => {
    const sim = new SimEngine(data, 2049, "standard_lan");
    sim.setResourceForTest("oxygen", 0);

    for (let i = 0; i < 8000; i++) {
      sim.step();
      if (sim.getSummary().colonyFailed) break;
    }

    const summary = sim.getSummary();
    expect(summary.colonyFailed).toBe(true);
    expect(summary.colonistCount).toBe(0);
    for (const c of summary.colonists) {
      expect(c.alive).toBe(false);
      expect(c.causeOfDeath).toBe("suffocation");
    }
  });

  it("keeps colonists healthy with sufficient O2/water/food and staffs crewed buildings", () => {
    const sim = new SimEngine(data, 2049, "standard_lan");
    const built = sim.applyIntent("host-1", true, {
      type: "build",
      seq: 1,
      buildingId: "regolith_extractor",
      face: 0,
      x: 20,
      y: 23,
    });
    expect(built.ok).toBe(true);

    for (let i = 0; i < 120; i++) {
      sim.step();
    }

    const summary = sim.getSummary();
    expect(summary.colonyFailed).toBe(false);
    expect(summary.colonistCount).toBe(6);
    expect(summary.housingCapacity).toBe(6);

    const extractor = summary.buildings.find((b) => b.defId === "regolith_extractor")!;
    const assigned = summary.colonists.filter((c) => c.assignedBuildingId === extractor.id);
    expect(assigned.length).toBeGreaterThan(0);
    expect(assigned[0]!.role).toBe("worker");
  });
});
