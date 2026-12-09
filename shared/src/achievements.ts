// Achievements: each has a metric and tiers (bronze, silver, gold). A metric is computed from the save or from the counters in save.stats. A reached tier is claimed with a button.

import { achievementsData, getItem, merchantsData, type AchievementDef, type RewardDef } from "./data";
import { completedSets } from "./collections";
import { placedTotal } from "./home";
import { applyReward } from "./journal";
import { friendshipLevel, friendshipOf } from "./merchants";
import type { SaveData } from "./save";
import { socialPoints } from "./social-points";
import { statOf } from "./stats";

const MERCHANT_FRIEND_LEVEL = 3;

export const METRICS: Record<string, (save: SaveData) => number> = {
  level: (s) => s.crab.level,
  discovered: (s) => s.discovered.length,
  layers: (s) => Object.values(s.journal.cleared ?? {}).reduce((n, v) => n + v, 0),
  legendary_found: (s) => s.discovered.filter((id) => getItem(id).rarity === "legendary").length,
  sets_completed: (s) => completedSets(s).length,
  merchant_friends: (s) => merchantsData.merchants.filter((m) => friendshipLevel(friendshipOf(s, m.id)) >= MERCHANT_FRIEND_LEVEL).length,
  decor_placed: (s) => placedTotal(s),
  social_points: (s) => socialPoints(s),
};

export const STAT_METRICS = ["sorties", "finds", "sites_cleared", "shells_earned", "crafted", "gifts_sent"] as const;

export const achievements = (): AchievementDef[] => achievementsData.achievements;

export function getAchievement(id: string): AchievementDef | undefined {
  return achievementsData.achievements.find((a) => a.id === id);
}

export function metricValue(save: SaveData, metric: string): number {
  const fn = METRICS[metric];
  return fn ? fn(save) : statOf(save, metric);
}

const tierKey = (id: string, tier: number) => `${id}@${tier}`;

export const tierClaimed = (save: Pick<SaveData, "achievements">, id: string, tier: number): boolean =>
  (save.achievements ?? []).includes(tierKey(id, tier));

export interface AchievementProgress {
  def: AchievementDef;
  value: number;
  reached: number;
  claimed: number;
  next: number | null;
}

export function achievementProgress(save: SaveData, def: AchievementDef): AchievementProgress {
  const value = metricValue(save, def.metric);
  const reached = def.tiers.filter((t) => value >= t.at).length;
  const claimed = def.tiers.filter((_, i) => tierClaimed(save, def.id, i)).length;
  return { def, value, reached, claimed, next: def.tiers[reached]?.at ?? null };
}

export function claimableTiers(save: SaveData, def: AchievementDef): number[] {
  const value = metricValue(save, def.metric);
  return def.tiers.flatMap((t, i) => (value >= t.at && !tierClaimed(save, def.id, i) ? [i] : []));
}

export function hasClaimableAchievement(save: SaveData): boolean {
  return achievementsData.achievements.some((a) => claimableTiers(save, a).length > 0);
}

export function claimAchievement(save: SaveData, id: string): { save: SaveData; tiers: number[]; reward: Required<Pick<RewardDef, "shells" | "pearls" | "items" | "profile">> } | null {
  const def = getAchievement(id);
  if (!def) return null;
  const tiers = claimableTiers(save, def);
  if (tiers.length === 0) return null;
  let next = save;
  const reward = { shells: 0, pearls: 0, items: [] as string[], profile: [] as string[] };
  for (const i of tiers) {
    const r = def.tiers[i]!.reward;
    next = applyReward(next, r);
    reward.shells += r.shells ?? 0;
    reward.pearls += r.pearls ?? 0;
    reward.items.push(...(r.items ?? []));
    reward.profile.push(...(r.profile ?? []));
  }
  next = { ...next, achievements: [...(next.achievements ?? []), ...tiers.map((i) => tierKey(id, i))] };
  return { save: next, tiers, reward };
}
