// Item instance traits: color, size and pattern. A color is a tone number on the item's palette canvas; the canvases are secret and exist only on the server, so only the number is handled here.

import { getItem, itemsData, partsRecipeOf, recipeSlotList } from "./data";
import { createRng } from "./rng";

export interface ItemTraits {
  tone?: number;
  size?: string;
  pattern?: string;
  parts?: PartPiece[];
}

export interface PartPiece {
  itemId: string;
  traits?: ItemTraits;
}

export const TONES = 1000;

export function traitsKey(t: ItemTraits | undefined): string {
  if (!t) return "";
  const parts = t.parts ? `c:${t.parts.map((p) => `${p.itemId}(${traitsKey(p.traits)})`).join(",")}` : "";
  return [t.tone !== undefined ? `t:${t.tone}` : "", t.size ? `s:${t.size}` : "", t.pattern ? `p:${t.pattern}` : "", parts].filter(Boolean).join("|");
}

export const sameTraits = (a: ItemTraits | undefined, b: ItemTraits | undefined): boolean => traitsKey(a) === traitsKey(b);

export function hasTraits(itemId: string): boolean {
  try {
    return !!getItem(itemId).traits;
  } catch {
    return false;
  }
}

export function rollTraits(itemId: string, seed: string): ItemTraits | undefined {
  const def = getItem(itemId).traits;
  if (!def) return undefined;
  const rng = createRng(`traits|${itemId}|${seed}`);
  const out: ItemTraits = {};
  if (def.palette) out.tone = rng.int(0, TONES - 1);
  if (def.size) {
    const sizes = Object.entries(itemsData.trait_sizes);
    out.size = rng.weighted(sizes, ([, z]) => z.weight)[0];
  }
  if (def.patterns?.length) out.pattern = rng.pick(def.patterns);
  return out;
}

export function pieceTraits(itemId: string, siteSeed: string, index: number, piece: number): ItemTraits | undefined {
  return rollTraits(itemId, `${siteSeed}|${index}|${piece}`);
}

export function paletteOf(itemId: string): string | undefined {
  try {
    return getItem(itemId).traits?.palette;
  } catch {
    return undefined;
  }
}

export function traitScale(t: ItemTraits | undefined): number {
  return (t?.size && itemsData.trait_sizes[t.size]?.scale) || 1;
}

export function cleanTraits(itemId: string, t: unknown): ItemTraits | undefined {
  if (!t || typeof t !== "object") return undefined;
  const item = getItem(itemId);
  const def = item.traits;
  const src = t as Record<string, unknown>;
  const out: ItemTraits = {};
  if (def?.palette && Number.isInteger(src.tone) && (src.tone as number) >= 0 && (src.tone as number) < TONES) out.tone = src.tone as number;
  if (typeof src.size === "string" && def?.size && src.size in itemsData.trait_sizes) out.size = src.size;
  if (typeof src.pattern === "string" && def?.patterns?.includes(src.pattern)) out.pattern = src.pattern;
  if (item.parts) {
    const parts = cleanParts(itemId, src.parts);
    if (parts) out.parts = parts;
  }
  return Object.keys(out).length ? out : undefined;
}

export function cleanParts(itemId: string, raw: unknown): PartPiece[] | undefined {
  const recipe = partsRecipeOf(itemId);
  if (!recipe || !Array.isArray(raw)) return undefined;
  const slots = recipeSlotList(recipe);
  if (raw.length !== slots.length) return undefined;
  const out: PartPiece[] = [];
  for (let i = 0; i < slots.length; i++) {
    const p = raw[i] as { itemId?: unknown; traits?: unknown } | null;
    if (!p || typeof p !== "object" || typeof p.itemId !== "string" || !slots[i]!.includes(p.itemId)) return undefined;
    const traits = cleanTraits(p.itemId, p.traits);
    out.push(traits ? { itemId: p.itemId, traits } : { itemId: p.itemId });
  }
  return out;
}
