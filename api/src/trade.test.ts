import { DAY } from "@scrab/shared/clock";
import { getItem, merchantsData } from "@scrab/shared/data";
import { friendshipLevel, friendshipOf, friendshipRewardsDue, giftLevel, giftOfDay, ordersOfDay, quoteBuy, quoteSale, stockOfDay } from "@scrab/shared/merchants";
import type { SaveData } from "@scrab/shared/save";
import { ApiPaths, type ApiErrorBody, type TradeResponse } from "@scrab/shared/api";
import { describe, expect, it } from "vitest";
import { buyFromMerchant, claimFriendshipRewards, claimMerchantGift, newPlayer, sellToMerchant } from "./commands";

const merchantsRules = () => merchantsData.rules;
import { T0, testServer } from "./testing";
import { catchUp } from "./world";

const MERCHANT = "turtle";

function player(items: Record<string, number> = {}, shells = 0): SaveData {
  const save = newPlayer(T0, "UTC");
  return {
    ...save,
    currencies: { ...save.currencies, shells },
    storage: Object.entries(items).map(([itemId, count]) => ({ itemId, count })),
  };
}

const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(`команда отказала: ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
};

describe("продажа торговцу", () => {
  it("платит по цене из quoteSale, забирает предметы со склада, записывает сделку", () => {
    const save = player({ rusty_nail: 5 });
    const quote = quoteSale(save, MERCHANT, "rusty_nail", 3, T0);
    const r = must(sellToMerchant(save, T0, MERCHANT, "rusty_nail", 3));
    expect(r.shells).toBe(quote.total);
    expect(r.save.currencies.shells).toBe(quote.total);
    expect(r.save.storage).toEqual([{ itemId: "rusty_nail", count: 2 }]);
    expect(r.save.merchants.trade.byMerchant[MERCHANT]!.sold).toEqual({ rusty_nail: 3 });
  });

  it("вторая партия дешевле за счёт насыщения", () => {
    const first = must(sellToMerchant(player({ rusty_nail: 6 }), T0, MERCHANT, "rusty_nail", 3));
    const second = must(sellToMerchant(first.save, T0, MERCHANT, "rusty_nail", 3));
    expect(second.shells).toBeLessThan(first.shells);
  });

  it("заказ дня: первая штука дороже и закрывает заказ, повторно он не платит", () => {
    const save = player({});
    const wanted = ordersOfDay(save, MERCHANT, T0)[0]!;
    const withItem = { ...save, storage: [{ itemId: wanted, count: 3 }] };
    const r = must(sellToMerchant(withItem, T0, MERCHANT, wanted, 1));
    expect(r.order).toBe(true);
    expect(r.save.merchants.trade.byMerchant[MERCHANT]!.done).toEqual([wanted]);
    const again = must(sellToMerchant(r.save, T0, MERCHANT, wanted, 1));
    expect(again.order).toBe(false);
    expect(again.shells).toBeLessThan(r.shells);
  });

  it("дружба растёт от оборота и заказа, торговец попадает в дневник", () => {
    const save = player({});
    const wanted = ordersOfDay(save, MERCHANT, T0)[0]!;
    const r = must(sellToMerchant({ ...save, storage: [{ itemId: wanted, count: 1 }] }, T0, MERCHANT, wanted, 1));
    expect(friendshipOf(r.save, MERCHANT)).toBeGreaterThanOrEqual(15);
    expect(r.save.journal.npc).toContain(MERCHANT);
  });

  it("отказы: нет предмета, надетое, эксклюзив, не тот торговец, вылазка, мусор в запросе", () => {
    const save = player({ rusty_nail: 1, upg_spoon_shovel: 1 });
    expect(sellToMerchant(save, T0, MERCHANT, "rusty_nail", 2)).toEqual({ ok: false, error: "not_enough" });
    expect(sellToMerchant(save, T0, MERCHANT, "cork", 1)).toEqual({ ok: false, error: "not_enough" });
    const worn = { ...save, gear: { slots: ["upg_spoon_shovel"] } };
    expect(sellToMerchant(worn, T0, MERCHANT, "upg_spoon_shovel", 1)).toEqual({ ok: false, error: "not_enough" });
    expect(sellToMerchant(save, T0, "gull", "rusty_nail", 1)).toEqual({ ok: false, error: "merchant_gone" });
    expect(sellToMerchant(save, T0, MERCHANT, "rusty_nail", 0)).toEqual({ ok: false, error: "bad_request" });
    expect(sellToMerchant(save, T0, MERCHANT, "rusty_nail", 1.5)).toEqual({ ok: false, error: "bad_request" });
    expect(sellToMerchant(save, T0, MERCHANT, "no_such_item", 1)).toEqual({ ok: false, error: "bad_request" });
    const exclusive = getItem("cos_captain_hat");
    if (exclusive.exclusive) {
      expect(sellToMerchant({ ...save, storage: [{ itemId: exclusive.id, count: 1 }] }, T0, MERCHANT, exclusive.id, 1)).toEqual({ ok: false, error: "not_for_sale" });
    }
    const zone = Object.keys(save.sites)[0]!;
    expect(sellToMerchant({ ...save, sortie: { id: "s", zoneId: zone } as SaveData["sortie"] }, T0, MERCHANT, "rusty_nail", 1)).toEqual({ ok: false, error: "sortie_active" });
  });

  it("на следующий день торговец другой, прошлый уже не берёт", () => {
    const save = catchUp(player({ rusty_nail: 2 }), T0 + DAY);
    expect(sellToMerchant(save, T0 + DAY, MERCHANT, "rusty_nail", 1)).toEqual({ ok: false, error: "merchant_gone" });
  });
});

describe("покупка у торговца", () => {
  const stock = (save: SaveData) => stockOfDay(save, MERCHANT, T0)[0]!;

  it("списывает ракушки по quoteBuy, кладёт на склад, уменьшает остаток", () => {
    const save = player({}, 10_000);
    const { itemId, copies } = stock(save);
    const price = quoteBuy(save, MERCHANT, itemId);
    const r = must(buyFromMerchant(save, T0, MERCHANT, itemId, 2));
    expect(r.shells).toBe(price * 2);
    expect(r.save.currencies.shells).toBe(10_000 - price * 2);
    expect(r.save.storage).toEqual([{ itemId, count: 2 }]);
    expect(r.save.merchants.trade.byMerchant[MERCHANT]!.bought).toEqual({ [itemId]: 2 });
    expect(r.save.journal.npc).toContain(MERCHANT);
    const rest = copies - 2;
    expect(buyFromMerchant(r.save, T0, MERCHANT, itemId, rest + 1)).toEqual({ ok: false, error: "sold_out" });
    expect(buyFromMerchant(r.save, T0, MERCHANT, itemId, Math.max(rest, 1))).toMatchObject({ ok: rest >= 1 });
  });

  it("отказы: не хватает ракушек, товара нет в ассортименте, не тот торговец", () => {
    const save = player({}, 0);
    const { itemId } = stock(save);
    expect(buyFromMerchant(save, T0, MERCHANT, itemId, 1)).toEqual({ ok: false, error: "no_shells" });
    const rich = player({}, 99_999);
    expect(buyFromMerchant(rich, T0, MERCHANT, "upg_crowbar", 1)).toEqual({ ok: false, error: "sold_out" });
    expect(buyFromMerchant(rich, T0, "gull", itemId, 1)).toEqual({ ok: false, error: "merchant_gone" });
  });

  it("скидка дружбы удешевляет покупку, а купленное тем же днём торговцу не продать", () => {
    const base = player({}, 10_000);
    const { itemId } = stock(base);
    const friends = { ...base, merchants: { ...base.merchants, friendship: { [MERCHANT]: 5000 } } };
    expect(friendshipLevel(friendshipOf(friends, MERCHANT))).toBe(5);
    expect(quoteBuy(friends, MERCHANT, itemId)).toBeLessThanOrEqual(quoteBuy(base, MERCHANT, itemId));
    const bought = must(buyFromMerchant(base, T0, MERCHANT, itemId, 1));
    expect(sellToMerchant(bought.save, T0, MERCHANT, itemId, 1)).toEqual({ ok: false, error: "not_for_sale" });
  });
});

describe("торговля по HTTP", () => {
  it("покупка и продажа проходят через маршруты и пишутся в сохранение", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    await d.patch((s) => ({ ...s, currencies: { ...s.currencies, shells: 1000 } }));
    const itemId = stockOfDay(await d.save(), MERCHANT, T0)[0]!.itemId;

    const bought = await d.call<TradeResponse>(ApiPaths.merchantBuy, { merchantId: MERCHANT, itemId, count: 1 });
    expect(bought.status).toBe(200);
    expect(bought.json.save.storage).toEqual([{ itemId, count: 1 }]);
    expect(bought.json.save.currencies.shells).toBe(1000 - bought.json.shells);

    const refused = await d.call<ApiErrorBody>(ApiPaths.merchantSell, { merchantId: MERCHANT, itemId, count: 1 });
    expect(refused).toEqual({ status: 409, json: { error: "not_for_sale" } });

    await d.patch((s) => ({ ...s, storage: [...s.storage, { itemId: "rusty_nail", count: 2 }] }));
    const sold = await d.call<TradeResponse>(ApiPaths.merchantSell, { merchantId: MERCHANT, itemId: "rusty_nail", count: 2 });
    expect(sold.status).toBe(200);
    expect(sold.json.shells).toBeGreaterThan(0);
    expect((await d.save()).currencies.shells).toBe(1000 - bought.json.shells + sold.json.shells);
  });

  it("мусор в теле запроса и чужой торговец отвергаются", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    expect((await d.call(ApiPaths.merchantSell, { merchantId: MERCHANT, itemId: "rusty_nail", count: 0 })).status).toBe(400);
    expect((await d.call(ApiPaths.merchantSell, { merchantId: MERCHANT })).status).toBe(400);
    expect(await d.call<ApiErrorBody>(ApiPaths.merchantBuy, { merchantId: "gull", itemId: "cork", count: 1 })).toEqual({ status: 409, json: { error: "merchant_gone" } });
    const anon = testServer().app;
    const res = await anon.request(ApiPaths.merchantSell, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ merchantId: MERCHANT, itemId: "cork", count: 1 }) });
    expect(res.status).toBe(401);
  });
});

describe("подарок визита и награды дружбы", () => {
  const friend = (points: number, extra: Partial<SaveData> = {}): SaveData => {
    const save = player({});
    return { ...save, ...extra, merchants: { ...save.merchants, friendship: { [MERCHANT]: points } } };
  };
  const giftFrom = merchantsRules().friendship_levels[giftLevel()! - 1]!;

  it("подарка нет, пока дружба ниже уровня с подарком", () => {
    expect(claimMerchantGift(friend(giftFrom - 1), T0, MERCHANT)).toEqual({ ok: false, error: "not_claimable" });
  });

  it("на уровне с подарком торговец дарит вещь раз в день, она ложится на склад", () => {
    const save = friend(giftFrom);
    const want = giftOfDay(save, MERCHANT, T0)!;
    expect(want).toBeTruthy();
    const r = must(claimMerchantGift(save, T0, MERCHANT));
    expect(r.itemId).toBe(want);
    expect(r.save.storage.some((s) => s.itemId === want)).toBe(true);
    expect(r.save.discovered).toContain(want);
    expect(claimMerchantGift(r.save, T0, MERCHANT)).toEqual({ ok: false, error: "not_claimable" });
    expect(friendshipOf(r.save, MERCHANT)).toBe(giftFrom);
  });

  it("подарок только от торговца, который сейчас в гостях", () => {
    expect(claimMerchantGift(friend(giftFrom), T0, "gull")).toEqual({ ok: false, error: "merchant_gone" });
  });

  it("награды уровней дружбы выдаются разом и один раз", () => {
    const levels = merchantsRules().friendship_levels;
    const save = friend(levels[2]!);
    const due = friendshipRewardsDue(save, MERCHANT);
    expect(due.map((r) => r.level)).toEqual([2, 3]);
    const r = must(claimFriendshipRewards(save, T0, MERCHANT));
    const shells = due.reduce((n, x) => n + (x.shells ?? 0), 0);
    expect(r.shells).toBe(shells);
    expect(r.save.currencies.shells).toBe(save.currencies.shells + shells);
    expect(r.level).toBe(3);
    expect(claimFriendshipRewards(r.save, T0, MERCHANT)).toEqual({ ok: false, error: "not_claimable" });
    const traded = must(sellToMerchant({ ...r.save, storage: [{ itemId: "rusty_nail", count: 1 }] }, T0, MERCHANT, "rusty_nail", 1));
    expect(traded.save.merchants.rewards).toEqual({ [MERCHANT]: 3 });
    const higher = { ...traded.save, merchants: { ...traded.save.merchants, friendship: { [MERCHANT]: levels[3]! } } };
    expect(friendshipRewardsDue(higher, MERCHANT).map((x) => x.level)).toEqual([4]);
  });
});
