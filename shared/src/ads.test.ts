import { describe, expect, it } from "vitest";
import { adBlock, adDailyList, adTarget, applyAd, dailyLeft, supplyAdItems, supplyTaken, watchedToday, ADS_SEEN_MAX, type AdTarget } from "./ads";
import { DAY } from "./clock";
import { getItem, shopData } from "./data";
import { currentEnergy, travelEnergyParams } from "./energy";
import { createNewSave, migrateSave, SAVE_VERSION, type SaveData } from "./save";
import type { Sortie } from "./sortie";
import { emptyGear } from "./gear";
import { STAMINA_SUPPLY_STATS, supplyStaminaGain } from "./supplies";

const T0 = Date.UTC(2026, 6, 1, 10);
const sortie: Sortie = { id: "s1", zoneId: "surf_line", siteId: "x", stamina: 10, maxStamina: 25, hints: 0, gear: emptyGear(), found: [] };
const onSortie = (): SaveData => ({ ...createNewSave(T0, "UTC"), sortie });
const daily = (id: string): AdTarget => ({ kind: "daily", id });
const supply = (itemId: string): AdTarget => ({ kind: "supply", itemId });

describe("реклама: данные", () => {
  it("места лежат в разделах магазина, расходники есть среди предметов", () => {
    const sections = new Set(shopData.sections.map((s) => s.id));
    for (const d of adDailyList()) expect(sections.has(d.section), d.id).toBe(true);
    for (const id of supplyAdItems()) expect(getItem(id).category).toBe("consumable");
  });

  it("цель из запроса: только известные места и расходники", () => {
    expect(adTarget("pearls")).toEqual({ kind: "daily", id: "pearls" });
    expect(adTarget("pearls", "con_soda")).toBeNull();
    expect(adTarget("nope")).toBeNull();
    expect(adTarget("supply")).toBeNull();
    expect(adTarget("supply", "con_lucky_shell")).toBeNull();
    expect(adTarget("supply", supplyAdItems()[0])).toEqual({ kind: "supply", itemId: supplyAdItems()[0] });
  });
});

describe("реклама: места с суточным лимитом", () => {
  it("засчитывает просмотр, выдаёт награду и копит счётчик до лимита", () => {
    const def = adDailyList()[0]!;
    let save = createNewSave(T0, "UTC");
    for (let i = 1; i <= def.limit; i++) {
      const r = applyAd(save, daily(def.id), T0, `dev:${i}`);
      expect(r.ok).toBe(true);
      if (r.ok) save = r.save;
      expect(watchedToday(save, def.id, T0)).toBe(i);
    }
    expect(dailyLeft(save, def, T0)).toBe(0);
    expect(save.currencies.pearls + save.currencies.shells).toBeGreaterThan(0);
    const over = applyAd(save, daily(def.id), T0, "dev:over");
    expect(over).toEqual({ ok: false, error: "ad_limit" });
  });

  it("лимиты у каждого места свои: самоцветы 2, блёстки 2, энергия 3 (GDD 13)", () => {
    expect(Object.fromEntries(adDailyList().map((d) => [d.id, d.limit]))).toEqual({ pearls: 2, shells: 2, travel_energy: 3 });
  });

  it("награда: самоцветы, блёстки, энергия сверх максимума", () => {
    const base = createNewSave(T0, "UTC");
    const max = travelEnergyParams({}).max;
    const e = applyAd(base, daily("travel_energy"), T0, "dev:e");
    expect(e.ok && currentEnergy(e.save.travelEnergy, travelEnergyParams({}), T0)).toBe(max + getAdGrant("travel_energy").travel_energy!);
    const p = applyAd(base, daily("pearls"), T0, "dev:p");
    expect(p.ok && p.save.currencies.pearls).toBe(getAdGrant("pearls").pearls);
    const s = applyAd(base, daily("shells"), T0, "dev:s");
    expect(s.ok && s.save.currencies.shells).toBe(getAdGrant("shells").shells);
  });

  it("новый игровой день обнуляет счётчик", () => {
    const def = adDailyList()[0]!;
    let save = createNewSave(T0, "UTC");
    for (let i = 0; i < def.limit; i++) {
      const r = applyAd(save, daily(def.id), T0, `dev:${i}`);
      if (r.ok) save = r.save;
    }
    expect(dailyLeft(save, def, T0)).toBe(0);
    expect(dailyLeft(save, def, T0 + DAY)).toBe(def.limit);
    const next = applyAd(save, daily(def.id), T0 + DAY, "dev:next");
    expect(next.ok && watchedToday(next.save, def.id, T0 + DAY)).toBe(1);
  });

  it("тот же просмотр второй раз ничего не начисляет", () => {
    const first = applyAd(createNewSave(T0, "UTC"), daily("pearls"), T0, "dev:same");
    if (!first.ok) throw new Error("ожидали успех");
    const again = applyAd(first.save, daily("pearls"), T0, "dev:same");
    expect(again.ok && again.save).toBe(first.save);
    expect(again.ok && again.reward).toEqual({});
  });

  it("список просмотров не растёт без конца", () => {
    let save = createNewSave(T0, "UTC");
    for (let i = 0; i < ADS_SEEN_MAX + 20; i++) {
      save = { ...save, ads: { ...save.ads, day: "", watched: {} } };
      const r = applyAd(save, daily("pearls"), T0, `dev:${i}`);
      if (r.ok) save = r.save;
    }
    expect(save.ads.seen).toHaveLength(ADS_SEEN_MAX);
    expect(save.ads.seen.at(-1)).toBe(`dev:${ADS_SEEN_MAX + 19}`);
  });
});

describe("реклама: расходники на вылазке", () => {
  const stamina = () => supplyAdItems().find((id) => STAMINA_SUPPLY_STATS.includes(getItem(id).effect?.stat ?? ""))!;
  const tea = () => supplyAdItems().find((id) => getItem(id).effect?.stat === "travel_energy")!;

  it("без вылазки нельзя", () => {
    expect(adBlock(createNewSave(T0, "UTC"), supply(stamina()), T0)).toBe("no_sortie");
  });

  it("прибавляет силы вылазки сразу и к текущим, и к полной полоске", () => {
    const id = stamina();
    const value = supplyStaminaGain(getItem(id), sortie);
    expect(value).toBeGreaterThan(0);
    const r = applyAd(onSortie(), supply(id), T0, "dev:a");
    if (!r.ok) throw new Error("ожидали успех");
    expect(r.save.sortie!.stamina).toBe(10 + value);
    expect(r.save.sortie!.maxStamina).toBe(25 + value);
    expect(supplyTaken(r.save, id)).toBe(true);
    expect(r.reward).toEqual({ sortie_stamina: value });
  });

  it("один просмотр на вид за вылазку, другие виды независимы", () => {
    const id = stamina();
    const first = applyAd(onSortie(), supply(id), T0, "dev:a");
    if (!first.ok) throw new Error("ожидали успех");
    expect(applyAd(first.save, supply(id), T0, "dev:b")).toEqual({ ok: false, error: "ad_limit" });
    const other = supplyAdItems().find((x) => x !== id)!;
    expect(adBlock(first.save, supply(other), T0)).toBeNull();
  });

  it("новая вылазка снова даёт по одному просмотру", () => {
    const id = stamina();
    const first = applyAd(onSortie(), supply(id), T0, "dev:a");
    if (!first.ok) throw new Error("ожидали успех");
    const next: SaveData = { ...first.save, sortie: { ...sortie, id: "s2" } };
    expect(adBlock(next, supply(id), T0)).toBeNull();
  });

  it("чай прибавляет энергию путешествий, а не силы", () => {
    const id = tea();
    const r = applyAd(onSortie(), supply(id), T0, "dev:t");
    if (!r.ok) throw new Error("ожидали успех");
    expect(currentEnergy(r.save.travelEnergy, travelEnergyParams({}), T0)).toBe(travelEnergyParams({}).max + Number(getItem(id).effect!.value));
    expect(r.save.sortie!.stamina).toBe(10);
    expect(supplyTaken(r.save, id)).toBe(true);
  });

  it("расходники за рекламу не мешают суточным счётчикам", () => {
    const r = applyAd(onSortie(), supply(stamina()), T0, "dev:a");
    expect(r.ok && watchedToday(r.save, "pearls", T0)).toBe(0);
  });
});

describe("реклама: сохранение", () => {
  it("v22 мигрирует в текущую версию с пустыми просмотрами", () => {
    const old = { ...createNewSave(T0, "UTC"), version: 22 } as Partial<SaveData>;
    delete old.ads;
    const migrated = migrateSave(old);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.ads).toEqual({ day: "", watched: {}, seen: [] });
  });
});

function getAdGrant(id: string) {
  return adDailyList().find((d) => d.id === id)!.grant;
}
