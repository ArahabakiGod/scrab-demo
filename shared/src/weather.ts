// Weather: blocks of several hours, deterministic from the game day and time zone. There is no state: any moment is recomputed from time and zone, so server and client reach the same weather without exchanging data.

import { DateTime } from "luxon";
import { gameDayKey, HOUR, season } from "./clock";
import { worldData, type WeatherDef } from "./data";
import { createRng } from "./rng";

export interface WeatherSpan {
  id: string;
  from: number;
  to: number;
}

export function weatherDef(id: string): WeatherDef {
  const def = worldData.weather.types.find((w) => w.id === id);
  if (!def) throw new Error(`Unknown weather "${id}"`);
  return def;
}

function dayStartOf(dayKey: string, tz: string): number {
  return DateTime.fromISO(dayKey, { zone: tz }).set({ hour: worldData.time.daily_reset_hour }).toMillis();
}

function shiftDay(dayKey: string, days: number): string {
  return DateTime.fromISO(dayKey, { zone: "utc" }).plus({ days }).toISODate() ?? dayKey;
}

export function dayWeather(dayKey: string, tz: string): WeatherSpan[] {
  const start = dayStartOf(dayKey, tz);
  const end = dayStartOf(shiftDay(dayKey, 1), tz);
  const seasonId = season(start, tz).id;
  const rng = createRng(`weather:${tz}:${dayKey}`);
  const types = worldData.weather.types;
  const spans: WeatherSpan[] = [];
  let t = start;
  let prev: string | null = null;
  while (t < end) {
    const pool = types.filter((w) => w.id !== prev && w.season_weight[seasonId] > 0);
    const def = rng.weighted(pool.length > 0 ? pool : types, (w) => w.season_weight[seasonId]);
    const [min, max] = def.duration_hours;
    const to = Math.min(end, t + rng.int(min, max) * HOUR);
    spans.push({ id: def.id, from: t, to });
    prev = def.id;
    t = to;
  }
  return spans;
}

export function weatherBetween(from: number, to: number, tz: string): WeatherSpan[] {
  const out: WeatherSpan[] = [];
  let key = shiftDay(gameDayKey(from, tz), -1);
  for (let guard = 0; guard < 400; guard++) {
    const spans = dayWeather(key, tz);
    for (const s of spans) {
      if (s.to <= from) continue;
      if (s.from >= to) return out;
      const last = out[out.length - 1];
      if (last && last.id === s.id && last.to === s.from) last.to = s.to;
      else out.push({ ...s });
    }
    key = shiftDay(key, 1);
  }
  return out;
}

export function weatherAt(ms: number, tz: string): WeatherSpan {
  const spans = weatherBetween(ms, ms + 48 * HOUR, tz);
  return spans[0]!;
}

export function weatherForecast(ms: number, tz: string, hours = worldData.weather.forecast_hours): WeatherSpan[] {
  return weatherBetween(ms, ms + hours * HOUR, tz);
}
