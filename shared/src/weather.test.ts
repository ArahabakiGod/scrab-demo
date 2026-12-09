import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { DAY, HOUR } from "./clock";
import { worldData } from "./data";
import { dayWeather, weatherAt, weatherBetween, weatherForecast } from "./weather";

const at = (iso: string, tz: string) => DateTime.fromISO(iso, { zone: tz }).toMillis();
const TZ = "Europe/Moscow";

describe("погода", () => {
  it("день покрыт блоками без дыр, от 06:00 до 06:00", () => {
    const spans = dayWeather("2026-10-06", TZ);
    expect(spans[0]!.from).toBe(at("2026-10-06T06:00", TZ));
    expect(spans[spans.length - 1]!.to).toBe(at("2026-10-07T06:00", TZ));
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i]!.from).toBe(spans[i - 1]!.to);
      expect(spans[i]!.id).not.toBe(spans[i - 1]!.id);
    }
  });

  it("детерминирована: тот же день и пояс дают ту же погоду, другой пояс другую", () => {
    expect(dayWeather("2026-10-06", TZ)).toEqual(dayWeather("2026-10-06", TZ));
    const days = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05"];
    const a = days.map((d) => dayWeather(d, TZ).map((s) => s.id).join());
    const b = days.map((d) => dayWeather(d, "Asia/Tokyo").map((s) => s.id).join());
    expect(a).not.toEqual(b);
  });

  it("сутки перехода на зимнее время длиннее на час, блоки это учитывают", () => {
    const tz = "Europe/Berlin";
    const spans = dayWeather("2026-10-24", tz);
    const len = spans[spans.length - 1]!.to - spans[0]!.from;
    expect(len).toBe(25 * HOUR);
  });

  it("сезон решает: летом нет заморозков, зимой нет жары", () => {
    const ids = (from: string) => {
      const s = new Set<string>();
      const start = at(from, TZ);
      for (const sp of weatherBetween(start, start + 60 * DAY, TZ)) s.add(sp.id);
      return s;
    };
    const summer = ids("2026-06-01T06:00");
    const winter = ids("2026-12-01T06:00");
    expect(summer.has("frost")).toBe(false);
    expect(winter.has("heat")).toBe(false);
    expect(summer.size).toBeGreaterThanOrEqual(5);
  });

  it("текущая погода и прогноз сходятся, одинаковые блоки на стыке дней склеены", () => {
    const now = at("2026-10-06T14:20", TZ);
    const cur = weatherAt(now, TZ);
    expect(cur.from).toBeLessThanOrEqual(now);
    expect(cur.to).toBeGreaterThan(now);
    const fc = weatherForecast(now, TZ);
    expect(fc[0]!.id).toBe(cur.id);
    expect(fc[fc.length - 1]!.to).toBeGreaterThanOrEqual(now + worldData.weather.forecast_hours * HOUR);
    for (let i = 1; i < fc.length; i++) expect(fc[i]!.id).not.toBe(fc[i - 1]!.id);
  });
});
