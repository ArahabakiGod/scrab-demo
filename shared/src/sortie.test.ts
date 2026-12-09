import { describe, expect, it } from "vitest";
import { BASE_GROUND, CLEAN_DONE, createSiteState, generateLayout, LAYOUT_GEN, hitsToLayer, isDusty, remainingCount, type SiteLayout, type SiteState } from "./digsite";
import { emptyGear } from "./gear";
import { addToStorage } from "./inventory";
import { createNewSave, type SaveData } from "./save";
import {
  applySortieAction, foundTotals, mergeSummaryItems, replaySortie, returnHome, siteLayout, sortieClean, sortieDig, type Sortie, type SortieAction,
} from "./sortie";

const T0 = 1_000_000;

function openAllSite(layout: SiteLayout, seed: string, eventId = "storm"): SiteState {
  const site = createSiteState(eventId, "surf_line", seed, T0);
  const clean = Object.fromEntries(layout.items.map((_, i) => [i, CLEAN_DONE]));
  return { ...site, hits: layout.cells.map((_, c) => hitsToLayer(layout, c, layout.layers)), clean };
}

describe("возвращение домой", () => {
  const layout = generateLayout("storm", "sortie-test", LAYOUT_GEN);
  const found = layout.items.map((_, i) => i);

  it("уносит всё расчищенное за вылазку без лимита, на складе оказывается всё", () => {
    const site = openAllSite(layout, "sortie-test");
    const r = returnHome(layout, site, found, []);
    const allTotal = layout.items.reduce((s, it) => s + it.count, 0);
    expect(r.items.every((i) => i.fate === "carried")).toBe(true);
    expect(r.items.reduce((s, i) => s + i.count, 0)).toBe(allTotal);
    expect(r.carried.reduce((s, c) => s + c.count, 0)).toBe(allTotal);
    expect(r.storage.reduce((s, c) => s + c.count, 0)).toBe(allTotal);
    layout.items.forEach((_, idx) => expect(remainingCount(r.site, layout, idx)).toBe(0));
  });

  it("ничего не расчищено: ничего не унесено", () => {
    const site = openAllSite(layout, "sortie-test");
    const r = returnHome(layout, site, [], []);
    expect(r.carried).toEqual([]);
    expect(r.items).toEqual([]);
    expect(r.site.carried).toEqual({});
  });

  it("повторное «Домой» с тем же найденным ничего не добавляет: унесённое второй раз не уносится", () => {
    const site = openAllSite(layout, "sortie-test");
    const first = returnHome(layout, site, found, []);
    const again = returnHome(layout, first.site, found, first.storage);
    expect(again.carried).toEqual([]);
    expect(again.storage).toEqual(first.storage);
  });

  it("одинаковые предметы собираются в одну строку итогов: крышечки 8 и крышечки 10 это «Крышечки 18»", () => {
    let seed = "";
    let dup: { itemId: string; idxs: number[] } | null = null;
    for (let s = 0; !dup && s < 300; s++) {
      const l = generateLayout("storm", `dup${s}`, LAYOUT_GEN);
      const byItem = new Map<string, number[]>();
      l.items.forEach((it, i) => byItem.set(it.itemId, [...(byItem.get(it.itemId) ?? []), i]));
      const found2 = [...byItem].find(([, idxs]) => idxs.length >= 2);
      if (found2) {
        seed = `dup${s}`;
        dup = { itemId: found2[0], idxs: found2[1] };
      }
    }
    if (!dup) throw new Error("нет места с повторяющимся предметом");
    const l = generateLayout("storm", seed, LAYOUT_GEN);
    const site = openAllSite(l, seed);
    const total = dup.idxs.reduce((n, i) => n + remainingCount(site, l, i), 0);

    const pieces = foundTotals(l, site, dup.idxs);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]).toMatchObject({ itemId: dup.itemId, count: total });

    const r = returnHome(l, site, dup.idxs, []);
    expect(r.items).toEqual([{ itemId: dup.itemId, count: total, fate: "carried" }]);
    expect(mergeSummaryItems([{ itemId: "cork", count: 8, fate: "carried" }, { itemId: "cork", count: 10, fate: "carried" }, { itemId: "cork", count: 2, fate: "left" }])).toEqual([
      { itemId: "cork", count: 18, fate: "carried" },
      { itemId: "cork", count: 2, fate: "left" },
    ]);
  });

  it("склад объединяет одинаковые предметы", () => {
    expect(addToStorage([{ itemId: "cork", count: 2 }], [{ itemId: "cork", count: 3 }, { itemId: "pearl", count: 1 }])).toEqual([
      { itemId: "cork", count: 5 },
      { itemId: "pearl", count: 1 },
    ]);
  });
});

describe("журнал вылазки", () => {
  const start = (eventId = "storm", seed = "journal-test") => {
    const site = createSiteState(eventId, "surf_line", seed, T0);
    const save: SaveData = { ...createNewSave(T0, "UTC"), sites: { [site.id]: site } };
    const sortie: Sortie = {
      id: "s1", zoneId: "surf_line", siteId: site.id, stamina: 25, maxStamina: 25, hints: 1, gear: emptyGear(), found: [],
    };
    return { save, sortie };
  };

  const playHonestly = () => {
    let { save, sortie } = start();
    const actions: SortieAction[] = [];
    const run = (action: SortieAction) => {
      const step = applySortieAction(save, sortie, action);
      if (!step.result.ok) return false;
      ({ save, sortie } = step);
      actions.push(action);
      return true;
    };
    run({ t: "hint" });
    const layout = siteLayout(save.sites[sortie.siteId]!);
    const rock = layout.cells.findIndex((c) => c.ground[0] !== BASE_GROUND);
    const first = [rock, ...layout.items.find((it) => it.layer === 1)!.cells];
    const order = [...new Set([...first, ...Array.from({ length: layout.w * layout.h }, (_, c) => c)])];
    for (const cell of order) {
      if (sortie.stamina <= 0) break;
      while (run({ t: "dig", cell }));
      const idx = layout.itemAt[cell]!;
      if (idx >= 0) {
        run({ t: "clean", item: idx, progress: 40 });
        run({ t: "clean", item: idx, progress: CLEAN_DONE });
      }
    }
    return { save, sortie, actions };
  };

  it("повтор журнала даёт то же состояние, что и игра по шагам", () => {
    const played = playHonestly();
    expect(played.actions.length).toBeGreaterThan(10);
    const { save, sortie } = start();
    const replay = replaySortie(save, sortie, played.actions);
    expect(replay.applied).toBe(played.actions.length);
    expect(replay.sortie).toEqual(played.sortie);
    expect(replay.save).toEqual(played.save);
  });

  it("находки и породы из журнала попадают в дневник, пробитые слои растят статистику пород", () => {
    const played = playHonestly();
    expect(played.sortie.found.length).toBeGreaterThan(0);
    expect(played.save.journal.ground.length).toBeGreaterThan(0);
    const cleared = Object.values(played.save.journal.cleared).reduce((n, c) => n + c, 0);
    expect(cleared).toBeGreaterThan(0);
    const layout = siteLayout(played.save.sites[played.sortie.siteId]!);
    for (const idx of played.sortie.found) expect(played.save.discovered).toContain(layout.items[idx]!.itemId);
  });

  it("лишние удары сверх сил не проходят, дальше журнал не читается", () => {
    const { save, sortie } = start();
    const digs: SortieAction[] = Array.from({ length: 40 }, () => ({ t: "dig", cell: 0 }));
    const tired = { ...sortie, stamina: 3 };
    const replay = replaySortie(save, tired, [...digs, { t: "clean", item: 0, progress: 100 }]);
    expect(replay.applied).toBeLessThanOrEqual(3);
    expect(replay.sortie.stamina).toBeGreaterThanOrEqual(0);
  });

  const digUp = (idx: number) => {
    let { save, sortie } = start();
    const layout = siteLayout(save.sites[sortie.siteId]!);
    for (const cell of layout.items[idx]!.cells) {
      for (;;) {
        const step = sortieDig(save, sortie, cell);
        if (!step.result.ok) break;
        ({ save, sortie } = step);
      }
    }
    return { save, sortie: { ...sortie, stamina: 99 }, layout };
  };

  it("откопанный предмет остаётся в пыли: в «Найденное» он попадает только после расчистки, бесплатно по энергии", () => {
    const idx = generateLayout("storm", "journal-test", LAYOUT_GEN).items.findIndex((it) => it.layer === 1);
    const { save, sortie, layout } = digUp(idx);
    expect(isDusty(layout, save.sites[sortie.siteId]!, idx)).toBe(true);
    expect(sortie.found).not.toContain(idx);

    let state = { save, sortie };
    for (const progress of [25, 70]) {
      const step = sortieClean(state.save, state.sortie, idx, progress);
      if (!step.result.ok) throw new Error(step.result.reason);
      expect(step.sortie.stamina).toBe(state.sortie.stamina);
      state = { save: step.save, sortie: step.sortie };
      expect(state.sortie.found).not.toContain(idx);
    }
    const done = sortieClean(state.save, state.sortie, idx, CLEAN_DONE);
    if (!done.result.ok) throw new Error(done.result.reason);
    expect(done.sortie.found).toContain(idx);
    expect(done.save.discovered).toContain(layout.items[idx]!.itemId);
    expect(sortieClean(done.save, done.sortie, idx, CLEAN_DONE).result).toEqual({ ok: false, reason: "not_dusty" });
  });

  it("расчистку не пропустить: неоткопанное расчистить нельзя", () => {
    const { save, sortie } = start();
    expect(sortieClean(save, sortie, 0, 100).result).toEqual({ ok: false, reason: "not_dusty" });
    expect(sortieClean(save, sortie, -3, 50).result).toEqual({ ok: false, reason: "not_dusty" });
  });

  it("копать мимо поля нельзя", () => {
    const { save, sortie } = start();
    expect(sortieDig(save, sortie, -1).result).toEqual({ ok: false, reason: "bad_action" });
    expect(sortieDig(save, sortie, 10_000).result).toEqual({ ok: false, reason: "bad_action" });
  });

  it("вылазка не относится к новому месту в той же зоне", () => {
    const { save, sortie } = start();
    const other = createSiteState("high_tide", "surf_line", "other", T0 + 1);
    const moved = { ...save, sites: { [other.id]: other } };
    expect(sortieDig(moved, sortie, 0).result).toEqual({ ok: false, reason: "no_site" });
  });
});
