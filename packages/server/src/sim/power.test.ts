import { describe, expect, it } from "vitest";
import { loadGameData } from "../dataLoader.js";
import { solvePowerGrid } from "./power.js";

const data = loadGameData();

describe("power grid solver", () => {
  it("disconnects buildings outside standard cable radius and reconnects via cable junction", () => {
    const hope = data.buildingsById.get("hope_shuttle")!;
    const extractor = data.buildingsById.get("regolith_extractor")!;
    const junction = data.buildingsById.get("cable_junction")!;

    const withoutJunction = solvePowerGrid(
      [
        { id: 1, def: hope, x: 30, y: 30, level: 1, hp: hope.maxHp },
        { id: 2, def: extractor, x: 45, y: 30, level: 1, hp: extractor.maxHp },
      ],
      true,
      100,
    );
    expect(withoutJunction.nodes.get(2)?.connected).toBe(false);

    const withJunction = solvePowerGrid(
      [
        { id: 1, def: hope, x: 30, y: 30, level: 1, hp: hope.maxHp },
        { id: 2, def: junction, x: 38, y: 30, level: 1, hp: junction.maxHp },
        { id: 3, def: extractor, x: 45, y: 30, level: 1, hp: extractor.maxHp },
      ],
      true,
      100,
    );
    expect(withJunction.nodes.get(3)?.connected).toBe(true);
    expect(withJunction.cables.length).toBeGreaterThanOrEqual(2);
  });

  it("drops solar output at night and computes brownout when batteries are empty", () => {
    const solar = data.buildingsById.get("solar_panel")!;
    const smelter = data.buildingsById.get("smelter")!;

    const day = solvePowerGrid(
      [
        { id: 1, def: solar, x: 10, y: 10, level: 1, hp: solar.maxHp },
        { id: 2, def: smelter, x: 12, y: 10, level: 1, hp: smelter.maxHp },
      ],
      true,
      0,
    );
    expect(day.stats.supplyKw).toBeGreaterThan(0);
    expect(day.stats.brownoutRatio).toBeLessThan(1);

    const night = solvePowerGrid(
      [
        { id: 1, def: solar, x: 10, y: 10, level: 1, hp: solar.maxHp },
        { id: 2, def: smelter, x: 12, y: 10, level: 1, hp: smelter.maxHp },
      ],
      false,
      0,
    );
    expect(night.stats.supplyKw).toBe(0);
    expect(night.stats.brownoutRatio).toBe(0);
  });
});
