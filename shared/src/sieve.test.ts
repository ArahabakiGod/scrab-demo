import { describe, expect, it } from "vitest";
import { createSiteState } from "./digsite";
import { emptyGear } from "./gear";
import { createNewSave, type SaveData } from "./save";
import { sieveData, sieveFinish, sieveLook, sieveOf, sievePreview, sieveReady, siftRoll, sortieSift } from "./sieve";
import { applySortieAction, mergeSummaryItems, replaySortie, siteLayout, type Sortie, type SortieAction } from "./sortie";

const T0 = 1_000_000;
const PER = sieveData.layers_per_fill;

function start(): { save: SaveData; sortie: Sortie } {
  const site = createSiteState("storm", "surf_line", "sieve-test", T0);
  const save: SaveData = { ...createNewSave(T0, "UTC"), sites: { [site.id]: site } };
  const sortie: Sortie = { id: "sv1", zoneId: "surf_line", siteId: site.id, stamina: 500, maxStamina: 500, hints: 0, gear: emptyGear(), found: [] };
  return { save, sortie };
}

function digLayers(layers: number) {
  let { save, sortie } = start();
  const layout = siteLayout(save.sites[sortie.siteId]!);
  const actions: SortieAction[] = [];
  let broken = 0;
  for (let cell = 0; cell < layout.w * layout.h && broken < layers; cell++) {
    for (;;) {
      const step = applySortieAction(save, sortie, { t: "dig", cell });
      if (!step.result.ok) break;
      ({ save, sortie } = step);
      actions.push({ t: "dig", cell });
      if ("brokeLayer" in step.result && step.result.brokeLayer) broken++;
      if (broken >= layers) break;
    }
  }
  return { save, sortie, actions };
}

describe("сито у раскопа", () => {
  it("каждый пробитый слой ссыпается в сито своей породой, удары без пробоя ничего не добавляют", () => {
    const { sortie } = digLayers(3);
    expect(sieveOf(sortie).ground.length).toBe(3);
    const look = sieveLook(sortie);
    expect(look.fill).toBeCloseTo(3 / PER);
    expect(look.mix.reduce((n, m) => n + m.share, 0)).toBeCloseTo(1);
  });

  it("доли пород в сите как доли пробитых слоёв: 8 песка и 2 глины это 80% и 20%", () => {
    const { sortie } = start();
    const s: Sortie = { ...sortie, sieve: { ground: [...Array(8).fill("sand"), "clay", "clay"], sifts: 0, items: [], shells: 0 } };
    const look = sieveLook(s);
    expect(look.fill).toBe(1);
    expect(look.mix).toEqual([{ ground: "sand", share: 0.8 }, { ground: "clay", share: 0.2 }]);
  });

  it("неполное сито не просеять", () => {
    const { save, sortie } = digLayers(PER - 1);
    expect(sieveReady(sortie)).toBe(0);
    expect(sortieSift(save, sortie).result).toEqual({ ok: false, reason: "bad_action" });
  });

  it("полная порция просеивается бесплатно по энергии, выпавшее копится в сите, лишняя земля остаётся", () => {
    const { save, sortie } = digLayers(PER + 2);
    expect(sieveReady(sortie)).toBe(1);
    const step = sortieSift(save, sortie);
    if (!step.result.ok) throw new Error("не просеялось");
    expect(step.sortie.stamina).toBe(sortie.stamina);
    expect(step.result.ground.length).toBe(PER);
    const after = sieveOf(step.sortie);
    expect(after.ground.length).toBe(2);
    expect(after.sifts).toBe(1);
    expect(after.items.reduce((n, i) => n + i.count, 0)).toBeGreaterThan(0);
    expect(after.shells).toBeGreaterThanOrEqual(sieveData.shells[0]);
    for (const it of after.items) expect(step.save.discovered).toContain(it.itemId);
  });

  it("бросок детерминирован и зависит от вылазки и номера просейки", () => {
    expect(siftRoll("a", 0)).toEqual(siftRoll("a", 0));
    const rolls = Array.from({ length: 20 }, (_, k) => JSON.stringify(siftRoll("a", k)));
    expect(new Set(rolls).size).toBeGreaterThan(1);
    for (let k = 0; k < 200; k++) {
      const r = siftRoll(`s${k}`, 0);
      expect(r.shells).toBeGreaterThanOrEqual(sieveData.shells[0]);
      expect(r.shells).toBeLessThanOrEqual(sieveData.shells[1]);
      for (const it of r.items) expect(sieveData.loot.map((l) => l.item)).toContain(it.itemId);
    }
  });

  it("сервер при повторе журнала приходит к тому же ситу, а просейку без земли не принимает", () => {
    const played = digLayers(PER);
    const { save, sortie } = start();
    const honest = replaySortie(save, sortie, [...played.actions, { t: "sift" }]);
    expect(honest.applied).toBe(played.actions.length + 1);
    expect(sieveOf(honest.sortie).items).toEqual(siftRoll(sortie.id, 0).items);
    const forged = replaySortie(save, sortie, [...played.actions, { t: "sift" }, { t: "sift" }]);
    expect(forged.applied).toBe(played.actions.length + 1);
    expect(sieveOf(forged.sortie).sifts).toBe(1);
  });

  it("«Домой»: непросеянная порция не уходит домой, если Петрос её не просеивает сам (auto_sift_on_home)", () => {
    if (sieveData.auto_sift_on_home) return;
    const { save, sortie } = digLayers(PER);
    const r = sieveFinish(save, sortie);
    expect(r.shells).toBe(0);
    expect(r.items).toEqual([]);
    expect(r.save.currencies.shells).toBe(save.currencies.shells);
  });

  it("«Домой»: вещи сита на склад, блёстки в кошелёк, полную порцию Петрос просеивает сам", () => {
    if (!sieveData.auto_sift_on_home) return;
    const { save, sortie } = digLayers(PER);
    const before = save.currencies.shells;
    const r = sieveFinish(save, sortie);
    const roll = siftRoll(sortie.id, 0);
    expect(r.shells).toBe(roll.shells);
    expect(r.save.currencies.shells).toBe(before + roll.shells);
    const total = roll.items.reduce((n, i) => n + i.count, 0);
    expect(r.items.reduce((n, i) => n + i.count, 0)).toBe(total);
    expect(r.items.every((i) => i.fate === "carried")).toBe(true);
    expect(r.items.every((i) => i.sieved === i.count)).toBe(true);
    expect(r.save.storage.reduce((n, i) => n + i.count, 0)).toBe(save.storage.reduce((n, i) => n + i.count, 0) + total);
  });

  it("просеянное в итогах помечено: sieved равно числу штук, сложение строк суммирует пометку", () => {
    const { save, sortie } = digLayers(PER);
    const sifted = sortieSift(save, sortie);
    if (!sifted.result.ok) throw new Error("не просеялось");
    const r = sieveFinish(sifted.save, sifted.sortie);
    expect(r.items.length).toBeGreaterThan(0);
    expect(r.items.every((i) => i.fate === "carried" && i.sieved === i.count)).toBe(true);
    const merged = mergeSummaryItems([{ itemId: r.items[0]!.itemId, count: 2, fate: "carried" }, ...r.items]);
    const row = merged.find((i) => i.itemId === r.items[0]!.itemId)!;
    expect(row.count).toBe(2 + r.items[0]!.count);
    expect(row.sieved).toBe(r.items[0]!.count);
  });

  it("пустое сито домой ничего не несёт", () => {
    const { save, sortie } = start();
    const r = sieveFinish(save, sortie);
    expect(r.items).toEqual([]);
    expect(r.save).toBe(save);
  });

  it("предпросмотр покрывает именно то, что выпадет", () => {
    const preview = sievePreview("p", 3);
    const total = [0, 1, 2].reduce((n, k) => n + siftRoll("p", k).items.reduce((m, i) => m + i.count, 0), 0);
    expect(preview.reduce((n, i) => n + i.count, 0)).toBe(total);
  });
});
