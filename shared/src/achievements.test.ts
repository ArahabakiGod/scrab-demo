import { describe, expect, it } from "vitest";
import { achievementsData, eventsData } from "./data";
import { achievementProgress, claimAchievement, claimableTiers, getAchievement, hasClaimableAchievement, METRICS, metricValue, STAT_METRICS } from "./achievements";
import { createNewSave, type SaveData } from "./save";
import { bumpStat } from "./stats";

const T0 = Date.UTC(2026, 6, 1, 10);
const fresh = (): SaveData => createNewSave(T0, "UTC");

describe("ачивки", () => {
  it("каждая метрика известна: по сохранению, счётчик дел или вылазки события", () => {
    for (const a of achievementsData.achievements) {
      const ok = a.metric in METRICS || (STAT_METRICS as readonly string[]).includes(a.metric) || (a.metric.startsWith("event:") && eventsData.events.some((e) => `event:${e.id}` === a.metric));
      expect(ok, a.metric).toBe(true);
    }
  });

  it("прогресс по счётчику и по сохранению", () => {
    const save = bumpStat(bumpStat(fresh(), "sorties", 7), "sorties", 5);
    expect(metricValue(save, "sorties")).toBe(12);
    expect(metricValue({ ...save, crab: { ...save.crab, level: 11 } }, "level")).toBe(11);
    const p = achievementProgress(save, getAchievement("explorer")!);
    expect(p.reached).toBe(1);
    expect(p.next).toBe(getAchievement("explorer")!.tiers[1]!.at);
  });

  it("достигнутые ступени забираются разом, награды выдаются, повторно — нет", () => {
    const def = getAchievement("old_salt")!;
    const save = { ...fresh(), crab: { ...fresh().crab, level: 50 } };
    expect(claimableTiers(save, def)).toEqual([0, 1, 2]);
    expect(hasClaimableAchievement(save)).toBe(true);
    const r = claimAchievement(save, "old_salt")!;
    expect(r.tiers).toEqual([0, 1, 2]);
    const shells = def.tiers.reduce((n, t) => n + (t.reward.shells ?? 0), 0);
    const pearls = def.tiers.reduce((n, t) => n + (t.reward.pearls ?? 0), 0);
    expect(r.save.currencies.shells).toBe(save.currencies.shells + shells);
    expect(r.save.currencies.pearls).toBe(save.currencies.pearls + pearls);
    expect(r.save.crab.unlocks).toContain("title_old_salt");
    expect(claimAchievement(r.save, "old_salt")).toBeNull();
    expect(claimAchievement(fresh(), "old_salt")).toBeNull();
    expect(claimAchievement(fresh(), "no_such")).toBeNull();
  });

  it("вылазки на места события считаются своим счётчиком", () => {
    const save = bumpStat(fresh(), "event:gull_heist", 3);
    expect(claimableTiers(save, getAchievement("gull_nemesis")!)).toEqual([0]);
  });
});
