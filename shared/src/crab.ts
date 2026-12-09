// Crab level, experience and name. Pure logic without DOM: the client and the server read the same curve and rewards. Numbers live in data/progression.json.

import { eventsData, getItem, progressionData, socialData, type DifficultyId, type LevelRewardDef, type Rarity, type SiteSize } from "./data";
import { addToStorage, rolledPieces } from "./inventory";
import type { SaveData } from "./save";

const levelData = progressionData.crab_level;

const XP_FORMULA = /^round\(\s*([\d.]+)\s*\+\s*([\d.]+)\s*\*\s*level\^([\d.]+)\s*\)$/;
/** `50 * level` → 50 */
const SHELLS_FORMULA = /^([\d.]+)\s*\*\s*level$/;

function parse(formula: string, re: RegExp, what: string): number[] {
  const m = re.exec(formula);
  if (!m) throw new Error(`progression.json: не разобрать формулу ${what}: "${formula}"`);
  return m.slice(1).map(Number);
}

const [XP_FLAT, XP_BASE, XP_POWER] = parse(levelData.xp_to_next_formula, XP_FORMULA, "xp_to_next_formula") as [number, number, number];
const [SHELLS_BASE] = parse(levelData.every_level.shells_formula, SHELLS_FORMULA, "shells_formula") as [number];

export const MAX_CRAB_LEVEL = levelData.max_level;

export function xpToNext(level: number): number | null {
  if (level >= MAX_CRAB_LEVEL) return null;
  return Math.round(XP_FLAT + XP_BASE * Math.pow(Math.max(1, level), XP_POWER));
}

export interface LevelTier {
  id: Rarity;
  index: number;
}

export function levelTier(level: number): LevelTier {
  const tiers = levelData.tiers;
  let index = 0;
  for (let i = 0; i < tiers.length; i++) if (tiers[i]!.from_level <= level) index = i;
  return { id: tiers[index]!.id, index };
}

export const LEVEL_TIER_COUNT = levelData.tiers.length;

export interface LevelReward {
  level: number;
  shells: number;
  pearls: number;
  /** `zone:<id>`, `home:<id>`, `feature:<id>` */
  unlock: string[];
  items: string[];
  profile: string[];
}

export function levelReward(level: number): LevelReward {
  const extra: Partial<LevelRewardDef> = levelData.rewards.find((r) => r.level === level) ?? {};
  return {
    level,
    shells: Math.round(SHELLS_BASE * level) + (extra.shells ?? 0),
    pearls: (level % 5 === 0 ? levelData.every_5_levels.pearls : 0) + (extra.pearls ?? 0),
    unlock: extra.unlock ?? [],
    items: extra.items ?? [],
    profile: extra.profile ?? [],
  };
}

export function levelRewards(): LevelReward[] {
  const list: LevelReward[] = [];
  for (let level = 2; level <= MAX_CRAB_LEVEL; level++) list.push(levelReward(level));
  return list;
}

export function isSpecialReward(r: LevelReward): boolean {
  return r.unlock.length + r.items.length + r.profile.length > 0;
}


const xpSources = levelData.xp_sources;

export interface XpGain {
  trip: number;
  cleanSite?: number;
  finds: number;
  firsts: number;
  perk?: number;
  total: number;
}

export interface SortieXpInput {
  size: SiteSize;
  difficulty?: DifficultyId;
  digs: number;
  cleared: boolean;
  firstVisit: boolean;
  finds: readonly string[];
  known: readonly string[];
  bonusPct?: number;
}

export function sortieXp(input: SortieXpInput): XpGain {
  const worked = input.digs >= xpSources.sortie.min_digs;
  const trip = worked && input.firstVisit ? xpSources.sortie.xp : 0;
  const cleanSite = worked && input.cleared ? xpSources.clean_site.by_size[input.size] : 0;
  const seen = new Set(input.known);
  let finds = 0;
  let firsts = 0;
  for (const itemId of input.finds) {
    const base = xpSources.find_by_rarity[getItem(itemId).rarity];
    const first = !seen.has(itemId);
    seen.add(itemId);
    if (first) firsts++;
    finds += first ? base * xpSources.first_discovery_mult : base;
  }
  finds = Math.round(finds * (input.difficulty ? eventsData.difficulties[input.difficulty].xp_mult : 1));
  const base = trip + cleanSite + finds;
  const perk = Math.round(base * Math.max(0, input.bonusPct ?? 0));
  return { trip, cleanSite, finds, firsts, ...(perk > 0 ? { perk } : {}), total: base + perk };
}

export interface XpResult {
  save: SaveData;
  from: number;
  to: number;
}

export function addXp(save: SaveData, amount: number): XpResult {
  const from = save.crab.level;
  let level = from;
  let xp = save.crab.xp + Math.max(0, Math.floor(amount));
  let shells = 0;
  let pearls = 0;
  let storage = save.storage;
  for (let need = xpToNext(level); need !== null && xp >= need; need = xpToNext(level)) {
    xp -= need;
    level++;
    const reward = levelReward(level);
    shells += reward.shells;
    pearls += reward.pearls;
    for (const itemId of reward.items) storage = addToStorage(storage, rolledPieces(itemId, 1, `level|${save.player.uuid}|${level}`));
  }
  if (xpToNext(level) === null) xp = 0;
  return {
    save: {
      ...save,
      crab: { ...save.crab, level, xp },
      currencies: { ...save.currencies, shells: save.currencies.shells + shells, pearls: save.currencies.pearls + pearls },
      storage,
    },
    from,
    to: level,
  };
}


const nameRules = socialData.profile.crab_name;

export function cleanCrabName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

export function validCrabName(name: string): boolean {
  return name.length >= nameRules.min_len && name.length <= nameRules.max_len;
}

export function renameCost(save: Pick<SaveData, "crab">): number {
  const done = save.crab.renames ?? 0;
  return done === 0 && nameRules.first_rename_free ? 0 : nameRules.rename_cost_pearls;
}
