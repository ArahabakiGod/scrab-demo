import { describe, expect, it } from "vitest";
import { socialData } from "./data";
import { createNewSave, type SaveData } from "./save";
import { awardSocial, claimSocialReward, socialPoints, socialRewards, socialRewardsDue } from "./social-points";

const T0 = Date.UTC(2026, 6, 1, 10);
const DAY = 86_400_000;
const src = socialData.social_points.sources;

describe("социальные очки", () => {
  it("даются за дело, но не больше daily_cap раз за игровой день", () => {
    let save = createNewSave(T0, "UTC");
    let total = 0;
    for (let i = 0; i < src.home_like.daily_cap + 2; i++) {
      const r = awardSocial(save, "home_like", T0);
      save = r.save;
      total += r.points;
    }
    expect(total).toBe(src.home_like.daily_cap * src.home_like.points);
    expect(socialPoints(save)).toBe(total);
    expect(awardSocial(save, "gift_sent", T0).points).toBe(src.gift_sent.points);
    expect(awardSocial(save, "home_like", T0 + DAY).points).toBe(src.home_like.points);
  });

  it("награды шкалы: забираются по одной, когда очков хватает, повторно — нет; уникальные вещи и титулы выдаются", () => {
    const rewards = socialRewards();
    const save: SaveData = { ...createNewSave(T0, "UTC"), social: { points: rewards[rewards.length - 1]!.at, claimed: [], day: "", today: {} } };
    expect(socialRewardsDue(save).length).toBe(rewards.length);
    let s = save;
    for (const r of rewards) s = claimSocialReward(s, r.at)!;
    expect(socialRewardsDue(s)).toEqual([]);
    expect(claimSocialReward(s, rewards[0]!.at)).toBeNull();
    for (const r of rewards) for (const id of r.items ?? []) expect(s.storage.some((x) => x.itemId === id)).toBe(true);
    for (const r of rewards) for (const id of r.profile ?? []) expect(s.crab.unlocks).toContain(id);
    expect(claimSocialReward({ ...createNewSave(T0, "UTC") }, rewards[0]!.at)).toBeNull();
  });
});
