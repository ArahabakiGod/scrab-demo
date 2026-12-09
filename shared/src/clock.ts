// Time, player time zone, day phases and seasons. Game logic never calls Date.now() directly, only a Clock, so time can be replaced in tests.

import { DateTime } from "luxon";
import { worldData, type DayPhase, type SeasonDef } from "./data";

export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

export function createFixedClock(start: number) {
  let t = start;
  return {
    now: () => t,
    set: (ms: number) => { t = ms; },
    advance: (ms: number) => { t += ms; },
  };
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function isValidTimezone(tz: string): boolean {
  return DateTime.local().setZone(tz).isValid;
}

function local(ms: number, tz: string): DateTime {
  return DateTime.fromMillis(ms, { zone: tz });
}

export function dayPhase(ms: number, tz: string): DayPhase {
  return phaseAtHour(local(ms, tz).hour);
}

export function phaseAtHour(h: number): DayPhase {
  const hour = Math.floor(((h % 24) + 24) % 24);
  for (const p of worldData.time.phases) {
    const inRange = p.from < p.to ? hour >= p.from && hour < p.to : hour >= p.from || hour < p.to;
    if (inRange) return p.id;
  }
  return "day";
}

export function localHour(ms: number, tz: string): number {
  const d = local(ms, tz);
  return d.hour + d.minute / 60 + d.second / 3600;
}

export function formatLocalTime(ms: number, tz: string): string {
  return local(ms, tz).toFormat("HH:mm");
}

export function isNight(ms: number, tz: string): boolean {
  return dayPhase(ms, tz) === "night";
}

export function isSouthernHemisphere(tz: string): boolean {
  return worldData.seasons.southern_timezone_prefixes.some((p) => tz.startsWith(p));
}

export function season(ms: number, tz: string): SeasonDef {
  const month = local(ms, tz).month;
  const south = isSouthernHemisphere(tz);
  const s = worldData.seasons.list.find((x) => (south ? x.months_south : x.months_north).includes(month));
  if (!s) throw new Error(`No season for month ${month}`);
  return s;
}

export function gameDayKey(ms: number, tz: string): string {
  const shifted = local(ms, tz).minus({ hours: worldData.time.daily_reset_hour });
  return shifted.toISODate() ?? "invalid";
}

export const gameMonthKey = (ms: number, tz: string): string => gameDayKey(ms, tz).slice(0, 7);

function seasonsInOrder(tz: string): { id: string; first: number }[] {
  const south = isSouthernHemisphere(tz);
  return worldData.seasons.list
    .map((s) => ({ id: s.id, first: (south ? s.months_south : s.months_north)[0]! }))
    .sort((a, b) => a.first - b.first);
}

export function seasonKey(ms: number, tz: string): string {
  const [y, m] = gameDayKey(ms, tz).split("-").map(Number) as [number, number];
  const order = seasonsInOrder(tz);
  const s = [...order].reverse().find((x) => x.first <= m);
  return s ? `${y}_${s.id}` : `${y - 1}_${order[order.length - 1]!.id}`;
}

export function seasonOrdinal(key: string, tz: string): number | null {
  const [y, id] = key.split("_");
  const i = seasonsInOrder(tz).findIndex((s) => s.id === id);
  return i < 0 || !Number.isInteger(Number(y)) ? null : Number(y) * 4 + i;
}

export function seasonKeyAt(ordinal: number, tz: string): string {
  const order = seasonsInOrder(tz);
  return `${Math.floor(ordinal / 4)}_${order[((ordinal % 4) + 4) % 4]!.id}`;
}

export function gameDayIndex(ms: number, tz: string, originMs: number): number {
  const a = DateTime.fromISO(gameDayKey(originMs, tz), { zone: "utc" });
  const b = DateTime.fromISO(gameDayKey(ms, tz), { zone: "utc" });
  return Math.round(b.diff(a, "days").days);
}

export function nextGameDayStart(ms: number, tz: string): number {
  const resetHour = worldData.time.daily_reset_hour;
  const dt = local(ms, tz);
  let next = dt.set({ hour: resetHour, minute: 0, second: 0, millisecond: 0 });
  if (next <= dt) next = next.plus({ days: 1 });
  return next.toMillis();
}

export function canChangeTimezone(lastChangedAt: number | null, now: number): boolean {
  if (lastChangedAt === null) return true;
  return now - lastChangedAt >= worldData.time.timezone_change_cooldown_days * DAY;
}

export function trustedNow(clock: Clock, lastSeenAt: number): number {
  return Math.max(clock.now(), lastSeenAt);
}
