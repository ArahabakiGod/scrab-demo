import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { canChangeTimezone, createFixedClock, DAY, dayPhase, gameDayKey, nextGameDayStart, season, trustedNow } from "./clock";

const at = (iso: string, tz: string) => DateTime.fromISO(iso, { zone: tz }).toMillis();

describe("время и часовой пояс", () => {
  it("определяет фазу суток по поясу игрока", () => {
    const ms = at("2026-07-01T23:30", "Europe/Moscow");
    expect(dayPhase(ms, "Europe/Moscow")).toBe("night");
    expect(dayPhase(ms, "Asia/Vladivostok")).toBe("dawn");
  });

  it("игровой день начинается в 06:00", () => {
    const tz = "Europe/Moscow";
    expect(gameDayKey(at("2026-07-02T05:59", tz), tz)).toBe("2026-07-01");
    expect(gameDayKey(at("2026-07-02T06:00", tz), tz)).toBe("2026-07-02");
    expect(nextGameDayStart(at("2026-07-02T05:00", tz), tz)).toBe(at("2026-07-02T06:00", tz));
    expect(nextGameDayStart(at("2026-07-02T06:00", tz), tz)).toBe(at("2026-07-03T06:00", tz));
  });

  it("сезоны зеркальны в южном полушарии", () => {
    const july = at("2026-07-15T12:00", "UTC");
    expect(season(july, "Europe/Moscow").id).toBe("summer");
    expect(season(july, "Australia/Sydney").id).toBe("winter");
  });

  it("пояс можно менять раз в 7 дней", () => {
    const t = 1_000_000_000_000;
    expect(canChangeTimezone(null, t)).toBe(true);
    expect(canChangeTimezone(t, t + 6 * DAY)).toBe(false);
    expect(canChangeTimezone(t, t + 7 * DAY)).toBe(true);
  });

  it("перевод часов назад не откатывает время", () => {
    const clock = createFixedClock(1000);
    expect(trustedNow(clock, 5000)).toBe(5000);
    clock.set(9000);
    expect(trustedNow(clock, 5000)).toBe(9000);
  });
});
