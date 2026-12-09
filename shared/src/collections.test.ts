import { describe, expect, it } from "vitest";
import { itemsData, progressionData, statValue } from "./data";
import { completedSets, donateBlock, donatedTo, donateToSet, getSet, hasDonatable, setComplete, setOfItem, setProgress } from "./collections";
import { createNewSave, type SaveData } from "./save";

const T0 = Date.UTC(2026, 6, 1, 10);
const xp = progressionData.crab_level.xp_sources;

function player(items: string[], extra: Partial<SaveData> = {}): SaveData {
  const save = createNewSave(T0, "UTC");
  return { ...save, ...extra, storage: items.map((itemId) => ({ itemId, count: 1 })) };
}

function donateAll(save: SaveData, ids: string[]): SaveData {
  let s = save;
  for (const id of ids) {
    const r = donateToSet(s, id);
    if (!r) throw new Error(`не сдалось: ${id} (${donateBlock(s, id)})`);
    s = r.save;
  }
  return s;
}

describe("коллекции", () => {
  const shells = getSet("coast_shells")!;

  it("каждый предмет коллекции знает свою коллекцию", () => {
    for (const set of itemsData.sets) for (const id of set.items) expect(setOfItem(id)?.id).toBe(set.id);
  });

  it("сдача забирает штуку со склада и записывает предмет, даёт опыт", () => {
    const first = shells.items[0]!;
    const r = donateToSet(player([first]), first)!;
    expect(r.save.storage).toEqual([]);
    expect(donatedTo(r.save, shells.id)).toEqual([first]);
    expect(r.completed).toBe(false);
    expect(r.xp).toBe(xp.item_donated_to_set);
    expect(r.save.crab.xp).toBe(xp.item_donated_to_set);
  });

  it("второй раз тот же предмет не сдать, без штуки на складе тоже, чужой предмет — не из коллекции", () => {
    const first = shells.items[0]!;
    const once = donateToSet(player([first, first]), first)!.save;
    expect(donateBlock(once, first)).toBe("already_donated");
    expect(donateBlock(player([]), first)).toBe("not_enough");
    expect(donateBlock(player(["rusty_nail"]), "rusty_nail")).toBe("not_in_set");
  });

  it("последняя вещь собирает коллекцию: опыт за сборку и бонус в статах", () => {
    const save = player(shells.items);
    const before = statValue(shells.bonus.stat, save);
    const done = donateAll(save, shells.items);
    expect(setComplete(done, shells)).toBe(true);
    expect(completedSets(done).map((s) => s.id)).toEqual([shells.id]);
    expect(statValue(shells.bonus.stat, done)).toBeCloseTo(before + (shells.bonus.value as number));
    expect(done.crab.level).toBe(1);
    expect(done.crab.xp).toBe(shells.items.length * xp.item_donated_to_set + xp.set_completed);
  });

  it("недобранная коллекция бонуса не даёт", () => {
    const part = donateAll(player(shells.items), shells.items.slice(0, -1));
    expect(statValue(shells.bonus.stat, part)).toBe(statValue(shells.bonus.stat, player([])));
  });

  it("прогресс коллекции и «есть что сдать»", () => {
    const first = shells.items[0]!;
    const save = player([first]);
    expect(hasDonatable(save)).toBe(true);
    expect(setProgress(save, shells)[0]).toEqual({ itemId: first, donated: false, have: 1 });
    const after = donateToSet(save, first)!.save;
    expect(setProgress(after, shells)[0]).toEqual({ itemId: first, donated: true, have: 0 });
    expect(hasDonatable(after)).toBe(false);
  });
});
