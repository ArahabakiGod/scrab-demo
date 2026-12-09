import { describe, expect, it } from "vitest";
import type { SaveData } from "@scrab/shared/save";
import { sieveData, sieveOf, siftRoll } from "@scrab/shared/sieve";
import { applySortieAction, siteLayout, type Sortie, type SortieAction } from "@scrab/shared/sortie";
import { storageCount } from "@scrab/shared/inventory";
import { graduate } from "./testing";
import { finishSortie, newPlayer, publicSave, startSortie } from "./commands";
import { stateColors } from "./palette";

const T0 = Date.UTC(2026, 6, 1, 12);

function dig(layers: number) {
  const save = graduate(newPlayer(T0, "UTC"), T0);
  const zone = Object.keys(save.sites)[0]!;
  const started = startSortie(save, zone, T0, "sv1");
  if (!started.ok) throw new Error("вылазка не началась");
  const rich: SaveData = { ...started.save, sortie: { ...started.sortie, stamina: 500, maxStamina: 500 } };
  const layout = siteLayout(rich.sites[zone]!);
  const actions: SortieAction[] = [];
  let state: { save: SaveData; sortie: Sortie } = { save: rich, sortie: rich.sortie! };
  let broken = 0;
  for (let cell = 0; cell < layout.w * layout.h && broken < layers; cell++) {
    for (;;) {
      const step = applySortieAction(state.save, state.sortie, { t: "dig", cell });
      if (!step.result.ok) break;
      state = { save: step.save, sortie: step.sortie };
      actions.push({ t: "dig", cell });
      if ("brokeLayer" in step.result && step.result.brokeLayer && ++broken >= layers) break;
    }
  }
  return { rich, actions, state };
}

describe("сито у раскопа на сервере", () => {
  it("просеянное по журналу уходит домой: вещи на склад, блёстки в кошелёк, строки в итогах", () => {
    const { rich, actions } = dig(sieveData.layers_per_fill);
    const done = finishSortie(rich, "sv1", [...actions, { t: "sift" }]);
    if (!done.ok) throw new Error("не закрылась");
    const roll = siftRoll("sv1", 0);
    expect(done.summary.shells).toBe(roll.shells);
    expect(done.save.currencies.shells).toBe(rich.currencies.shells + roll.shells);
    for (const it of roll.items) {
      expect(storageCount(done.save.storage, it.itemId)).toBeGreaterThanOrEqual(it.count);
      expect(done.summary.items.find((s) => s.itemId === it.itemId && s.fate === "carried")?.count).toBeGreaterThanOrEqual(it.count);
    }
    const again = finishSortie(done.save, "sv1", [...actions, { t: "sift" }]);
    if (!again.ok) throw new Error("повтор не принят");
    expect(again.save.currencies.shells).toBe(done.save.currencies.shells);
  });

  it("клиенту на слово не верим: просейка без полной порции не принимается, блёсток нет", () => {
    const { rich, actions } = dig(sieveData.layers_per_fill - 1);
    const done = finishSortie(rich, "sv1", [...actions, { t: "sift" }, { t: "sift" }]);
    if (!done.ok) throw new Error("не закрылась");
    expect(done.summary.shells).toBeUndefined();
    expect(done.save.currencies.shells).toBe(rich.currencies.shells);
  });

  it("полную, но не просеянную порцию Петрос просеивает сам по «Домой»", () => {
    const { rich, actions } = dig(sieveData.layers_per_fill);
    const done = finishSortie(rich, "sv1", actions);
    if (!done.ok) throw new Error("не закрылась");
    expect(done.summary.shells).toBe(sieveData.auto_sift_on_home ? siftRoll("sv1", 0).shells : undefined);
  });

  it("цвета примет будущих выпадений сита уходят клиенту вместе с вылазкой", () => {
    const { rich, state } = dig(1);
    expect(sieveOf(state.sortie).ground.length).toBe(1);
    const colors = stateColors(publicSave(rich));
    const glass = Array.from({ length: 12 }, (_, k) => siftRoll("sv1", k).items).flat().find((i) => i.traits?.tone !== undefined);
    if (glass) expect(Object.keys(colors).some((k) => k.endsWith(`:${glass.traits!.tone}`))).toBe(true);
  });
});
