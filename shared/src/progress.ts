// Crab progression: upgrades bought with sparkles and perks bought with level points. What a level or rank gives is computed by statValue (data/index.ts): stat = base + tracks + perks.

import { statValue, upgradesData, type PerkDef, type StatSource, type UpgradeTrackDef } from "./data";
import { addEnergy, travelEnergyParams } from "./energy";
import type { SaveData } from "./save";

export interface PerksState {
  ranks: Record<string, number>;
  resets: number;
}

export const emptyPerks = (): PerksState => ({ ranks: {}, resets: 0 });


/** `shells = 60 * 1.55^level` → [60, 1.55] */
const COST_FORMULA = /^shells\s*=\s*([\d.]+)\s*\*\s*([\d.]+)\s*\^\s*level$/;
const COST_STEP = 10;

const costParts = new Map<string, [number, number]>(
  upgradesData.tracks.map((t) => {
    const m = COST_FORMULA.exec(t.cost_formula);
    if (!m) throw new Error(`upgrades.json: не разобрать cost_formula трека ${t.id}: "${t.cost_formula}"`);
    return [t.id, [Number(m[1]), Number(m[2])]];
  }),
);

export const UPGRADE_TRACKS: readonly UpgradeTrackDef[] = upgradesData.tracks;

export function getTrack(id: string): UpgradeTrackDef | undefined {
  return upgradesData.tracks.find((t) => t.id === id);
}

export function trackLevel(save: Pick<SaveData, "upgrades">, trackId: string): number {
  const t = getTrack(trackId);
  return t ? Math.max(0, Math.min(save.upgrades[trackId] ?? 0, t.max_level)) : 0;
}

export function trackCost(track: UpgradeTrackDef, level: number): number | null {
  if (level >= track.max_level) return null;
  const [base, growth] = costParts.get(track.id)!;
  return Math.max(COST_STEP, Math.round((base * Math.pow(growth, level)) / COST_STEP) * COST_STEP);
}

export function trackStatAt(save: StatSource, track: UpgradeTrackDef, level: number): number {
  return statValue(track.stat, { ...save, upgrades: { ...(save.upgrades ?? {}), [track.id]: level } });
}

export type UpgradeBlock = "upgrade_max" | "upgrade_locked" | "no_shells";

export function upgradeBlock(save: SaveData, track: UpgradeTrackDef): UpgradeBlock | null {
  const cost = trackCost(track, trackLevel(save, track.id));
  if (cost === null) return "upgrade_max";
  if (save.crab.level < (track.requires_level ?? 1)) return "upgrade_locked";
  if (save.currencies.shells < cost) return "no_shells";
  return null;
}

export type ProgressResult = { ok: true; save: SaveData; cost: number } | { ok: false; error: UpgradeBlock | PerkBlock | "bad_request" | "no_pearls" | "perk_none" };

function withProgress(save: SaveData, change: Partial<Pick<SaveData, "upgrades" | "perks">>, now: number): SaveData {
  const travelEnergy = addEnergy(save.travelEnergy, travelEnergyParams(save), 0, now);
  return { ...save, ...change, travelEnergy };
}

export function buyUpgrade(save: SaveData, trackId: string, now: number): ProgressResult {
  const track = getTrack(trackId);
  if (!track) return { ok: false, error: "bad_request" };
  const block = upgradeBlock(save, track);
  if (block) return { ok: false, error: block };
  const level = trackLevel(save, trackId);
  const cost = trackCost(track, level)!;
  const next = withProgress(save, { upgrades: { ...save.upgrades, [trackId]: level + 1 } }, now);
  return { ok: true, save: { ...next, currencies: { ...next.currencies, shells: next.currencies.shells - cost } }, cost };
}


const perksData = upgradesData.perks;

export const PERKS: readonly PerkDef[] = perksData.list;

export function getPerk(id: string): PerkDef | undefined {
  return perksData.list.find((p) => p.id === id);
}

export function perkRank(save: Pick<SaveData, "perks">, perkId: string): number {
  const p = getPerk(perkId);
  return p ? Math.max(0, Math.min(save.perks.ranks[perkId] ?? 0, p.max_rank)) : 0;
}

export function perkPointsEarned(level: number): number {
  return Math.max(0, level - 1) * perksData.points.per_level;
}

export function perkPointsSpent(perks: PerksState): number {
  let spent = 0;
  for (const p of perksData.list) {
    const rank = Math.min(perks.ranks[p.id] ?? 0, p.max_rank);
    for (let i = 0; i < rank; i++) spent += p.cost[i] ?? 0;
  }
  return spent;
}

export function perkPointsFree(save: Pick<SaveData, "crab" | "perks">): number {
  return Math.max(0, perkPointsEarned(save.crab.level) - perkPointsSpent(save.perks));
}

export function perkCost(perk: PerkDef, rank: number): number | null {
  return rank >= perk.max_rank ? null : (perk.cost[rank] ?? null);
}

export function perkStatAt(save: StatSource, perk: PerkDef, rank: number): number {
  const ranks = { ...(save.perks?.ranks ?? {}), [perk.id]: rank };
  return statValue(perk.stat, { ...save, perks: { ranks } });
}

export type PerkBlock = "upgrade_max" | "upgrade_locked" | "no_perk_points";

export function perkBlock(save: SaveData, perk: PerkDef): PerkBlock | null {
  const cost = perkCost(perk, perkRank(save, perk.id));
  if (cost === null) return "upgrade_max";
  if (save.crab.level < perk.requires_level) return "upgrade_locked";
  if (perkPointsFree(save) < cost) return "no_perk_points";
  return null;
}

export function learnPerk(save: SaveData, perkId: string, now: number): ProgressResult {
  const perk = getPerk(perkId);
  if (!perk) return { ok: false, error: "bad_request" };
  const block = perkBlock(save, perk);
  if (block) return { ok: false, error: block };
  const cost = perkCost(perk, perkRank(save, perkId))!;
  const ranks = { ...save.perks.ranks, [perkId]: perkRank(save, perkId) + 1 };
  return { ok: true, save: withProgress(save, { perks: { ...save.perks, ranks } }, now), cost };
}

export function perkResetCost(save: Pick<SaveData, "perks">): number {
  return save.perks.resets === 0 && perksData.reset.first_free ? 0 : perksData.reset.pearls;
}

export function hasPerks(save: Pick<SaveData, "perks">): boolean {
  return PERKS.some((p) => perkRank(save, p.id) > 0);
}

export function resetPerks(save: SaveData, now: number): ProgressResult {
  if (!hasPerks(save)) return { ok: false, error: "perk_none" };
  const cost = perkResetCost(save);
  if (save.currencies.pearls < cost) return { ok: false, error: "no_pearls" };
  const next = withProgress(save, { perks: { ranks: {}, resets: save.perks.resets + 1 } }, now);
  return { ok: true, save: { ...next, currencies: { ...next.currencies, pearls: next.currencies.pearls - cost } }, cost };
}

export function canLearnAnyPerk(save: SaveData): boolean {
  return PERKS.some((p) => perkBlock(save, p) === null);
}
