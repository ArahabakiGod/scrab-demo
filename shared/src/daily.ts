import { gameDayKey, gameMonthKey, seasonKey, seasonKeyAt, seasonOrdinal } from "./clock";
import { dailyData, getItem, type CalendarSlotDef, type ShopGrant } from "./data";
import { addMail } from "./mail";
import { createRng } from "./rng";
import type { SaveData } from "./save";
import { applyGrant } from "./shop";


export interface DailyState {
  month: string;
  opened: number;
  day: string;
}

export const emptyDailyState = (): DailyState => ({ month: "", opened: 0, day: "" });

export const calendarSlots = (): CalendarSlotDef[] => dailyData.calendar.slots;
export const calendarSize = (): number => dailyData.calendar.slots.length;
export const calendarAfter = (): ShopGrant => dailyData.calendar.after;

export function calendarView(save: SaveData, now: number): { month: string; opened: number; claimedToday: boolean } {
  const month = gameMonthKey(now, save.timezone.id);
  return {
    month,
    opened: save.daily.month === month ? save.daily.opened : 0,
    claimedToday: save.daily.day === gameDayKey(now, save.timezone.id),
  };
}

export const canClaimDaily = (save: SaveData, now: number): boolean => !calendarView(save, now).claimedToday;

function splitGrant(g: ShopGrant): { now: ShopGrant; items: Record<string, number> | null } {
  const { items, ...rest } = g;
  return { now: rest, items: items && Object.keys(items).length > 0 ? items : null };
}

export type DailyFail = "daily_taken";
export interface DailyClaim {
  slot: number;
  grant: ShopGrant;
  mailId: string | null;
}
export type DailyResult = ({ ok: true; save: SaveData } & DailyClaim) | { ok: false; error: DailyFail };

export function claimDaily(save: SaveData, now: number): DailyResult {
  const view = calendarView(save, now);
  if (view.claimedToday) return { ok: false, error: "daily_taken" };
  const day = gameDayKey(now, save.timezone.id);
  const slot = view.opened < calendarSize() ? view.opened + 1 : 0;
  const def: CalendarSlotDef = slot > 0 ? calendarSlots()[slot - 1]! : calendarAfter();
  const { season_box, ...grant } = def;
  const split = splitGrant(grant);
  let out: SaveData = {
    ...applyGrant(save, split.now, now, `daily|${save.player.uuid}|${day}`),
    daily: { month: view.month, opened: slot > 0 ? slot : view.opened, day },
  };
  let mailId: string | null = null;
  if (split.items) {
    const r = addMail(out, { at: now, from: "calendar", slot, items: split.items });
    out = r.save;
    mailId = r.id;
  }
  if (season_box) {
    const season = seasonKey(now, save.timezone.id);
    const r = addMail(out, { at: now, from: "calendar", slot, box: { season, options: seasonBoxOptions(season) } });
    out = r.save;
    mailId = r.id;
  }
  return { ok: true, save: out, slot, grant: split.now, mailId };
}


export function seasonBoxOptions(season: string): string[] {
  const own = dailyData.season_box.by_season[season];
  if (own) return own;
  return dailyData.season_box.default[season.split("_")[1] ?? ""] ?? [];
}

export const seasonItemPrice = (itemId: string): number => dailyData.season_box.price[getItem(itemId).rarity] ?? 0;

export function pastSeasonItems(save: SaveData, now: number): { season: string; itemId: string; price: number }[] {
  const tz = save.timezone.id;
  const first = seasonOrdinal(dailyData.season_box.first_season, tz);
  const current = seasonOrdinal(seasonKey(now, tz), tz);
  if (first === null || current === null) return [];
  const out: { season: string; itemId: string; price: number }[] = [];
  const seen = new Set<string>();
  for (let o = current - 1; o >= first; o--) {
    const season = seasonKeyAt(o, tz);
    for (const itemId of seasonBoxOptions(season)) {
      if (seen.has(itemId)) continue;
      seen.add(itemId);
      out.push({ season, itemId, price: seasonItemPrice(itemId) });
    }
  }
  return out;
}

export type SeasonShopFail = "bad_request" | "no_pearls";

export function buySeasonItem(save: SaveData, now: number, itemId: string): { ok: true; save: SaveData; grant: ShopGrant } | { ok: false; error: SeasonShopFail } {
  const offer = pastSeasonItems(save, now).find((x) => x.itemId === itemId);
  if (!offer || offer.price <= 0) return { ok: false, error: "bad_request" };
  if (save.currencies.pearls < offer.price) return { ok: false, error: "no_pearls" };
  const paid = { ...save, currencies: { ...save.currencies, pearls: save.currencies.pearls - offer.price } };
  const grant = { items: { [itemId]: 1 } };
  return { ok: true, save: applyGrant(paid, grant, now, `season|${save.player.uuid}|${itemId}|${now}`), grant };
}


export interface RouletteState {
  day: string;
  taken: number[];
}

export const emptyRouletteState = (): RouletteState => ({ day: "", taken: [] });

export const rouletteSlots = () => dailyData.roulette.slots;

export function rouletteTaken(save: SaveData, now: number): number[] {
  return save.roulette.day === gameDayKey(now, save.timezone.id) ? save.roulette.taken : [];
}

export const rouletteFreeLeft = (save: SaveData, now: number): boolean => rouletteTaken(save, now).length === 0;

export function rouletteAdsLeft(save: SaveData, now: number): number {
  const taken = rouletteTaken(save, now).length;
  return taken === 0 ? 0 : rouletteSlots().length - taken;
}

export type RouletteFail = "roulette_used" | "ad_limit";

export function spinRoulette(save: SaveData, now: number, free: boolean): { ok: true; save: SaveData; slot: number; grant: ShopGrant } | { ok: false; error: RouletteFail } {
  const taken = rouletteTaken(save, now);
  if (free && taken.length > 0) return { ok: false, error: "roulette_used" };
  if (!free && rouletteAdsLeft(save, now) === 0) return { ok: false, error: "ad_limit" };
  const day = gameDayKey(now, save.timezone.id);
  const left = rouletteSlots().map((s, i) => ({ ...s, i })).filter((s) => !taken.includes(s.i));
  const rng = createRng(`roulette|${save.player.uuid}|${day}|${taken.length}`);
  const hit = rng.weighted(left, (s) => s.weight);
  const out = applyGrant(save, hit.grant, now, `roulette|${save.player.uuid}|${day}|${hit.i}`);
  return { ok: true, save: { ...out, roulette: { day, taken: [...taken, hit.i] } }, slot: hit.i, grant: hit.grant };
}
