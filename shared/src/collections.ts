import { itemsData, progressionData, type ItemSetDef } from "./data";
import { addXp } from "./crab";
import { freeCount, removeFromStorage } from "./inventory";
import { discover } from "./journal";
import type { SaveData } from "./save";

const xpSources = progressionData.crab_level.xp_sources;

export const itemSets = (): ItemSetDef[] => itemsData.sets;

export function getSet(id: string): ItemSetDef | undefined {
  return itemsData.sets.find((s) => s.id === id);
}

export function setOfItem(itemId: string): ItemSetDef | undefined {
  return itemsData.sets.find((s) => s.items.includes(itemId));
}

export function donatedTo(save: Pick<SaveData, "collections">, setId: string): string[] {
  return save.collections?.[setId] ?? [];
}

export function setComplete(save: Pick<SaveData, "collections">, set: ItemSetDef): boolean {
  const have = donatedTo(save, set.id);
  return set.items.every((id) => have.includes(id));
}

export function completedSets(save: Pick<SaveData, "collections">): ItemSetDef[] {
  return itemsData.sets.filter((s) => setComplete(save, s));
}

export type DonateBlock = "not_in_set" | "already_donated" | "not_enough";

export function donateBlock(save: SaveData, itemId: string): DonateBlock | null {
  const set = setOfItem(itemId);
  if (!set) return "not_in_set";
  if (donatedTo(save, set.id).includes(itemId)) return "already_donated";
  if (freeCount(save, itemId) < 1) return "not_enough";
  return null;
}

export interface DonateResult {
  save: SaveData;
  setId: string;
  completed: boolean;
  xp: number;
  levelFrom: number;
  levelTo: number;
}

export function donateToSet(save: SaveData, itemId: string): DonateResult | null {
  if (donateBlock(save, itemId)) return null;
  const set = setOfItem(itemId)!;
  const storage = removeFromStorage(save.storage, itemId, 1);
  if (!storage) return null;
  const collections = { ...save.collections, [set.id]: [...donatedTo(save, set.id), itemId] };
  const next = discover({ ...save, storage, collections }, "items", [itemId]);
  const completed = setComplete(next, set);
  const xp = xpSources.item_donated_to_set + (completed ? xpSources.set_completed : 0);
  const leveled = addXp(next, xp);
  return { save: leveled.save, setId: set.id, completed, xp, levelFrom: leveled.from, levelTo: leveled.to };
}

export function setProgress(save: SaveData, set: ItemSetDef): { itemId: string; donated: boolean; have: number }[] {
  const done = donatedTo(save, set.id);
  return set.items.map((itemId) => ({ itemId, donated: done.includes(itemId), have: freeCount(save, itemId) }));
}

export function hasDonatable(save: SaveData): boolean {
  return itemsData.sets.some((s) => s.items.some((id) => donateBlock(save, id) === null));
}
