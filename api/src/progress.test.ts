import { describe, expect, it } from "vitest";
import { ApiPaths, type ApiErrorBody, type StateResponse } from "@scrab/shared/api";
import { statBase, statValue } from "@scrab/shared/data";
import { currentEnergy, travelEnergyParams } from "@scrab/shared/energy";
import { getPerk } from "@scrab/shared/progress";
import type { SaveData } from "@scrab/shared/save";
import { applySortieAction, siteLayout, type SortieAction } from "@scrab/shared/sortie";
import {
  buyUpgradeLevel, finishSortie, learnPerkRank, newPlayer, resetPerkRanks, sellToMerchant, startSortie,
} from "./commands";
import { graduate, T0, testServer } from "./testing";

function player(patch: { level?: number; shells?: number; ranks?: Record<string, number>; upgrades?: Record<string, number> } = {}): SaveData {
  const save = graduate(newPlayer(T0, "UTC"), T0);
  return {
    ...save,
    crab: { ...save.crab, name: "Тест", level: patch.level ?? 1 },
    currencies: { ...save.currencies, shells: patch.shells ?? 0 },
    upgrades: patch.upgrades ?? {},
    perks: { ranks: patch.ranks ?? {}, resets: 0 },
  };
}

const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(`команда отказала: ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
};

const firstSite = (save: SaveData) => Object.keys(save.sites)[0]!;

function dig(save: SaveData) {
  let s = save;
  let sortie = save.sortie!;
  const actions: SortieAction[] = [];
  const layout = siteLayout(s.sites[sortie.siteId]!);
  for (let cell = 0; cell < layout.w * layout.h && sortie.stamina > 0; cell++) {
    for (;;) {
      const step = applySortieAction(s, sortie, { t: "dig", cell });
      if (!step.result.ok) break;
      ({ save: s, sortie } = step);
      actions.push({ t: "dig", cell });
    }
    const idx = layout.itemAt[cell]!;
    if (idx >= 0) {
      const step = applySortieAction(s, sortie, { t: "clean", item: idx, progress: 100 });
      if (step.result.ok) {
        ({ save: s, sortie } = step);
        actions.push({ t: "clean", item: idx, progress: 100 });
      }
    }
  }
  return actions;
}

describe("прокачка доезжает до вылазки", () => {
  it("«Выносливость» и «Второе дыхание» дают силы, «Зоркие глазки» — глазики", () => {
    const plain = must(startSortie(player(), firstSite(player()), T0, "s1"));
    const pumped = player({ level: 20, upgrades: { stamina: 3, sharp_eyes: 2 }, ranks: { second_wind: 1 } });
    const r = must(startSortie(pumped, firstSite(pumped), T0, "s1"));
    expect(r.sortie.maxStamina).toBe(plain.sortie.maxStamina + 3 * 2 + 10);
    expect(r.sortie.hints).toBe(statBase<number>("dig_hints") + 2);
  });

  it("шансы ударов фиксируются на старте, без прокачки их нет", () => {
    expect(must(startSortie(player(), firstSite(player()), T0, "s1")).sortie.strike).toBeUndefined();
    const pumped = player({ level: 10, upgrades: { strike: 2 }, ranks: { light_claw: 1 } });
    const r = must(startSortie(pumped, firstSite(pumped), T0, "s1"));
    expect(r.sortie.strike).toEqual({ strong: statValue("strong_hit_chance", pumped), free: statValue("free_hit_chance", pumped) });
  });

  it("«Чуткий нюх»: находки блестят с начала вылазки", () => {
    const base = player();
    const plain = must(startSortie(base, firstSite(base), T0, "s1"));
    const nose = player({ level: 10, ranks: { keen_nose: 2 } });
    const r = must(startSortie(nose, firstSite(nose), T0, "s1"));
    const shine = (s: SaveData) => s.sites[firstSite(s)]!.shine?.length ?? 0;
    expect(shine(r.save)).toBe(shine(plain.save) + 2);
  });

  it("«Попутный ветер» иногда не тратит энергию путешествий", () => {
    const save = player({ level: 20, ranks: { tailwind: 2 } });
    const params = travelEnergyParams(save);
    const full = currentEnergy(save.travelEnergy, params, T0);
    let free = 0;
    let paid = 0;
    for (let i = 0; i < 60; i++) {
      const r = must(startSortie(save, firstSite(save), T0, `trip-${i}`));
      const left = currentEnergy(r.save.travelEnergy, params, T0);
      if (r.sortie.freeTrip) {
        free++;
        expect(left).toBe(full);
      } else {
        paid++;
        expect(left).toBe(full - 1);
      }
    }
    expect(free).toBeGreaterThan(0);
    expect(paid).toBeGreaterThan(free);
  });

  it("«Любознательность» прибавляет опыт за вылазку", () => {
    const run = (save: SaveData) => {
      const started = must(startSortie(save, firstSite(save), T0, "s1"));
      return must(finishSortie(started.save, "s1", dig(started.save))).summary.xp!;
    };
    const plain = run(player({ level: 4 }));
    const curious = run(player({ level: 4, ranks: { curious: 2 } }));
    expect(curious.perk).toBe(Math.round(plain.total * 2 * getPerk("curious")!.per_rank));
    expect(curious.total).toBe(plain.total + curious.perk!);
  });
});

describe("прокачка доезжает до торговли", () => {
  it("«Торговая жилка» и «Душа компании»: больше блёсток и дружбы за ту же сделку", () => {
    const withNails = (s: SaveData): SaveData => ({ ...s, storage: [{ itemId: "rusty_nail", count: 20 }] });
    const plain = must(sellToMerchant(withNails(newPlayer(T0, "UTC")), T0, "turtle", "rusty_nail", 20));
    const perked = { ...withNails(newPlayer(T0, "UTC")), crab: { ...newPlayer(T0, "UTC").crab, level: 10 }, perks: { ranks: { haggler: 3, merchant_friend: 2 }, resets: 0 } };
    const r = must(sellToMerchant(perked, T0, "turtle", "rusty_nail", 20));
    expect(r.shells).toBeGreaterThan(plain.shells);
    expect(r.save.merchants.friendship.turtle!).toBeGreaterThan(plain.save.merchants.friendship.turtle ?? 0);
  });
});

describe("команды прокачки", () => {
  it("только дома: на вылазке ничего не купить и не сбросить", () => {
    const save = player({ level: 10, shells: 9999, ranks: { haggler: 1 } });
    const started = must(startSortie(save, firstSite(save), T0, "s1")).save;
    expect(buyUpgradeLevel(started, T0, "stamina")).toEqual({ ok: false, error: "sortie_active" });
    expect(learnPerkRank(started, T0, "curious")).toEqual({ ok: false, error: "sortie_active" });
    expect(resetPerkRanks(started, T0)).toEqual({ ok: false, error: "sortie_active" });
  });

  it("покупка и перк по HTTP, отказы с понятными кодами", async () => {
    const server = testServer();
    const d = server.device();
    await d.guest();
    expect((await d.call<ApiErrorBody>(ApiPaths.upgradeBuy, { trackId: "stamina" })).json).toEqual({ error: "no_shells" });
    expect((await d.call<ApiErrorBody>(ApiPaths.perkLearn, { perkId: "haggler" })).json).toEqual({ error: "upgrade_locked" });
    expect((await d.call<ApiErrorBody>(ApiPaths.perkReset, {})).json).toEqual({ error: "perk_none" });
    expect((await d.call(ApiPaths.upgradeBuy, { trackId: "stamina", extra: 1 })).status).toBe(400);

    await d.patch((s) => ({ ...s, crab: { ...s.crab, level: 3 }, currencies: { ...s.currencies, shells: 500 } }));
    const bought = await d.call<StateResponse>(ApiPaths.upgradeBuy, { trackId: "stamina" });
    expect(bought.status).toBe(200);
    expect(bought.json.save.upgrades).toEqual({ stamina: 1 });
    expect(bought.json.save.currencies.shells).toBe(440);

    const learned = await d.call<StateResponse>(ApiPaths.perkLearn, { perkId: "haggler" });
    expect(learned.json.save.perks.ranks).toEqual({ haggler: 1 });
    const reset = await d.call<StateResponse>(ApiPaths.perkReset, {});
    expect(reset.json.save.perks).toEqual({ ranks: {}, resets: 1 });
  });
});
