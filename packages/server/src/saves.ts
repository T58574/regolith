import fs from "node:fs";
import path from "node:path";
import {
  SaveFileSchema,
  SaveSlotIdSchema,
  type SaveFile,
  type SaveSlotId,
  type SaveSlotMeta,
} from "@marscolony/shared";

const ALL_SLOTS: readonly SaveSlotId[] = ["autosave", "slot1", "slot2", "slot3"];

export class SaveManager {
  readonly savesDir: string;

  constructor(savesDir: string) {
    this.savesDir = savesDir;
    fs.mkdirSync(this.savesDir, { recursive: true });
  }

  private slotPath(slot: SaveSlotId): string {
    const safe = SaveSlotIdSchema.parse(slot);
    return path.join(this.savesDir, `${safe}.json`);
  }

  writeSlot(slot: SaveSlotId, save: SaveFile): SaveFile {
    const parsed = SaveFileSchema.parse(save);
    const target = this.slotPath(slot);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2), "utf8");
    fs.renameSync(tmp, target);
    return parsed;
  }

  readSlot(slot: SaveSlotId): SaveFile | null {
    const target = this.slotPath(slot);
    if (!fs.existsSync(target)) return null;
    const raw = fs.readFileSync(target, "utf8");
    return SaveFileSchema.parse(JSON.parse(raw));
  }

  listSlots(): SaveSlotMeta[] {
    return ALL_SLOTS.map((slot) => {
      try {
        const save = this.readSlot(slot);
        if (!save) {
          return {
            slot,
            exists: false,
            savedAt: null,
            name: null,
            sol: null,
            colonists: null,
            buildings: null,
            thumbnailBase64: null,
          };
        }
        return {
          slot,
          exists: true,
          savedAt: save.savedAt,
          name: save.meta?.name ?? slot,
          sol: save.meta?.sol ?? 1,
          colonists: save.meta?.colonists ?? save.world.colonists.filter((c) => c.alive).length,
          buildings: save.meta?.buildings ?? save.world.buildings.length,
          thumbnailBase64: save.meta?.thumbnailBase64 ?? null,
        };
      } catch {
        return {
          slot,
          exists: false,
          savedAt: null,
          name: null,
          sol: null,
          colonists: null,
          buildings: null,
          thumbnailBase64: null,
        };
      }
    });
  }
}
