import { describe, expect, it } from "vitest";
import { DAY, HOUR } from "./clock";
import { getItem, shopData } from "./data";
import { currentEnergy, travelEnergyParams } from "./energy";
import { storageCount } from "./inventory";
import { createNewSave, migrateSave, SAVE_VERSION, type SaveData } from "./save";
import { buyOffer, creditPurchase, getOffer, getProduct, offerLeft, offerVisible, productAvailable, productBonus } from "./shop";
import { tutorialStep } from "./tutorial";

const T0 = Date.UTC(2026, 6, 1, 10);
const rich = (pearls = 1000): SaveData => {
  const s = createNewSave(T0, "UTC");
  return { ...s, currencies: { ...s.currencies, pearls } };
};
const limited = () => shopData.offers.find((o) => o.daily !== undefined)!;

describe("магазин: данные", () => {
  it("товары не продают эксклюзивы и легендарки (GDD 13)", () => {
    for (const g of [...shopData.products, ...shopData.offers].map((x) => x.grant)) {
      for (const id of Object.keys(g.items ?? {})) {
        const it = getItem(id);
        expect(it.exclusive, id).toBeUndefined();
        expect(it.rarity, id).not.toBe("legendary");
      }
    }
  });

  it("пакеты крупнее не хуже мелких по цене за самоцвет", () => {
    const packs = shopData.products.filter((p) => !p.once && Object.keys(p.grant).length === 1).sort((a, b) => a.price_hint - b.price_hint);
    expect(packs.length).toBeGreaterThan(1);
    expect(productBonus(packs[0]!)).toBe(0);
    for (let i = 1; i < packs.length; i++) expect(productBonus(packs[i]!)).toBeGreaterThanOrEqual(productBonus(packs[i - 1]!));
  });
});

describe("магазин: покупка за самоцветы", () => {
  it("списывает самоцветы и выдаёт награду", () => {
    const offer = shopData.offers.find((o) => o.grant.items)!;
    const [itemId, n] = Object.entries(offer.grant.items!)[0]!;
    const r = buyOffer(rich(), offer.id, T0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.save.currencies.pearls).toBe(1000 - offer.cost);
    expect(storageCount(r.save.storage, itemId)).toBe(n);
    expect(r.save.discovered).toContain(itemId);
  });

  it("энергия путешествий может уйти сверх максимума", () => {
    const offer = shopData.offers.find((o) => !o.tutorial && o.grant.travel_energy)!;
    const r = buyOffer(rich(), offer.id, T0);
    if (!r.ok) throw new Error(r.error);
    const p = travelEnergyParams({});
    expect(currentEnergy(r.save.travelEnergy, p, T0)).toBe(p.max + offer.grant.travel_energy!);
  });

  it("не хватает самоцветов — отказ, сохранение не меняется", () => {
    const offer = shopData.offers.find((o) => !o.tutorial)!;
    expect(buyOffer(rich(offer.cost - 1), offer.id, T0)).toEqual({ ok: false, error: "no_pearls" });
    expect(buyOffer(rich(), "nope", T0)).toEqual({ ok: false, error: "bad_request" });
  });

  it("дневной лимит: исчерпан до 06:00 следующего дня, потом снова доступен", () => {
    const offer = limited();
    let save = rich();
    for (let i = 0; i < offer.daily!; i++) {
      const r = buyOffer(save, offer.id, T0 + i);
      if (!r.ok) throw new Error(r.error);
      save = r.save;
    }
    expect(offerLeft(save, offer, T0)).toBe(0);
    expect(buyOffer(save, offer.id, T0 + HOUR)).toEqual({ ok: false, error: "shop_limit" });
    expect(offerLeft(save, offer, T0 + 19 * HOUR)).toBe(0);
    expect(offerLeft(save, offer, T0 + DAY)).toBe(offer.daily);
    expect(buyOffer(save, offer.id, T0 + DAY).ok).toBe(true);
  });

  it("предложение без лимита: null", () => {
    const free = shopData.offers.find((o) => o.daily === undefined && !o.once);
    if (free) expect(offerLeft(rich(), free, T0)).toBeNull();
  });
});

describe("магазин: зачисление оплаченного", () => {
  const starter = shopData.products.find((p) => p.once)!;

  it("начисляет награду и запоминает заказ; повтор того же заказа ничего не даёт", () => {
    const first = creditPurchase(rich(0), starter, "dev:1", T0);
    expect(first.granted).toBe(true);
    expect(first.save.currencies.pearls).toBe(starter.grant.pearls ?? 0);
    expect(productAvailable(first.save, starter)).toBe(false);
    const again = creditPurchase(first.save, starter, "dev:1", T0 + 1);
    expect(again.granted).toBe(false);
    expect(again.save).toBe(first.save);
  });

  it("оплаченный разовый набор зачисляется и второй раз (другим заказом): деньги заплачены", () => {
    const first = creditPurchase(rich(0), starter, "dev:1", T0).save;
    const second = creditPurchase(first, starter, "dev:2", T0 + 1);
    expect(second.granted).toBe(true);
    expect(second.save.currencies.pearls).toBe(2 * (starter.grant.pearls ?? 0));
    expect(second.save.shop.once.filter((id) => id === starter.id)).toHaveLength(1);
  });

  it("поиск по id", () => {
    expect(getProduct(starter.id)).toBe(starter);
    expect(getOffer(shopData.offers[0]!.id)).toBe(shopData.offers[0]);
  });

  it("миграция с v21 добавляет пустой магазин", () => {
    const { shop: _s, ...v21 } = { ...createNewSave(T0, "UTC"), version: 21 };
    const migrated = migrateSave(v21);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.shop).toEqual({ day: "", bought: {}, once: [], orders: [] });
  });
});

describe("магазин: подарок обучения", () => {
  const gift = () => shopData.offers.find((o) => o.tutorial)!;
  const atStep = (step: "l1" | "gift" | "done"): SaveData => ({ ...createNewSave(T0, "UTC"), tutorial: { step } });

  it("виден и покупается только на шаге gift, бесплатно, один раз", () => {
    const g = gift();
    expect(g.cost).toBe(0);
    expect(offerVisible(atStep("l1"), g)).toBe(false);
    expect(offerVisible(atStep("done"), g)).toBe(false);
    expect(offerVisible(atStep("gift"), g)).toBe(true);
    expect(buyOffer(atStep("l1"), g.id, T0)).toEqual({ ok: false, error: "shop_limit" });
    expect(buyOffer(atStep("done"), g.id, T0)).toEqual({ ok: false, error: "shop_limit" });
    const r = buyOffer(atStep("gift"), g.id, T0);
    if (!r.ok) throw new Error(r.error);
    expect(tutorialStep(r.save)).toBe("done");
    expect(currentEnergy(r.save.travelEnergy, travelEnergyParams({}), T0)).toBe(travelEnergyParams({}).max + 3);
    expect(r.save.currencies.pearls).toBe(0);
    expect(buyOffer({ ...r.save, tutorial: { step: "gift" } }, g.id, T0)).toEqual({ ok: false, error: "shop_limit" });
  });

  it("подарок возвращает столько энергии, сколько стоят три обучающие вылазки", () => {
    expect(gift().grant.travel_energy).toBe(3);
  });
});
