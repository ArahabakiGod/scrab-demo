import { describe, expect, it } from "vitest";
import { createFixedClock } from "@scrab/shared/clock";
import { clientAddress, createRateLimiter } from "./ratelimit";

const RULE = { limit: 3, windowMs: 60_000 };

describe("ограничитель частоты", () => {
  it("пускает limit запросов за окно, потом отказывает и говорит, сколько ждать", () => {
    const clock = createFixedClock(1_000_000);
    const rl = createRateLimiter(clock);
    for (let i = 0; i < 3; i++) expect(rl.hit("k", RULE)).toEqual({ ok: true });
    clock.advance(20_000);
    expect(rl.hit("k", RULE)).toEqual({ ok: false, retryAfterSec: 40 });
  });

  it("окно открывается заново, ключи не мешают друг другу", () => {
    const clock = createFixedClock(1_000_000);
    const rl = createRateLimiter(clock);
    for (let i = 0; i < 3; i++) rl.hit("a", RULE);
    expect(rl.hit("a", RULE).ok).toBe(false);
    expect(rl.hit("b", RULE).ok).toBe(true);
    clock.advance(60_000);
    expect(rl.hit("a", RULE).ok).toBe(true);
  });

  it("отказ сам не продлевает окно", () => {
    const clock = createFixedClock(1_000_000);
    const rl = createRateLimiter(clock);
    for (let i = 0; i < 3; i++) rl.hit("k", RULE);
    for (let i = 0; i < 100; i++) rl.hit("k", RULE);
    clock.advance(60_000);
    expect(rl.hit("k", RULE).ok).toBe(true);
  });

  it("адрес: заголовок прокси учитывается только по настройке и берётся последний", () => {
    expect(clientAddress("10.0.0.1", "1.1.1.1, 2.2.2.2", false)).toBe("10.0.0.1");
    expect(clientAddress("10.0.0.1", "6.6.6.6, 2.2.2.2", true)).toBe("2.2.2.2");
    expect(clientAddress("10.0.0.1", undefined, true)).toBe("10.0.0.1");
    expect(clientAddress(undefined, undefined, false)).toBe("unknown");
  });
});
