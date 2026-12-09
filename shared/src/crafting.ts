import { craftingData, getItem, progressionData, recipeSlotList, statValue, type ItemCategory, type NpcDef, type RecipeDef } from "./data";
import { addToStorage, freeCount, removeFromStorage, rolledPieces } from "./inventory";
import type { SaveData } from "./save";
import { cleanTraits, traitsKey, type ItemTraits, type PartPiece } from "./traits";

export const recipes = (): RecipeDef[] => craftingData.recipes;

const recipeById = new Map(craftingData.recipes.map((r) => [r.id, r]));

export function getRecipe(id: string): RecipeDef | undefined {
  return recipeById.get(id);
}

export function craftMaster(): NpcDef {
  const npc = progressionData.journal.npcs.find((n) => n.id === craftingData.master);
  if (!npc) throw new Error(`Unknown craft master: ${craftingData.master}`);
  return npc;
}

export const MAX_CRAFT_BATCH = craftingData.max_batch;

export const recipeYield = (r: RecipeDef): number => r.count ?? 1;
export function recipeFee(r: RecipeDef, save?: Pick<SaveData, "upgrades" | "perks">): number {
  const base = r.shells ?? 0;
  if (!save || base <= 0) return base;
  const off = Math.min(0.9, Math.max(0, statValue("craft_fee_pct", save)));
  return Math.max(1, Math.floor(base * (1 - off)));
}
export const recipeLevel = (r: RecipeDef): number => r.level ?? 1;

export const workshopOpen = (save: SaveData): boolean => save.crab.level >= craftingData.unlock_level;
export const workshopUnlockLevel = (): number => craftingData.unlock_level;

export const WORKSHOP_TABS = ["upgrade", "decor", "cosmetic", "consumable"] as const satisfies readonly ItemCategory[];
export type WorkshopTab = (typeof WORKSHOP_TABS)[number];

export function recipeTab(r: RecipeDef): WorkshopTab {
  const c = getItem(r.result).category;
  return (WORKSHOP_TABS as readonly string[]).includes(c) ? (c as WorkshopTab) : WORKSHOP_TABS[WORKSHOP_TABS.length - 1]!;
}

export interface MaterialNeed {
  itemId: string;
  need: number;
  have: number;
}

export function materialNeeds(save: SaveData, r: RecipeDef, count = 1): MaterialNeed[] {
  return Object.entries(r.materials).map(([itemId, n]) => ({ itemId, need: n * count, have: freeCount(save, itemId) }));
}


export const recipeSlots = (r: RecipeDef): string[][] => recipeSlotList(r);
export const hasSlots = (r: RecipeDef): boolean => recipeSlotList(r).length > 0;

export interface SlotNeed {
  accepts: string[];
  need: number;
  have: number;
}

export function slotNeeds(save: SaveData, r: RecipeDef, count = 1): SlotNeed[] {
  return (r.slots ?? []).map((g) => ({
    accepts: g.accepts,
    need: (g.count ?? 1) * count,
    have: g.accepts.reduce((n, id) => n + freeCount(save, id), 0),
  }));
}

export interface SlotOption {
  itemId: string;
  traits?: ItemTraits;
  count: number;
}

const pieceKey = (p: PartPiece) => `${p.itemId}#${traitsKey(p.traits)}`;

export function slotOptions(save: SaveData, r: RecipeDef): SlotOption[] {
  const accepted = new Set((r.slots ?? []).flatMap((g) => g.accepts));
  const out = new Map<string, SlotOption>();
  for (const s of save.storage) {
    if (!accepted.has(s.itemId) || s.count <= 0) continue;
    const had = out.get(pieceKey(s));
    if (had) had.count += s.count;
    else out.set(pieceKey(s), s.traits ? { itemId: s.itemId, traits: s.traits, count: s.count } : { itemId: s.itemId, count: s.count });
  }
  return [...out.values()];
}

const piecesInStorage = (save: SaveData, p: PartPiece): number =>
  save.storage.reduce((n, s) => (pieceKey(s) === pieceKey(p) ? n + s.count : n), 0);

export function cleanPicks(r: RecipeDef, picks: unknown): PartPiece[] | null {
  const slots = recipeSlots(r);
  if (!Array.isArray(picks) || picks.length !== slots.length) return null;
  const out: PartPiece[] = [];
  for (let i = 0; i < slots.length; i++) {
    const p = picks[i] as { itemId?: unknown; traits?: unknown } | null;
    if (!p || typeof p !== "object" || typeof p.itemId !== "string" || !slots[i]!.includes(p.itemId)) return null;
    const traits = cleanTraits(p.itemId, p.traits);
    out.push(traits ? { itemId: p.itemId, traits } : { itemId: p.itemId });
  }
  return out;
}

export function picksInStock(save: SaveData, picks: PartPiece[]): boolean {
  const need = new Map<string, { piece: PartPiece; n: number }>();
  for (const p of picks) {
    const k = pieceKey(p);
    const had = need.get(k);
    if (had) had.n++;
    else need.set(k, { piece: p, n: 1 });
  }
  for (const { piece, n } of need.values()) if (piecesInStorage(save, piece) < n) return false;
  return true;
}

export function autoPicks(save: SaveData, r: RecipeDef, current: readonly (PartPiece | null)[] = []): (PartPiece | null)[] {
  const slots = recipeSlots(r);
  const options = slotOptions(save, r);
  const left = new Map(options.map((o) => [pieceKey(o), o.count]));
  const out = slots.map((_, i) => current[i] ?? null);
  for (const p of out) if (p) left.set(pieceKey(p), (left.get(pieceKey(p)) ?? 0) - 1);
  for (let i = 0; i < slots.length; i++) {
    if (out[i]) continue;
    let best: SlotOption | null = null;
    for (const o of options) {
      if (!slots[i]!.includes(o.itemId) || (left.get(pieceKey(o)) ?? 0) <= 0) continue;
      if (!best || left.get(pieceKey(o))! > left.get(pieceKey(best))!) best = o;
    }
    if (!best) continue;
    out[i] = best.traits ? { itemId: best.itemId, traits: best.traits } : { itemId: best.itemId };
    left.set(pieceKey(best), left.get(pieceKey(best))! - 1);
  }
  return out;
}


export type CraftBlock = "recipe_locked" | "not_enough" | "no_shells";

export function craftBlock(save: SaveData, r: RecipeDef, count = 1, picks?: PartPiece[]): CraftBlock | null {
  if (save.crab.level < recipeLevel(r)) return "recipe_locked";
  if (materialNeeds(save, r, count).some((m) => m.have < m.need)) return "not_enough";
  if (picks ? !picksInStock(save, picks) : slotNeeds(save, r, count).some((g) => g.have < g.need)) return "not_enough";
  if (save.currencies.shells < recipeFee(r, save) * count) return "no_shells";
  return null;
}

export function maxCraftable(save: SaveData, r: RecipeDef): number {
  if (save.crab.level < recipeLevel(r)) return 0;
  let n = MAX_CRAFT_BATCH;
  for (const [itemId, need] of Object.entries(r.materials)) n = Math.min(n, Math.floor(freeCount(save, itemId) / need));
  for (const g of slotNeeds(save, r)) n = Math.min(n, Math.floor(g.have / g.need));
  const fee = recipeFee(r, save);
  if (fee > 0) n = Math.min(n, Math.floor(save.currencies.shells / fee));
  return Math.max(0, n);
}

export function applyCraft(save: SaveData, r: RecipeDef, count: number, seed: string, picks: PartPiece[] = []): SaveData {
  let storage = save.storage;
  for (const p of picks) {
    const next = removeFromStorage(storage, p.itemId, 1, p.traits);
    if (!next) throw new Error(`craft ${r.id}: no ${p.itemId} ${traitsKey(p.traits)}`);
    storage = next;
  }
  for (const [itemId, need] of Object.entries(r.materials)) {
    const next = removeFromStorage(storage, itemId, need * count);
    if (!next) throw new Error(`craft ${r.id}: not enough ${itemId}`);
    storage = next;
  }
  const made =
    getItem(r.result).parts && picks.length
      ? [{ itemId: r.result, count: recipeYield(r) * count, traits: { parts: picks.map((p) => (p.traits ? { itemId: p.itemId, traits: p.traits } : { itemId: p.itemId })) } }]
      : rolledPieces(r.result, recipeYield(r) * count, seed);
  storage = addToStorage(storage, made);
  return {
    ...save,
    storage,
    currencies: { ...save.currencies, shells: save.currencies.shells - recipeFee(r, save) * count },
    discovered: save.discovered.includes(r.result) ? save.discovered : [...save.discovered, r.result],
  };
}
