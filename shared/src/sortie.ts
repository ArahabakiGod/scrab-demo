// A sortie: dig, clean finds, go home. The server issues and closes it; in between the client plays on its own, applying each action to a copy of the save and writing it to a journal. On "Home" the server replays the journal with the same functions (replaySortie), so a player cannot dig or carry home more than the logic allows.

import {
  applyHint, cleanItem, digCell, generateLayout, isCellActive, markCarried, remainingCount, tileState,
  type CleanResult, type DigResult, type HintResult, type SiteLayout, type SiteState,
} from "./digsite";
import type { XpGain } from "./crab";
import { toolTaps, type Gear } from "./gear";
import { addToStorage } from "./inventory";
import { countCleared, discover } from "./journal";
import type { SaveData, StoredItem } from "./save";
import { createRng } from "./rng";
import { pieceTraits } from "./traits";
import { sieveAddLayer, sortieSift, type SieveFirst, type SieveState, type SiftResult } from "./sieve";

export interface Sortie {
  id: string;
  zoneId: string;
  siteId: string;
  stamina: number;
  maxStamina: number;
  baseStamina?: number;
  hints: number;
  gear: Gear;
  strike?: { strong: number; free: number };
  freeTrip?: true;
  ads?: string[];
  suppliesUsed?: { useId: string; itemId: string }[];
  sieve?: SieveState;
  sieveFill?: number;
  sieveFirst?: SieveFirst[];
  found: number[];
}

export type ItemFate = "carried" | "left" | "gull";

export interface SortieItem {
  itemId: string;
  count: number;
  fate: ItemFate;
  sieved?: number;
}

export interface SortieSummary {
  items: SortieItem[];
  xp?: XpGain & { levelFrom: number; levelTo: number };
  shells?: number;
}

export function mergeSummaryItems(items: readonly SortieItem[]): SortieItem[] {
  const out: SortieItem[] = [];
  for (const it of items) {
    const same = out.find((o) => o.itemId === it.itemId && o.fate === it.fate);
    if (same) {
      same.count += it.count;
      if (it.sieved) same.sieved = (same.sieved ?? 0) + it.sieved;
    } else out.push({ ...it });
  }
  return out;
}

export function countFate(summary: SortieSummary, fate: ItemFate): number {
  return summary.items.filter((i) => i.fate === fate).reduce((n, i) => n + i.count, 0);
}

export function carriedItems(summary: SortieSummary): StoredItem[] {
  return addToStorage([], summary.items.filter((i) => i.fate === "carried"));
}

export function piecesOf(layout: SiteLayout, site: SiteState, idx: number, rest: number): StoredItem[] {
  const it = layout.items[idx]!;
  let out: StoredItem[] = [];
  for (let k = it.count - rest; k < it.count; k++) {
    const traits = pieceTraits(it.itemId, site.seed, idx, k);
    out = addToStorage(out, [traits ? { itemId: it.itemId, count: 1, traits } : { itemId: it.itemId, count: 1 }]);
  }
  return out;
}

export function foundPieces(layout: SiteLayout, site: SiteState, found: readonly number[]): StoredItem[] {
  return addToStorage([], found.flatMap((idx) => piecesOf(layout, site, idx, remainingCount(site, layout, idx))));
}

export type SortieAction =
  | { t: "dig"; cell: number }
  | { t: "hint" }
  | { t: "clean"; item: number; progress: number }
  | { t: "sift" };

export type SortieRejected = { ok: false; reason: "no_site" | "bad_action" };

export interface SortieStep<R> {
  save: SaveData;
  sortie: Sortie;
  result: R | SortieRejected;
}

export function siteLayout(site: SiteState): SiteLayout {
  return generateLayout(site.eventId, site.seed, site.gen, site.difficulty, site.luck);
}

export function sortieSite(save: SaveData, sortie: Sortie): SiteState | null {
  return save.sites[sortie.siteId] ?? null;
}

function reject<R>(save: SaveData, sortie: Sortie, reason: SortieRejected["reason"]): SortieStep<R> {
  return { save, sortie, result: { ok: false, reason } };
}

function withSite(save: SaveData, sortie: Sortie, site: SiteState): SaveData {
  return { ...save, sites: { ...save.sites, [sortie.siteId]: site } };
}


export function foundTotals(layout: SiteLayout, site: SiteState, found: readonly number[]): { itemId: string; count: number }[] {
  const totals = new Map<string, number>();
  for (const idx of found) {
    const count = remainingCount(site, layout, idx);
    if (count > 0) totals.set(layout.items[idx]!.itemId, (totals.get(layout.items[idx]!.itemId) ?? 0) + count);
  }
  return [...totals].map(([itemId, count]) => ({ itemId, count }));
}


export function hitRoll(sortie: Sortie, site: SiteState, cell: number): { strong: boolean; free: boolean } {
  const chances = sortie.strike;
  if (!chances || (chances.strong <= 0 && chances.free <= 0)) return { strong: false, free: false };
  const rng = createRng(`hit|${sortie.id}|${cell}|${site.hits[cell] ?? 0}`);
  const strong = rng.next() < chances.strong;
  const free = rng.next() < chances.free;
  return { strong, free };
}

export function sortieDig(save: SaveData, sortie: Sortie, cell: number): SortieStep<DigResult> {
  const site = sortieSite(save, sortie);
  if (!site) return reject(save, sortie, "no_site");
  const layout = siteLayout(site);
  if (!isCellActive(layout, cell)) return reject(save, sortie, "bad_action");

  const hitGround = tileState(layout, site, cell).ground;
  const result = digCell(layout, site, cell, sortie.stamina, sortie.found, (ground) => toolTaps(sortie.gear, ground), hitRoll(sortie, site, cell));
  if (!result.ok) return { save, sortie, result };

  let next = discover(save, "ground", hitGround ? [hitGround] : []);
  if (hitGround && result.brokeLayer) next = countCleared(next, hitGround);
  return {
    save: withSite(next, sortie, result.site),
    sortie: { ...(hitGround && result.brokeLayer ? sieveAddLayer(sortie, hitGround) : sortie), stamina: sortie.stamina - result.cost },
    result,
  };
}

export function sortieClean(save: SaveData, sortie: Sortie, item: number, progress: number): SortieStep<CleanResult> {
  const site = sortieSite(save, sortie);
  if (!site) return reject(save, sortie, "no_site");
  const layout = siteLayout(site);
  const result = cleanItem(layout, site, item, progress, sortie.found);
  if (!result.ok) return { save, sortie, result };

  const next = result.done ? discover(save, "items", [layout.items[item]!.itemId]) : save;
  return {
    save: withSite(next, sortie, result.site),
    sortie: result.done ? { ...sortie, found: [...sortie.found, item] } : sortie,
    result,
  };
}

export function sortieHint(save: SaveData, sortie: Sortie): SortieStep<HintResult> {
  const site = sortieSite(save, sortie);
  if (!site) return reject(save, sortie, "no_site");
  const result = applyHint(siteLayout(site), site, sortie.hints);
  if (!result.ok) return { save, sortie, result };
  return { save: withSite(save, sortie, result.site), sortie: { ...sortie, hints: sortie.hints - 1 }, result };
}

export function applySortieAction(save: SaveData, sortie: Sortie, action: SortieAction): SortieStep<DigResult | HintResult | CleanResult | SiftResult> {
  switch (action.t) {
    case "clean":
      return sortieClean(save, sortie, action.item, action.progress);
    case "dig":
      return sortieDig(save, sortie, action.cell);
    case "hint":
      return sortieHint(save, sortie);
    case "sift":
      return sortieSift(save, sortie);
  }
}

export function replaySortie(save: SaveData, sortie: Sortie, actions: readonly SortieAction[]) {
  let state = { save, sortie };
  let applied = 0;
  for (const action of actions) {
    const step = applySortieAction(state.save, state.sortie, action);
    if (!step.result.ok) break;
    state = { save: step.save, sortie: step.sortie };
    applied++;
  }
  return { ...state, applied };
}


export interface ReturnResult {
  site: SiteState;
  storage: StoredItem[];
  carried: StoredItem[];
  items: SortieItem[];
}

export function returnHome(layout: SiteLayout, site: SiteState, found: readonly number[], storage: StoredItem[]): ReturnResult {
  const carriedByIdx: Record<number, number> = {};
  const items: SortieItem[] = [];
  let carried: StoredItem[] = [];
  for (const idx of found) {
    const rest = remainingCount(site, layout, idx);
    if (rest <= 0) continue;
    carriedByIdx[idx] = rest;
    items.push({ itemId: layout.items[idx]!.itemId, count: rest, fate: "carried" });
    carried = addToStorage(carried, piecesOf(layout, site, idx, rest));
  }
  const merged = mergeSummaryItems(items);
  return { site: markCarried(site, carriedByIdx), storage: addToStorage(storage, carried), carried, items: merged };
}
