// Single access point to game data; the rest of the code does not import JSON directly.

import itemsJson from "../../data/items.json";
import eventsJson from "../../data/events.json";
import worldJson from "../../data/world.json";
import upgradesJson from "../../data/upgrades.json";
import merchantsJson from "../../data/merchants.json";
import hubJson from "../../data/hub.json";
import progressionJson from "../../data/progression.json";
import socialJson from "../../data/social.json";
import craftingJson from "../../data/crafting.json";
import shopJson from "../../data/shop.json";
import adsJson from "../../data/ads.json";
import dailyJson from "../../data/daily.json";
import tutorialJson from "../../data/tutorial.json";
import characterJson from "../../data/character.json";
import homePresetsJson from "../../data/home_presets.json";
import postcardJson from "../../data/postcard.json";
import npcHomesJson from "../../data/npc_homes.json";
import achievementsJson from "../../data/achievements.json";
import type {
  AchievementsFile, AdsFile, CraftingFile, DailyFile, EventDef, EventsFile, HomePresetsFile, HubFile, ItemDef, ItemsFile, LocationDef, MerchantsFile, NpcHomesFile, PostcardFile, ProgressionFile, RecipeDef, ShopFile,
  TutorialFile, UpgradesFile, WorldFile,
} from "./types";

export * from "./types";
export * from "./home-lab";

export const itemsData = itemsJson as unknown as ItemsFile;
export const eventsData = eventsJson as unknown as EventsFile;
export const worldData = worldJson as unknown as WorldFile;
export const upgradesData = upgradesJson as unknown as UpgradesFile;
export const merchantsData = merchantsJson as unknown as MerchantsFile;
export const hubData = hubJson as unknown as HubFile;
export const progressionData = progressionJson as unknown as ProgressionFile;
export const craftingData = craftingJson as unknown as CraftingFile;
export const shopData = shopJson as unknown as ShopFile;
export const adsData = adsJson as unknown as AdsFile;
export const dailyData = dailyJson as unknown as DailyFile;
export const tutorialData = tutorialJson as unknown as TutorialFile;
export const socialData = socialJson;
export const characterData = characterJson;
export const homePresetsData = homePresetsJson as unknown as HomePresetsFile;
export const postcardData = postcardJson as unknown as PostcardFile;
export const npcHomesData = npcHomesJson as unknown as NpcHomesFile;
export const achievementsData = achievementsJson as unknown as AchievementsFile;

const itemById = new Map(itemsData.items.map((it) => [it.id, it]));
const eventById = new Map(eventsData.events.map((e) => [e.id, e]));
const locationById = new Map(eventsData.locations.map((l) => [l.id, l]));

export function getItem(id: string): ItemDef {
  const it = itemById.get(id);
  if (!it) throw new Error(`Unknown item id: ${id}`);
  return it;
}

export function itemSize(id: string): number {
  return itemsData.sizes[getItem(id).size ?? "normal"] ?? 1;
}

export function recipeSlotList(r: RecipeDef): string[][] {
  const out: string[][] = [];
  for (const g of r.slots ?? []) for (let k = 0; k < (g.count ?? 1); k++) out.push(g.accepts);
  return out;
}

const partsRecipeById = new Map(craftingData.recipes.filter((r) => r.slots?.length).map((r) => [r.result, r]));

export function partsRecipeOf(itemId: string): RecipeDef | undefined {
  return partsRecipeById.get(itemId);
}

export function getEvent(id: string): EventDef {
  const e = eventById.get(id);
  if (!e) throw new Error(`Unknown event id: ${id}`);
  return e;
}

export function getLocation(id: string): LocationDef {
  const l = locationById.get(id);
  if (!l) throw new Error(`Unknown location id: ${id}`);
  return l;
}

export function statBase<T>(stat: string): T {
  const s = upgradesData.stats[stat];
  if (!s) throw new Error(`Unknown stat: ${stat}`);
  return s.base as T;
}

export interface StatSource {
  upgrades?: Record<string, number>;
  perks?: { ranks: Record<string, number> };
  collections?: Record<string, readonly string[]>;
}

export function statValue(stat: string, src: StatSource = {}): number {
  let value = statBase<number>(stat);
  const upgrades = src.upgrades ?? {};
  for (const t of upgradesData.tracks) {
    const level = Math.min(upgrades[t.id] ?? 0, t.max_level);
    if (t.stat !== stat || level <= 0) continue;
    if (t.levels) value = t.levels[level - 1] as number;
    else value += (t.per_level ?? 0) * level;
  }
  const ranks = src.perks?.ranks ?? {};
  for (const p of upgradesData.perks.list) {
    const rank = Math.min(ranks[p.id] ?? 0, p.max_rank);
    if (p.stat === stat && rank > 0) value += p.per_rank * rank;
  }
  const sets = src.collections;
  if (sets) {
    for (const set of itemsData.sets) {
      if (set.bonus.stat !== stat || typeof set.bonus.value !== "number") continue;
      const have = sets[set.id] ?? [];
      if (set.items.every((id) => have.includes(id))) value += set.bonus.value;
    }
  }
  return Math.round(value * 1e6) / 1e6;
}
