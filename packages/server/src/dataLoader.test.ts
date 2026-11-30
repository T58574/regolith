import { describe, expect, it } from "vitest";
import { loadGameData } from "./dataLoader.js";

describe("data-driven content integrity", () => {
  const data = loadGameData();

  it("contains exact counts specified in GAME_DATA_SPEC", () => {
    expect(data.resources).toHaveLength(13);
    expect(data.buildings.filter((b) => b.buildable)).toHaveLength(30);
    expect(data.buildings.filter((b) => !b.buildable)).toHaveLength(1);
    expect(data.robots).toHaveLength(6);
    expect(data.weather).toHaveLength(4);
    expect(data.artifacts).toHaveLength(8);
    expect(data.tech).toHaveLength(62);
    expect(data.achievements).toHaveLength(32);
  });

  it("has exactly 5 mutually exclusive keystone pairs in the tech tree", () => {
    const groups = new Map<string, number>();
    for (const node of data.tech) {
      if (node.keystoneGroup) {
        groups.set(node.keystoneGroup, (groups.get(node.keystoneGroup) ?? 0) + 1);
      }
    }
    expect(groups.size).toBe(5);
    for (const count of groups.values()) {
      expect(count).toBe(2);
    }
  });

  it("covers all core entities in both EN and RU locales", () => {
    for (const res of data.resources) {
      expect(data.locales.en[`res.${res.id}`]).toBeTruthy();
      expect(data.locales.ru[`res.${res.id}`]).toBeTruthy();
    }
    for (const b of data.buildings) {
      expect(data.locales.en[`building.${b.id}`]).toBeTruthy();
      expect(data.locales.ru[`building.${b.id}`]).toBeTruthy();
    }
    for (const r of data.robots) {
      expect(data.locales.en[`robot.${r.id}`]).toBeTruthy();
      expect(data.locales.ru[`robot.${r.id}`]).toBeTruthy();
    }
    for (const w of data.weather) {
      expect(data.locales.en[`weather.${w.id}`]).toBeTruthy();
      expect(data.locales.ru[`weather.${w.id}`]).toBeTruthy();
    }
  });
});
