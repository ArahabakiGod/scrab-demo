import { describe, expect, it } from "vitest";
import { sortieXp } from "./crab";
import { statBase, statValue, upgradesData } from "./data";
import { BASE_GROUND, createSiteState, tileState } from "./digsite";
import { currentEnergy, travelEnergyParams } from "./energy";
import { emptyGear } from "./gear";
import { friendshipGain } from "./merchants";
import {
  buyUpgrade, canLearnAnyPerk, getPerk, getTrack, learnPerk, perkPointsEarned, perkPointsFree, perkPointsSpent, perkResetCost, resetPerks, trackCost,
  trackLevel, trackStatAt, upgradeBlock,
} from "./progress";
import { createNewSave, migrateSave, type SaveData } from "./save";
import { hitRoll, replaySortie, siteLayout, sortieDig, type Sortie, type SortieAction } from "./sortie";

const T0 = 1_700_000_000_000;
const MIN = 60_000;

function player(patch: { level?: number; shells?: number; pearls?: number } = {}): SaveData {
  const save = createNewSave(T0, "UTC");
  return {
    ...save,
    crab: { ...save.crab, name: "Тест", level: patch.level ?? 1 },
    currencies: { shells: patch.shells ?? 0, pearls: patch.pearls ?? 0 },
  };
}

describe("улучшения за блёстки", () => {
  it("цена растёт с уровнем, круглая, на максимуме null", () => {
    const t = getTrack("stamina")!;
    const costs = Array.from({ length: t.max_level }, (_, l) => trackCost(t, l)!);
    expect(costs[0]).toBe(60);
    for (let i = 1; i < costs.length; i++) expect(costs[i]!).toBeGreaterThan(costs[i - 1]!);
    for (const c of costs) expect(c % 10).toBe(0);
    expect(trackCost(t, t.max_level)).toBeNull();
  });

  it("покупка списывает блёстки и поднимает стат", () => {
    const save = player({ shells: 1000 });
    const r = buyUpgrade(save, "stamina", T0);
    if (!r.ok) throw new Error(r.error);
    expect(r.cost).toBe(60);
    expect(r.save.currencies.shells).toBe(940);
    expect(trackLevel(r.save, "stamina")).toBe(1);
    expect(statValue("sortie_stamina", r.save)).toBe(statBase<number>("sortie_stamina") + 2);
  });

  it("отказы: не хватает блёсток, закрыто по уровню, максимум, неизвестный трек", () => {
    expect(buyUpgrade(player({ shells: 10 }), "stamina", T0)).toEqual({ ok: false, error: "no_shells" });
    expect(buyUpgrade(player({ shells: 99_999 }), "travel_max", T0)).toEqual({ ok: false, error: "upgrade_locked" });
    const t = getTrack("strike")!;
    const maxed = { ...player({ shells: 99_999 }), upgrades: { strike: t.max_level } };
    expect(upgradeBlock(maxed, t)).toBe("upgrade_max");
    expect(buyUpgrade(player({ shells: 99_999 }), "nope", T0)).toEqual({ ok: false, error: "bad_request" });
  });

  it("«Запас сил» поднимает максимум энергии путешествий, накопленное не теряется", () => {
    const save = { ...player({ level: 5, shells: 99_999 }), travelEnergy: { value: 2, updatedAt: T0 } };
    const base = travelEnergyParams(save);
    const now = T0 + 45 * MIN;
    const r = buyUpgrade(save, "travel_max", now);
    if (!r.ok) throw new Error(r.error);
    const p = travelEnergyParams(r.save);
    expect(p.max).toBe(base.max + 1);
    expect(currentEnergy(r.save.travelEnergy, p, now)).toBe(3);
    expect(currentEnergy(r.save.travelEnergy, p, now + 15 * MIN)).toBe(4);
  });

  it("«Отдых» ускоряет восстановление", () => {
    const t = getTrack("travel_regen")!;
    const at = (level: number) => travelEnergyParams({ upgrades: { travel_regen: level } }).regenMs;
    expect(at(t.max_level)).toBeLessThan(at(0));
    expect(trackStatAt({}, t, 2)).toBe(statBase<number>("travel_regen_minutes") + 2 * t.per_level!);
  });
});

describe("перки за очки уровня", () => {
  it("очки: по одному за каждый уровень после первого", () => {
    expect(perkPointsEarned(1)).toBe(0);
    expect(perkPointsEarned(10)).toBe(9 * upgradesData.perks.points.per_level);
    expect(perkPointsFree(player({ level: 4 }))).toBe(3);
  });

  it("ранг тратит очки и даёт прибавку к стату", () => {
    const r = learnPerk(player({ level: 4 }), "haggler", T0);
    if (!r.ok) throw new Error(r.error);
    expect(r.save.perks.ranks.haggler).toBe(1);
    expect(perkPointsSpent(r.save.perks)).toBe(getPerk("haggler")!.cost[0]);
    expect(statValue("sell_price_pct", r.save)).toBeCloseTo(getPerk("haggler")!.per_rank);
  });

  it("отказы: нет очков, закрыто по уровню, максимум", () => {
    expect(learnPerk(player({ level: 1 }), "haggler", T0)).toEqual({ ok: false, error: "upgrade_locked" });
    expect(learnPerk(player({ level: 10 }), "tailwind", T0)).toEqual({ ok: false, error: "upgrade_locked" });
    const p = getPerk("second_wind")!;
    let save = player({ level: p.requires_level });
    save = { ...save, perks: { ranks: { haggler: 3, curious: 3, merchant_friend: 2, keen_nose: 2 }, resets: 0 } };
    expect(perkPointsFree(save)).toBe(19 - 4 - 4 - 3 - 5);
    expect(learnPerk(save, "second_wind", T0)).toEqual({ ok: false, error: "no_perk_points" });
    expect(learnPerk(save, "haggler", T0)).toEqual({ ok: false, error: "upgrade_max" });
    expect(canLearnAnyPerk(save)).toBe(true);
  });

  it("сброс возвращает очки: первый бесплатно, дальше за самоцветы", () => {
    const base = { ...player({ level: 10, pearls: 0 }), perks: { ranks: { haggler: 2 }, resets: 0 } };
    expect(perkResetCost(base)).toBe(0);
    const first = resetPerks(base, T0);
    if (!first.ok) throw new Error(first.error);
    expect(first.save.perks).toEqual({ ranks: {}, resets: 1 });
    expect(perkPointsFree(first.save)).toBe(9);

    const again = { ...first.save, perks: { ranks: { curious: 1 }, resets: 1 } };
    expect(perkResetCost(again)).toBe(upgradesData.perks.reset.pearls);
    expect(resetPerks(again, T0)).toEqual({ ok: false, error: "no_pearls" });
    const paid = resetPerks({ ...again, currencies: { ...again.currencies, pearls: 100 } }, T0);
    if (!paid.ok) throw new Error(paid.error);
    expect(paid.save.currencies.pearls).toBe(100 - upgradesData.perks.reset.pearls);
    expect(resetPerks(first.save, T0)).toEqual({ ok: false, error: "perk_none" });
  });

  it("«Любознательность» прибавляет опыт за вылазку", () => {
    const input = { size: "small" as const, digs: 5, firstVisit: true, cleared: false, finds: [], known: [] };
    const plain = sortieXp(input);
    const bonus = sortieXp({ ...input, bonusPct: 0.1 });
    expect(plain.perk).toBeUndefined();
    expect(bonus.perk).toBe(Math.round(plain.total * 0.1));
    expect(bonus.total).toBe(plain.total + bonus.perk!);
  });

  it("«Душа компании» прибавляет очки дружбы", () => {
    const save = { ...player({ level: 10 }), perks: { ranks: { merchant_friend: 2 }, resets: 0 } };
    expect(friendshipGain(player(), 10)).toBe(10);
    expect(friendshipGain(save, 10)).toBe(15);
  });
});

describe("удары с прокачкой", () => {
  const start = (strike?: Sortie["strike"]) => {
    for (let n = 0; n < 200; n++) {
      const site = createSiteState("storm", "surf_line", `strike-${n}`, T0);
      const layout = siteLayout(site);
      const cell = layout.cells.findIndex((_, c) => {
        const g = tileState(layout, site, c);
        return g.ground !== null && g.ground !== BASE_GROUND && g.hardness >= 2;
      });
      if (cell < 0) continue;
      const save: SaveData = { ...createNewSave(T0, "UTC"), sites: { [site.id]: site } };
      const sortie: Sortie = { id: "s1", zoneId: "surf_line", siteId: site.id, stamina: 30, maxStamina: 30, hints: 0, gear: emptyGear(), found: [], ...(strike ? { strike } : {}) };
      return { save, sortie, cell };
    }
    throw new Error("нет места с твёрдой породой");
  };

  it("без прокачки ударов с шансом нет", () => {
    const { save, sortie, cell } = start();
    const step = sortieDig(save, sortie, cell);
    if (!step.result.ok) throw new Error(step.result.reason);
    expect(step.result.strong).toBeUndefined();
    expect(step.result.free).toBeUndefined();
    expect(step.sortie.stamina).toBe(29);
  });

  it("сильный удар снимает вдвое больше, лёгкая клешня не тратит силы", () => {
    const { save, sortie, cell } = start({ strong: 1, free: 1 });
    const before = tileState(siteLayout(save.sites[sortie.siteId]!), save.sites[sortie.siteId]!, cell);
    const step = sortieDig(save, sortie, cell);
    if (!step.result.ok) throw new Error(step.result.reason);
    expect(step.result.strong).toBe(true);
    expect(step.result.free).toBe(true);
    expect(step.result.cost).toBe(0);
    expect(step.sortie.stamina).toBe(30);
    expect(step.save.sites[sortie.siteId]!.hits[cell]).toBe(Math.min(before.hardness, 2));
  });

  it("бросок детерминирован: повтор журнала даёт то же, что игра по шагам", () => {
    const { save, sortie } = start({ strong: 0.4, free: 0.3 });
    const layout = siteLayout(save.sites[sortie.siteId]!);
    let state = { save, sortie };
    const actions: SortieAction[] = [];
    let strong = 0;
    let free = 0;
    for (let c = 0; c < layout.w * layout.h && state.sortie.stamina > 0; c++) {
      for (;;) {
        const step = sortieDig(state.save, state.sortie, c);
        if (!step.result.ok) break;
        if (step.result.strong) strong++;
        if (step.result.free) free++;
        state = { save: step.save, sortie: step.sortie };
        actions.push({ t: "dig", cell: c });
      }
    }
    expect(strong).toBeGreaterThan(0);
    expect(free).toBeGreaterThan(0);
    const replay = replaySortie(save, sortie, actions);
    expect(replay.applied).toBe(actions.length);
    expect(replay.save).toEqual(state.save);
    expect(replay.sortie).toEqual(state.sortie);
    expect(hitRoll(sortie, save.sites[sortie.siteId]!, 0)).toEqual(hitRoll(sortie, save.sites[sortie.siteId]!, 0));
  });
});

describe("миграция v28 → v29", () => {
  it("старое сохранение получает пустые перки и нулевые треки", () => {
    const { perks: _p, ...rest } = createNewSave(T0, "UTC");
    const v28 = { ...rest, version: 28, upgrades: { claws: 2 } };
    const save = migrateSave(v28);
    expect(save.perks).toEqual({ ranks: {}, resets: 0 });
    expect(save.upgrades).toEqual({});
  });
});
