import { describe, expect, it } from "vitest";
import { DAY } from "./clock";
import { getItem, merchantsData } from "./data";
import {
  affinityOf, buyDiscount, buyPrice, canSellToMerchant, giftOfDay, MAX_BUY_DISCOUNT, quoteBuy, friendshipEffects, friendshipLevel, openOrders, ordersOfDay, rollTrade, schedulePreview,
  sellPrice, sellTotal, stockLeft, stockOfDay, visitEndsAt, visitorNow, visitorOnDay,
} from "./merchants";
import { createNewSave, migrateSave, SAVE_VERSION } from "./save";

const rules = merchantsData.rules;
const T0 = Date.UTC(2026, 6, 1, 10);
const fresh = () => createNewSave(T0, "UTC");
const days = (n: number) => Array.from({ length: n }, (_, i) => visitorOnDay("seed", i));

describe("торговцы: расписание", () => {
  it("в первый день приходит торговец первого дня, остальные дни детерминированы", () => {
    expect(visitorOnDay("a", 0).id).toBe(rules.first_visitor);
    expect(visitorOnDay("b", 0).id).toBe(rules.first_visitor);
    expect(days(40).map((m) => m.id)).toEqual(days(40).map((m) => m.id));
  });

  it("постоянные идут циклами без повторов: в окне цикла все разные, подряд идущие дни не совпадают", () => {
    const size = merchantsData.merchants.filter((m) => !m.rare && (m.unlock_level ?? 1) <= 1).length;
    for (const seed of ["1", "2", "3", "abc", "1782900000000"]) {
      const seq = Array.from({ length: 400 }, (_, i) => visitorOnDay(seed, i));
      for (let i = 1; i < seq.length; i++) expect(seq[i]!.id).not.toBe(seq[i - 1]!.id);
      for (let c = 0; c < 400 / size; c++) {
        const window = seq.slice(c * size, (c + 1) * size).filter((m) => !m.rare).map((m) => m.id);
        expect(new Set(window).size).toBe(window.length);
      }
    }
  });

  it("редкий торговец: бывает, но не чаще раза в cooldown_days и никогда в первый день", () => {
    const rare = merchantsData.merchants.find((m) => m.rare)!;
    const hits: number[] = [];
    for (let seed = 0; seed < 30; seed++) {
      expect(visitorOnDay(String(seed), 0).rare).toBe(false);
      let last = -Infinity;
      for (let d = 1; d < 300; d++) {
        if (visitorOnDay(String(seed), d).id !== rare.id) continue;
        expect(d - last).toBeGreaterThanOrEqual(rare.cooldown_days!);
        last = d;
        hits.push(d);
      }
    }
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length / (30 * 299)).toBeLessThan(rare.rare_chance!);
  });

  it("у разных игроков расписание разное", () => {
    const a = days(30).map((m) => m.id).join();
    const b = Array.from({ length: 30 }, (_, i) => visitorOnDay("other", i).id).join();
    expect(a).not.toBe(b);
  });

  it("визит меняется в 06:00 по поясу игрока, не в полночь", () => {
    const save = fresh();
    const before = visitorNow(save, Date.UTC(2026, 6, 2, 5, 59));
    expect(before.id).toBe(rules.first_visitor);
    expect(visitorNow(save, Date.UTC(2026, 6, 2, 6, 0)).id).toBe(visitorOnDay("" + save.createdAt, 1).id);
    expect(visitEndsAt(save, T0)).toBe(Date.UTC(2026, 6, 2, 6));
  });

  it("предпросмотр: следующие дни по порядку", () => {
    const save = fresh();
    const preview = schedulePreview(save, T0);
    expect(preview).toHaveLength(rules.schedule_preview_days);
    expect(preview.map((p) => p.inDays)).toEqual([1, 2, 3]);
    expect(schedulePreview(save, T0 + DAY)[0]!.merchantId).toBe(preview[1]!.merchantId);
  });
});

describe("торговцы: дружба", () => {
  it("уровень по очкам, бонусы накапливаются", () => {
    expect(friendshipLevel(0)).toBe(1);
    expect(friendshipLevel(99)).toBe(1);
    expect(friendshipLevel(100)).toBe(2);
    expect(friendshipLevel(1500)).toBe(5);
    expect(friendshipLevel(99999)).toBe(5);
    expect(friendshipEffects(0)).toEqual({ discount: 0, extraStock: 0, gift: false });
    expect(friendshipEffects(2)).toEqual({ discount: 0.05, extraStock: 1, gift: false });
    expect(friendshipEffects(4)).toEqual({ discount: 0.1, extraStock: 1, gift: true });
    expect(friendshipEffects(5).discount).toBe(0.15);
  });
});

describe("торговцы: ассортимент и заказы", () => {
  const save = fresh();

  it("ассортимент: размер из данных, без повторов, детерминирован, меняется со днём", () => {
    for (const m of merchantsData.merchants) {
      const stock = stockOfDay(save, m.id, T0);
      expect(stock.map((e) => e.itemId)).toEqual(stockOfDay(save, m.id, T0 + 3600_000).map((e) => e.itemId));
      expect(new Set(stock.map((e) => e.itemId)).size).toBe(stock.length);
      expect(stock).toHaveLength(m.stock_size);
      for (const e of stock) expect(m.stock_pool.some((p) => p.item === e.itemId)).toBe(true);
    }
    const a = stockOfDay(save, "turtle", T0).map((e) => e.itemId).join();
    const dayStocks = new Set(Array.from({ length: 10 }, (_, i) => stockOfDay(save, "turtle", T0 + i * DAY).map((e) => e.itemId).join()));
    expect(dayStocks.size).toBeGreaterThan(1);
    expect(dayStocks.has(a)).toBe(true);
  });

  it("дружба расширяет ассортимент и открывает эксклюзивы", () => {
    const base = stockOfDay(save, "turtle", T0).length;
    const lvl2 = { ...save, merchants: { ...save.merchants, friendship: { turtle: 100 } } };
    expect(stockOfDay(lvl2, "turtle", T0)).toHaveLength(base + 1);
    const lvl3 = { ...save, merchants: { ...save.merchants, friendship: { turtle: 300 } } };
    expect(stockOfDay(lvl3, "turtle", T0).map((e) => e.itemId)).toContain("decor_aquarium_jar");
    const lvl5 = { ...save, merchants: { ...save.merchants, friendship: { turtle: 1500 } } };
    expect(stockOfDay(lvl5, "turtle", T0).map((e) => e.itemId)).toContain("cos_captain_hat");
  });

  it("остаток товара: копий минус куплено", () => {
    const itemId = stockOfDay(save, "turtle", T0)[0]!.itemId;
    const copies = stockOfDay(save, "turtle", T0)[0]!.copies;
    expect(stockLeft(save, "turtle", itemId, T0)).toBe(copies);
    const bought = rollTrade(save, T0);
    const after = { ...bought, merchants: { ...bought.merchants, trade: { ...bought.merchants.trade, byMerchant: { turtle: { sold: {}, bought: { [itemId]: 1 }, done: [] } } } } };
    expect(stockLeft(after, "turtle", itemId, T0)).toBe(copies - 1);
    expect(stockLeft(after, "turtle", "no_such_item", T0)).toBe(0);
  });

  it("заказы: от 1 до 3, из wanted_pool, разные, выполненные не открыты", () => {
    for (const m of merchantsData.merchants) {
      const orders = ordersOfDay(save, m.id, T0);
      expect(orders.length).toBeGreaterThanOrEqual(rules.orders_per_visit[0]);
      expect(orders.length).toBeLessThanOrEqual(rules.orders_per_visit[1]);
      expect(new Set(orders).size).toBe(orders.length);
      for (const id of orders) expect(m.wanted_pool).toContain(id);
    }
    const orders = ordersOfDay(save, "turtle", T0);
    const done = { ...save, merchants: { ...save.merchants, trade: { day: "", byMerchant: { turtle: { sold: {}, bought: {}, done: [orders[0]!] } } } } };
    expect(openOrders(done, "turtle", T0)).toEqual(orders.slice(1));
  });
});

describe("торговцы: цены", () => {
  it("экзотичность: среднее множителей по тегам", () => {
    const item = getItem("battery");
    const expected = item.tags.reduce((s, t) => s + merchantsData.merchants.find((m) => m.id === "octopus")!.affinity[t], 0) / item.tags.length;
    expect(affinityOf("octopus", "battery")).toBeCloseTo(expected);
  });

  it("продажа: value × 0.6 × affinity, заказ ×2.5, насыщение 0.85 за штуку, бонус сверху", () => {
    const id = "battery";
    const base = getItem(id).value * rules.sell_ratio * affinityOf("octopus", id);
    expect(sellPrice("octopus", id)).toBe(Math.max(1, Math.round(base)));
    expect(sellPrice("octopus", id, { wanted: true })).toBe(Math.round(base * rules.wanted_multiplier));
    expect(sellPrice("octopus", id, { soldBefore: 2 })).toBe(Math.round(base * 0.85 * 0.85));
    expect(sellPrice("octopus", id, { bonus: 0.1 })).toBe(Math.round(base * 1.1));
    expect(sellPrice("octopus", id, { soldBefore: 30 })).toBeGreaterThanOrEqual(1);
  });

  it("любой предмет, который можно продать, стоит хотя бы ракушку у любого торговца", () => {
    for (const m of merchantsData.merchants) {
      for (const it of ["rusty_nail", "sea_glass", "pearl"]) expect(sellPrice(m.id, it)).toBeGreaterThanOrEqual(1);
    }
  });

  it("партия дешевеет, заказ действует только на первую штуку", () => {
    const one = sellPrice("gull", "sea_glass");
    const three = sellTotal("gull", "sea_glass", 3);
    expect(three).toBeLessThan(one * 3);
    expect(three).toBe(one + sellPrice("gull", "sea_glass", { soldBefore: 1 }) + sellPrice("gull", "sea_glass", { soldBefore: 2 }));
    expect(sellTotal("gull", "sea_glass", 2, { wanted: true })).toBe(
      sellPrice("gull", "sea_glass", { wanted: true }) + sellPrice("gull", "sea_glass", { soldBefore: 1 }),
    );
    expect(sellTotal("gull", "sea_glass", 0)).toBe(0);
  });

  it("покупка: value × 1.3 вверх, скидка дружбы", () => {
    const v = getItem("cork").value;
    expect(buyPrice("cork")).toBe(Math.ceil(v * rules.buy_markup));
    expect(buyPrice("cork", 0.15)).toBe(Math.ceil(v * rules.buy_markup * 0.85));
    expect(buyPrice("cork", 0.15)).toBeLessThanOrEqual(buyPrice("cork"));
  });

  it("эксклюзивы торговцам не продаются", () => {
    expect(canSellToMerchant("rusty_nail")).toBe(true);
    expect(canSellToMerchant("cos_captain_hat")).toBe(!getItem("cos_captain_hat").exclusive);
  });
});

describe("торговцы: сохранение", () => {
  it("rollTrade обнуляет книгу на новый день, на тот же ничего не меняет, дружба остаётся", () => {
    const save = fresh();
    const today = rollTrade(save, T0);
    expect(today.merchants.trade.day).toBe("2026-07-01");
    expect(rollTrade(today, T0 + 3600_000)).toBe(today);
    const busy = {
      ...today,
      merchants: { friendship: { turtle: 40 }, trade: { day: today.merchants.trade.day, byMerchant: { turtle: { sold: { cork: 2 }, bought: {}, done: [] } } } },
    };
    const next = rollTrade(busy, T0 + DAY);
    expect(next.merchants.trade).toEqual({ day: "2026-07-02", byMerchant: {} });
    expect(next.merchants.friendship).toEqual({ turtle: 40 });
  });

  it("миграция с v13 добавляет пустое состояние торговцев", () => {
    const { merchants: _m, ...v13 } = { ...fresh(), version: 13 };
    const migrated = migrateSave(v13);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.merchants).toEqual({ friendship: {}, trade: { day: "", byMerchant: {} } });
  });
});

describe("скидка покупки: дружба и «Обаяние»", () => {
  it("складываются, но не больше MAX_BUY_DISCOUNT", () => {
    const save = fresh();
    const m = visitorNow(save, T0).id;
    const lvl1 = friendshipEffects(1).discount;
    expect(buyDiscount(save, m)).toBeCloseTo(lvl1);
    const charmed = { ...save, perks: { ranks: { charm: 3 }, resets: 0 } };
    expect(buyDiscount(charmed, m)).toBeCloseTo(lvl1 + 0.12);
    const item = stockOfDay(charmed, m, T0)[0]!.itemId;
    expect(quoteBuy(charmed, m, item)).toBe(buyPrice(item, lvl1 + 0.12));
    const best = { ...charmed, merchants: { ...charmed.merchants, friendship: { [m]: 99999 } } };
    expect(buyDiscount(best, m)).toBeLessThanOrEqual(MAX_BUY_DISCOUNT);
  });
});

describe("подарок визита", () => {
  it("не дарит уникальное и одинаков в течение дня", () => {
    for (const m of merchantsData.merchants) {
      const save = { ...fresh(), merchants: { ...fresh().merchants, friendship: { [m.id]: 99999 } } };
      const gift = giftOfDay(save, m.id, T0)!;
      expect(gift).toBeTruthy();
      expect(getItem(gift).unique).toBeFalsy();
      expect(giftOfDay(save, m.id, T0 + 3_600_000)).toBe(gift);
    }
  });
});

describe("торговец нового региона (unlock_level)", () => {
  const gated = merchantsData.merchants.filter((m) => m.unlock_level !== undefined && m.unlock_level > 1);

  it("есть хотя бы один, и он постоянный", () => {
    expect(gated.length).toBeGreaterThan(0);
    for (const m of gated) expect(m.rare).toBe(false);
  });

  it("до своего уровня не приходит, после — входит в цикл", () => {
    for (const m of gated) {
      const before = Array.from({ length: 120 }, (_, d) => visitorOnDay("gate", d, m.unlock_level! - 1).id);
      const after = Array.from({ length: 120 }, (_, d) => visitorOnDay("gate", d, m.unlock_level!).id);
      expect(before).not.toContain(m.id);
      expect(after).toContain(m.id);
    }
  });

  it("у краба ниже уровня расписание то же, что без новых торговцев (по умолчанию уровень 1)", () => {
    const low = Array.from({ length: 60 }, (_, d) => visitorOnDay("same", d, 1).id);
    expect(Array.from({ length: 60 }, (_, d) => visitorOnDay("same", d).id)).toEqual(low);
  });

  it("visitorNow учитывает уровень краба", () => {
    const m = gated[0]!;
    const save = fresh();
    const hi = { ...save, crab: { ...save.crab, level: m.unlock_level! } };
    const seen = Array.from({ length: 60 }, (_, d) => visitorNow(hi, T0 + d * DAY).id);
    expect(seen).toContain(m.id);
    expect(Array.from({ length: 60 }, (_, d) => visitorNow(save, T0 + d * DAY).id)).not.toContain(m.id);
  });
});
