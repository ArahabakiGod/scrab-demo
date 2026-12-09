import { gameDayKey } from "./clock";
import { socialData, type RewardDef } from "./data";
import { applyReward } from "./journal";
import type { SaveData } from "./save";

const cfg = socialData.social_points;

export type SocialSource = keyof typeof cfg.sources;

export interface SocialState {
  points: number;
  claimed: number[];
  day: string;
  today: Partial<Record<SocialSource, number>>;
}

export const socialPoints = (save: Pick<SaveData, "social">): number => save.social?.points ?? 0;

const stateOf = (save: SaveData, now: number): SocialState => {
  const day = gameDayKey(now, save.timezone.id);
  const s = save.social ?? { points: 0, claimed: [], day, today: {} };
  return s.day === day ? s : { ...s, day, today: {} };
};

export function awardSocial(save: SaveData, source: SocialSource, now: number): { save: SaveData; points: number } {
  const src = cfg.sources[source];
  const s = stateOf(save, now);
  const done = s.today[source] ?? 0;
  if (done >= src.daily_cap) return { save: { ...save, social: s }, points: 0 };
  return { save: { ...save, social: { ...s, points: s.points + src.points, today: { ...s.today, [source]: done + 1 } } }, points: src.points };
}

export type SocialReward = RewardDef & { at: number };

export const socialRewards = (): SocialReward[] => [...(cfg.rewards as SocialReward[])].sort((a, b) => a.at - b.at);

export function socialRewardsDue(save: SaveData): SocialReward[] {
  const claimed = save.social?.claimed ?? [];
  return socialRewards().filter((r) => r.at <= socialPoints(save) && !claimed.includes(r.at));
}

export function claimSocialReward(save: SaveData, at: number): SaveData | null {
  const reward = socialRewardsDue(save).find((r) => r.at === at);
  if (!reward) return null;
  const next = applyReward(save, reward);
  const s = next.social!;
  return { ...next, social: { ...s, claimed: [...s.claimed, at] } };
}
