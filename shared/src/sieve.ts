// Sieve on a sortie: soil from each broken layer goes into the sieve; a full portion is sifted by a gesture that is a journal action. Loot is rolled by the seeded RNG from the sortie id and sift number, so the server reproduces it.

import sieveJson from "../data/sieve.json";
import { addToStorage, rolledPieces } from "./inventory";
import { discover } from "./journal";
import { createRng } from "./rng";
import type { SaveData, StoredItem } from "./save";
import type { Sortie, SortieItem, SortieStep } from "./sortie";

export interface SieveLoot {
  item: string;
  weight: number;
  count: [number, number];
}

export interface SieveFile {
  layers_per_fill: number;
  item_rolls: [number, number];
  loot: SieveLoot[];
  shells: [number, number];
  auto_sift_on_home: boolean;
}

export const sieveData = sieveJson as unknown as SieveFile;

export interface SieveFirst {
  item: string;
  count: number;
}

export interface SieveState {
  ground: string[];
  sifts: number;
  items: StoredItem[];
  shells: number;
}

const EMPTY: SieveState = { ground: [], sifts: 0, items: [], shells: 0 };

export const sieveOf = (sortie: Sortie): SieveState => sortie.sieve ?? EMPTY;

export const sieveFill = (sortie: Sortie): number => sortie.sieveFill ?? sieveData.layers_per_fill;

export const sieveReady = (sortie: Sortie): number => Math.floor(sieveOf(sortie).ground.length / sieveFill(sortie));

export function sieveLook(sortie: Sortie): { fill: number; mix: { ground: string; share: number }[] } {
  const { ground } = sieveOf(sortie);
  const per = sieveFill(sortie);
  const portion = ground.slice(0, per);
  const counts = new Map<string, number>();
  for (const g of portion) counts.set(g, (counts.get(g) ?? 0) + 1);
  return {
    fill: Math.min(1, portion.length / per),
    mix: [...counts].map(([g, n]) => ({ ground: g, share: n / Math.max(1, portion.length) })),
  };
}

export function sieveAddLayer(sortie: Sortie, ground: string): Sortie {
  const s = sieveOf(sortie);
  return { ...sortie, sieve: { ...s, ground: [...s.ground, ground] } };
}

export function siftRoll(sortieId: string, n: number, first?: SieveFirst[]): { items: StoredItem[]; shells: number } {
  const seed = `sieve|${sortieId}|${n}`;
  const rng = createRng(seed);
  const rolls = rng.int(sieveData.item_rolls[0], sieveData.item_rolls[1]);
  let items: StoredItem[] = [];
  if (n === 0 && first && first.length > 0) {
    first.forEach((f, k) => {
      items = addToStorage(items, rolledPieces(f.item, f.count, `${seed}|first|${k}`));
    });
    return { items, shells: rng.int(sieveData.shells[0], sieveData.shells[1]) };
  }
  for (let r = 0; r < rolls; r++) {
    const loot = rng.weighted(sieveData.loot, (l) => l.weight);
    const count = rng.int(loot.count[0], loot.count[1]);
    items = addToStorage(items, rolledPieces(loot.item, count, `${seed}|${r}`));
  }
  const shells = rng.int(sieveData.shells[0], sieveData.shells[1]);
  return { items, shells };
}

export type SiftResult = {
  ok: true;
  items: StoredItem[];
  shells: number;
  ground: string[];
};

export function sortieSift(save: SaveData, sortie: Sortie): SortieStep<SiftResult> {
  if (sieveReady(sortie) < 1) return { save, sortie, result: { ok: false, reason: "bad_action" } };
  const s = sieveOf(sortie);
  const per = sieveFill(sortie);
  const roll = siftRoll(sortie.id, s.sifts, sortie.sieveFirst);
  const sieve: SieveState = {
    ground: s.ground.slice(per),
    sifts: s.sifts + 1,
    items: addToStorage(s.items, roll.items),
    shells: s.shells + roll.shells,
  };
  return {
    save: discover(save, "items", roll.items.map((i) => i.itemId)),
    sortie: { ...sortie, sieve },
    result: { ok: true, items: roll.items, shells: roll.shells, ground: s.ground.slice(0, per) },
  };
}

export function sievePreview(sortieId: string, n: number, first?: SieveFirst[]): StoredItem[] {
  let out: StoredItem[] = [];
  for (let k = 0; k < n; k++) out = addToStorage(out, siftRoll(sortieId, k, first).items);
  return out;
}

export const SIEVE_PREVIEW = 12;

export function sieveFinish(save: SaveData, sortie: Sortie): { save: SaveData; items: SortieItem[]; shells: number } {
  let s = sortie;
  if (sieveData.auto_sift_on_home) {
    let left = sieveReady(s);
    while (left-- > 0) {
      const step = sortieSift(save, s);
      if (!step.result.ok) break;
      save = step.save;
      s = step.sortie;
    }
  }
  const { items, shells } = sieveOf(s);
  if (items.length === 0 && shells === 0) return { save, items: [], shells: 0 };
  const next: SaveData = {
    ...save,
    storage: addToStorage(save.storage, items),
    currencies: { ...save.currencies, shells: save.currencies.shells + shells },
  };
  const summary: SortieItem[] = [];
  for (const it of items) {
    const same = summary.find((x) => x.itemId === it.itemId);
    if (same) {
      same.count += it.count;
      same.sieved = same.count;
    } else summary.push({ itemId: it.itemId, count: it.count, fate: "carried", sieved: it.count });
  }
  return { save: next, items: summary, shells };
}
