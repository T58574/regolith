import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadGameData } from "./dataLoader.js";
import { SaveManager } from "./saves.js";
import { SimEngine } from "./sim/engine.js";

const data = loadGameData();
const tempDirs: string[] = [];

function createTempSavesDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "marscolony-saves-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("SaveManager atomic JSON slots", () => {
  it("writes, lists, and reads slots with metadata and thumbnail intact", () => {
    const dir = createTempSavesDir();
    const mgr = new SaveManager(dir);

    const initialList = mgr.listSlots();
    expect(initialList).toHaveLength(4);
    expect(initialList.every((s) => !s.exists)).toBe(true);

    const sim = new SimEngine(data, 4242, "standard_lan");
    for (let i = 0; i < 40; i++) sim.step();
    const fakeThumb = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
    const payload = sim.toSave("2026-11-30T21:00:00Z", "Outpost Alpha", fakeThumb);

    mgr.writeSlot("slot1", payload);
    expect(fs.existsSync(path.join(dir, "slot1.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "slot1.json.tmp"))).toBe(false);

    const loaded = mgr.readSlot("slot1");
    expect(loaded).not.toBeNull();
    expect(loaded!.meta?.name).toBe("Outpost Alpha");
    expect(loaded!.meta?.thumbnailBase64).toBe(fakeThumb);

    const restored = SimEngine.fromSave(data, loaded!);
    expect(restored.hashState()).toBe(sim.hashState());

    const slots = mgr.listSlots();
    const slot1 = slots.find((s) => s.slot === "slot1")!;
    expect(slot1.exists).toBe(true);
    expect(slot1.name).toBe("Outpost Alpha");
    expect(slot1.colonists).toBe(6);
    expect(slot1.thumbnailBase64).toBe(fakeThumb);
  });

  it("ignores corrupt slot files gracefully during listSlots and rejects invalid reads", () => {
    const dir = createTempSavesDir();
    const mgr = new SaveManager(dir);

    fs.writeFileSync(path.join(dir, "slot2.json"), "{ invalid json", "utf8");
    const slots = mgr.listSlots();
    const slot2 = slots.find((s) => s.slot === "slot2")!;
    expect(slot2.exists).toBe(false);

    expect(() => mgr.readSlot("slot2")).toThrow();
  });
});
