// Storage: everything the crab brought back. A row is an item with traits and a count; identical items with identical traits stack into one row.

import type { SaveData, StoredItem } from "./save";
import { COSMETIC_SLOTS } from "./appearance";
import { rollTraits, sameTraits, type ItemTraits } from "./traits";

const sameRow = (a: StoredItem, itemId: string, traits: ItemTraits | undefined) => a.itemId === itemId && sameTraits(a.traits, traits);

export function addToStorage(storage: StoredItem[], items: StoredItem[]): StoredItem[] {
  const out = storage.map((s) => ({ ...s }));
  for (const it of items) {
    const existing = out.find((s) => sameRow(s, it.itemId, it.traits));
    if (existing) existing.count += it.count;
    else out.push(it.traits ? { itemId: it.itemId, count: it.count, traits: { ...it.traits } } : { itemId: it.itemId, count: it.count });
  }
  return out;
}

export function rolledPieces(itemId: string, count: number, seed: string): StoredItem[] {
  let out: StoredItem[] = [];
  for (let k = 0; k < count; k++) {
    const traits = rollTraits(itemId, `${seed}|${k}`);
    out = addToStorage(out, [traits ? { itemId, count: 1, traits } : { itemId, count: 1 }]);
  }
  return out;
}

export const storageCount = (storage: StoredItem[], itemId: string): number =>
  storage.reduce((n, s) => (s.itemId === itemId ? n + s.count : n), 0);

export function freeCount(save: Pick<SaveData, "storage" | "gear"> & Partial<Pick<SaveData, "crab">>, itemId: string): number {
  const worn = save.gear.slots.filter((g) => g === itemId).length
    + COSMETIC_SLOTS.filter((slot) => save.crab?.appearance?.[slot] === itemId).length;
  return Math.max(0, storageCount(save.storage, itemId) - worn);
}

export const storageCountOf = (storage: StoredItem[], itemId: string, traits: ItemTraits | undefined): number =>
  storage.find((s) => sameRow(s, itemId, traits))?.count ?? 0;

export function removeFromStorage(storage: StoredItem[], itemId: string, count: number, traits: ItemTraits | undefined | "any" = "any"): StoredItem[] | null {
  const fits = (s: StoredItem) => (traits === "any" ? s.itemId === itemId : sameRow(s, itemId, traits));
  if (storage.reduce((n, s) => (fits(s) ? n + s.count : n), 0) < count) return null;
  let left = count;
  return storage
    .map((s) => {
      if (left <= 0 || !fits(s)) return s;
      const take = Math.min(left, s.count);
      left -= take;
      return { ...s, count: s.count - take };
    })
    .filter((s) => s.count > 0);
}
