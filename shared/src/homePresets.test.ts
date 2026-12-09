import { describe, expect, it } from "vitest";
import { getItem } from "./data";
import { applyHomeOps, layoutOf, START_HOME_ID } from "./home";
import { homePresets, presetFits, presetMissing, presetNeeds, presetOps, presetRange } from "./homePresets";
import { createNewSave, type SaveData } from "./save";

const HOME = START_HOME_ID;

const stocked = (ids: string[], count = 2): SaveData => ({
  ...createNewSave(1, "UTC"),
  storage: [...new Set(ids)].map((itemId) => ({ itemId, count })),
});

describe("уютные уголки", () => {
  for (const preset of homePresets()) {
    it(`«${preset.id}» встаёт целиком посередине пустой норки и становится группой`, () => {
      const save = stocked(preset.items.map((i) => i.item));
      const [lo, hi] = presetRange(HOME, preset);
      expect(lo).toBeLessThanOrEqual(hi);
      const x = (lo + hi) / 2;
      expect(presetFits(save, HOME, preset, x)).toBe(true);
      const r = applyHomeOps(save, HOME, presetOps(save, preset, x));
      if (!r.ok) throw new Error(`отказ ${r.error} на ходе ${r.at}`);
      const items = layoutOf(r.save, HOME).items;
      expect(items).toHaveLength(preset.items.length);
      const free = items.filter((p) => p.on.kind !== "item" && p.on.kind !== "slot");
      if (free.length >= 2) expect(new Set(free.map((p) => p.group)).size).toBe(1);
    });
    it(`«${preset.id}»: режимы разрешены, вещи на мебели стоят на мебели уголка`, () => {
      preset.items.forEach((it, i) => {
        expect(getItem(it.item).place ?? []).toContain(it.mode);
        if (typeof it.on === "number") {
          expect(it.on).toBeLessThan(i);
          expect(getItem(preset.items[it.on]!.item).surface).toBeDefined();
        }
      });
    });
  }

  it("без вещей на складе уголок не ставится, недостающие названы", () => {
    const preset = homePresets()[0]!;
    const save = stocked(preset.items.slice(1).map((i) => i.item), 1);
    expect(presetMissing(save, preset).map((m) => m.itemId)).toEqual([preset.items[0]!.item]);
    expect(presetFits(save, HOME, preset, 60)).toBe(false);
  });

  it("за краем дома уголок не помещается", () => {
    const preset = homePresets()[0]!;
    const save = stocked(preset.items.map((i) => i.item));
    expect(presetFits(save, HOME, preset, presetRange(HOME, preset)[1] + 20)).toBe(false);
  });

  it("presetNeeds считает повторы", () => {
    const n = presetNeeds({ id: "x", name: "", desc: "", items: [{ item: "cork", mode: "stand", on: "floor", x: 0, y: 5 }, { item: "cork", mode: "stand", on: "floor", x: 5, y: 5 }] });
    expect(n).toEqual([{ itemId: "cork", count: 2 }]);
  });
});
