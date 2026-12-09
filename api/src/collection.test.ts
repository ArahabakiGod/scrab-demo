import { itemsData, statValue } from "@scrab/shared/data";
import type { SaveData } from "@scrab/shared/save";
import { describe, expect, it } from "vitest";
import { donateToCollection, newPlayer } from "./commands";
import { graduate, T0 } from "./testing";

function player(items: string[]): SaveData {
  const save = graduate(newPlayer(T0, "UTC"), T0);
  return { ...save, storage: items.map((itemId) => ({ itemId, count: 1 })) };
}

describe("сдача в коллекцию", () => {
  const set = itemsData.sets.find((s) => s.id === "coast_shells")!;

  it("сдаёт по штуке, собирает коллекцию и включает бонус", () => {
    let save = player(set.items);
    const before = statValue(set.bonus.stat, save);
    let last;
    for (const id of set.items) {
      last = donateToCollection(save, id);
      if (!last.ok) throw new Error(last.error);
      save = last.save;
    }
    expect(last!.ok && last!.completed).toBe(true);
    expect(save.storage).toEqual([]);
    expect(statValue(set.bonus.stat, save)).toBeCloseTo(before + (set.bonus.value as number));
  });

  it("отказы: не из коллекции, уже сдан, нечего сдавать, на вылазке, неизвестный предмет", () => {
    expect(donateToCollection(player(["rusty_nail"]), "rusty_nail")).toEqual({ ok: false, error: "not_in_set" });
    const first = set.items[0]!;
    const once = donateToCollection(player([first, first]), first);
    if (!once.ok) throw new Error(once.error);
    expect(donateToCollection(once.save, first)).toEqual({ ok: false, error: "already_donated" });
    expect(donateToCollection(player([]), first)).toEqual({ ok: false, error: "not_enough" });
    expect(donateToCollection({ ...player([first]), sortie: {} as SaveData["sortie"] }, first)).toEqual({ ok: false, error: "sortie_active" });
    expect(donateToCollection(player([]), "no_such_item")).toEqual({ ok: false, error: "bad_request" });
  });
});
