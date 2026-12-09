import { describe, expect, it } from "vitest";
import { addEnergy, currentEnergy, msToFull, msToNextPoint, spendEnergy } from "./energy";
import { MINUTE } from "./clock";

const p = { max: 5, regenMs: 30 * MINUTE };
const T0 = 1_000_000_000_000;

describe("энергия путешествий", () => {
  it("восстанавливается по одной единице за период", () => {
    const s = { value: 0, updatedAt: T0 };
    expect(currentEnergy(s, p, T0 + 29 * MINUTE)).toBe(0);
    expect(currentEnergy(s, p, T0 + 30 * MINUTE)).toBe(1);
    expect(currentEnergy(s, p, T0 + 100 * 60 * MINUTE)).toBe(5);
  });

  it("трата с полной энергии запускает отсчёт с момента траты", () => {
    const s = { value: 5, updatedAt: T0 };
    const after = spendEnergy(s, p, 1, T0 + 10 * 60 * MINUTE)!;
    expect(after.value).toBe(4);
    expect(msToNextPoint(after, p, T0 + 10 * 60 * MINUTE)).toBe(30 * MINUTE);
  });

  it("трата не сбрасывает прогресс к следующей единице", () => {
    const s = { value: 2, updatedAt: T0 };
    const now = T0 + 45 * MINUTE;
    const after = spendEnergy(s, p, 1, now)!;
    expect(after.value).toBe(2);
    expect(msToNextPoint(after, p, now)).toBe(15 * MINUTE);
  });

  it("не даёт потратить больше, чем есть", () => {
    expect(spendEnergy({ value: 1, updatedAt: T0 }, p, 2, T0)).toBeNull();
  });

  it("бонусная энергия может превышать максимум", () => {
    const s = addEnergy({ value: 5, updatedAt: T0 }, p, 2, T0);
    expect(currentEnergy(s, p, T0 + 5 * 60 * MINUTE)).toBe(7);
    expect(msToFull(s, p, T0)).toBe(0);
  });

  it("считает время до полной энергии", () => {
    expect(msToFull({ value: 3, updatedAt: T0 }, p, T0)).toBe(60 * MINUTE);
  });
});
