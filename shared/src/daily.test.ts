import { describe, expect, it } from "vitest";
import { adBlock, adTarget, applyAd } from "./ads";
import { DAY, HOUR, seasonKey, seasonKeyAt, seasonOrdinal } from "./clock";
import {
  buySeasonItem, calendarSize, calendarSlots, calendarView, canClaimDaily, claimDaily, pastSeasonItems, rouletteAdsLeft, rouletteFreeLeft,
  rouletteSlots, rouletteTaken, seasonBoxOptions, spinRoulette,
} from "./daily";
import { dailyData } from "./data";
import { boxChoices, claimAllMail, claimMail, hasMail } from "./mail";
import { createNewSave, migrateSave, SAVE_VERSION, type SaveData } from "./save";

const NOV1 = Date.UTC(2026, 10, 1, 10);
const fresh = (now = NOV1, tz = "UTC"): SaveData => ({ ...createNewSave(now, tz), player: { ...createNewSave(now, tz).player, uuid: "u1" } });

function claimDays(save: SaveData, from: number, days: number): SaveData {
  let s = save;
  for (let d = 0; d < days; d++) {
    const r = claimDaily(s, from + d * DAY);
    if (!r.ok) throw new Error(r.error);
    s = r.save;
  }
  return s;
}

describe("сезоны", () => {
  it("ключ сезона по полушарию и году начала сезона", () => {
    expect(seasonKey(Date.UTC(2026, 10, 16, 12), "UTC")).toBe("2026_autumn");
    expect(seasonKey(Date.UTC(2026, 11, 16, 12), "UTC")).toBe("2026_winter");
    expect(seasonKey(Date.UTC(2027, 0, 16, 12), "UTC")).toBe("2026_winter");
    expect(seasonKey(Date.UTC(2027, 2, 16, 12), "UTC")).toBe("2027_spring");
    expect(seasonKey(Date.UTC(2026, 10, 16, 12), "Australia/Sydney")).toBe("2026_spring");
    expect(seasonKey(Date.UTC(2027, 0, 16, 12), "Australia/Sydney")).toBe("2026_summer");
  });

  it("день до 06:00 относится к прошлому игровому дню, в том числе на стыке сезонов", () => {
    expect(seasonKey(Date.UTC(2026, 11, 1, 5), "UTC")).toBe("2026_autumn");
    expect(seasonKey(Date.UTC(2026, 11, 1, 7), "UTC")).toBe("2026_winter");
  });

  it("порядковый номер сезона и обратно", () => {
    for (const tz of ["UTC", "Australia/Sydney"]) {
      const o = seasonOrdinal("2026_autumn", tz)!;
      expect(seasonKeyAt(o, tz)).toBe("2026_autumn");
      expect(seasonOrdinal(seasonKey(Date.UTC(2027, 3, 1, 12), tz), tz)! > o).toBe(true);
    }
    expect(seasonOrdinal("abc", "UTC")).toBeNull();
  });
});

describe("календарь за вход", () => {
  it("24 окошка, последнее — Коробка сезона", () => {
    expect(calendarSize()).toBe(24);
    expect(calendarSlots()[23]!.season_box).toBe(true);
  });

  it("одна награда за игровой день", () => {
    const r = claimDaily(fresh(), NOV1);
    expect(r.ok && r.slot).toBe(1);
    if (!r.ok) return;
    expect(canClaimDaily(r.save, NOV1 + HOUR)).toBe(false);
    expect(claimDaily(r.save, NOV1 + HOUR)).toEqual({ ok: false, error: "daily_taken" });
    expect(canClaimDaily(r.save, Date.UTC(2026, 10, 2, 5))).toBe(false);
    expect(canClaimDaily(r.save, Date.UTC(2026, 10, 2, 7))).toBe(true);
  });

  it("валюта сразу, предметы в ящик «Мир»", () => {
    const s0 = fresh();
    const r1 = claimDaily(s0, NOV1);
    if (!r1.ok) throw new Error();
    expect(r1.save.currencies.shells).toBe(s0.currencies.shells + (calendarSlots()[0]!.shells ?? 0));
    expect(r1.mailId).toBeNull();
    const s3 = claimDays(r1.save, NOV1 + DAY, 2);
    expect(s3.daily.opened).toBe(3);
    expect(s3.storage).toEqual(s0.storage);
    expect(hasMail(s3)).toBe(true);
    const entry = s3.mail.world[0]!;
    expect(entry.slot).toBe(3);
    const got = claimMail(s3, entry.id, NOV1 + 3 * DAY);
    if (!got.ok) throw new Error(got.error);
    expect(got.save.mail.world).toHaveLength(0);
    expect(got.save.storage.reduce((n, x) => n + x.count, 0)).toBe(Object.values(entry.items!).reduce((a, b) => a + b, 0));
    expect(claimMail(got.save, entry.id, NOV1 + 3 * DAY)).toEqual({ ok: false, error: "mail_not_found" });
  });

  it("пропуски ничего не отнимают, новый месяц начинается с первого окошка", () => {
    let s = claimDaily(fresh(), NOV1);
    if (!s.ok) throw new Error();
    const later = claimDaily(s.save, NOV1 + 9 * DAY);
    expect(later.ok && later.slot).toBe(2);
    if (!later.ok) return;
    expect(calendarView(later.save, Date.UTC(2026, 11, 1, 10)).opened).toBe(0);
    const dec = claimDaily(later.save, Date.UTC(2026, 11, 1, 10));
    expect(dec.ok && dec.slot).toBe(1);
  });

  it("24-е окошко — Коробка сезона, после него награда after", () => {
    const s = claimDays(fresh(), NOV1, 24);
    expect(s.daily.opened).toBe(24);
    const box = s.mail.world.find((m) => m.box);
    expect(box?.box).toEqual({ season: "2026_autumn", options: seasonBoxOptions("2026_autumn") });
    const r = claimDaily(s, NOV1 + 24 * DAY);
    if (!r.ok) throw new Error();
    expect(r.slot).toBe(0);
    expect(r.grant).toEqual(dailyData.calendar.after);
    expect(r.save.daily.opened).toBe(24);
    expect(r.save.currencies.pearls).toBe(s.currencies.pearls + (dailyData.calendar.after.pearls ?? 0));
  });
});

describe("Коробка сезона", () => {
  const withBoxes = (n: number): SaveData => {
    let s = fresh();
    for (let i = 0; i < n; i++) {
      const r = claimDaily(s, NOV1 + i * DAY);
      if (!r.ok) throw new Error();
      s = r.save;
    }
    return s;
  };

  it("выбор одной из трёх, взятое уже не предлагается в следующей коробке сезона", () => {
    let s = withBoxes(24);
    const [box] = s.mail.world.filter((m) => m.box);
    const options = box!.box!.options;
    expect(claimMail(s, box!.id, NOV1).ok).toBe(false);
    expect(claimMail(s, box!.id, NOV1, "decor_disco_ball")).toEqual({ ok: false, error: "bad_request" });
    const r = claimMail(s, box!.id, NOV1, options[1]);
    if (!r.ok) throw new Error(r.error);
    s = r.save;
    expect(s.storage.some((x) => x.itemId === options[1])).toBe(true);
    expect(s.mail.picks["2026_autumn"]).toEqual([options[1]]);
    const second = { ...box!, id: "m999" };
    s = { ...s, mail: { ...s.mail, world: [...s.mail.world, second] } };
    expect(boxChoices(s, second.box!)).toEqual(options.filter((x) => x !== options[1]));
  });

  it("брать нечего — коробка отдаёт empty_grant", () => {
    const s0 = withBoxes(24);
    const box = s0.mail.world.find((m) => m.box)!;
    const s = { ...s0, mail: { ...s0.mail, picks: { "2026_autumn": [...box.box!.options] } } };
    const r = claimMail(s, box.id, NOV1);
    if (!r.ok) throw new Error(r.error);
    expect(r.grant).toEqual(dailyData.season_box.empty_grant);
    expect(r.save.currencies.pearls).toBe(s.currencies.pearls + (dailyData.season_box.empty_grant.pearls ?? 0));
  });

  it("«Забрать всё» не трогает коробки", () => {
    const s = withBoxes(24);
    const r = claimAllMail(s, NOV1 + 30 * DAY);
    expect(r.save.mail.world.every((m) => m.box)).toBe(true);
    expect(r.save.mail.world).toHaveLength(1);
  });
});

describe("прошедшие сезоны в Лавке", () => {
  it("в первом сезоне игры продавать нечего, потом — тройки прошлых сезонов", () => {
    expect(pastSeasonItems(fresh(), NOV1)).toEqual([]);
    const spring = Date.UTC(2027, 3, 10, 12);
    const past = pastSeasonItems(fresh(spring), spring);
    expect(past.map((x) => x.season)).toEqual(["2026_winter", "2026_winter", "2026_winter", "2026_autumn", "2026_autumn", "2026_autumn"]);
    expect(past.every((x) => x.price > 0)).toBe(true);
  });

  it("покупка за самоцветы, только вещи прошлых сезонов", () => {
    const spring = Date.UTC(2027, 3, 10, 12);
    const s = { ...fresh(spring), currencies: { shells: 0, pearls: 1000 } };
    const [first] = pastSeasonItems(s, spring);
    const r = buySeasonItem(s, spring, first!.itemId);
    if (!r.ok) throw new Error(r.error);
    expect(r.save.currencies.pearls).toBe(1000 - first!.price);
    expect(r.save.storage.some((x) => x.itemId === first!.itemId)).toBe(true);
    expect(buySeasonItem(s, spring, seasonBoxOptions("2027_spring")[0]!)).toEqual({ ok: false, error: "bad_request" });
    expect(buySeasonItem({ ...s, currencies: { shells: 0, pearls: 0 } }, spring, first!.itemId)).toEqual({ ok: false, error: "no_pearls" });
  });
});

describe("рулетка", () => {
  it("7 наград, бесплатное вращение одно, остальные за рекламу без повторов", () => {
    expect(rouletteSlots()).toHaveLength(7);
    let s = fresh();
    expect(rouletteFreeLeft(s, NOV1)).toBe(true);
    expect(rouletteAdsLeft(s, NOV1)).toBe(0);
    expect(adBlock(s, { kind: "roulette" }, NOV1)).toBe("ad_limit");
    const free = spinRoulette(s, NOV1, true);
    if (!free.ok) throw new Error(free.error);
    s = free.save;
    expect(spinRoulette(s, NOV1, true)).toEqual({ ok: false, error: "roulette_used" });
    expect(rouletteAdsLeft(s, NOV1)).toBe(6);
    for (let i = 1; i <= 6; i++) {
      const r = applyAd(s, { kind: "roulette" }, NOV1, `dev:r${i}`);
      if (!r.ok) throw new Error(r.error);
      expect(r.reward.roulette_slot).toBeTypeOf("number");
      s = r.save;
    }
    expect([...rouletteTaken(s, NOV1)].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(adBlock(s, { kind: "roulette" }, NOV1)).toBe("ad_limit");
    expect(rouletteFreeLeft(s, NOV1 + DAY)).toBe(true);
  });

  it("одинаковое состояние даёт одинаковую награду", () => {
    const a = spinRoulette(fresh(), NOV1, true);
    const b = spinRoulette(fresh(), NOV1, true);
    expect(a.ok && b.ok && a.slot === b.slot).toBe(true);
  });

  it("место roulette в запросах рекламы", () => {
    expect(adTarget("roulette")).toEqual({ kind: "roulette" });
    expect(adTarget("roulette", "con_soda")).toBeNull();
  });
});

describe("сохранение", () => {
  it("v30 получает пустые календарь, рулетку и ящик", () => {
    const { daily: _d, roulette: _r, mail: _m, ...old } = createNewSave(NOV1, "UTC");
    const m = migrateSave({ ...old, version: 30 });
    expect(m.version).toBe(SAVE_VERSION);
    expect(m.daily).toEqual({ month: "", opened: 0, day: "" });
    expect(m.roulette).toEqual({ day: "", taken: [] });
    expect(m.mail).toEqual({ seq: 0, world: [], picks: {}, friends: [], sent: null });
  });

  it("v31 сохраняет посылки «Мира» и получает пустой раздел «Друзья»", () => {
    const world = [{ id: "m1", at: NOV1, from: "calendar" as const, slot: 1, items: { seaweed: 1 } }];
    const save = createNewSave(NOV1, "UTC");
    const m = migrateSave({ ...save, version: 31, mail: { seq: 1, world, picks: { "2026_autumn": ["x"] } } });
    expect(m.mail).toEqual({ seq: 1, world, picks: { "2026_autumn": ["x"] }, friends: [], sent: null });
  });
});
