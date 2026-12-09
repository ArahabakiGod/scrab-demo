import { characterData, itemsData, type CosmeticSlot } from "./data";
import type { SaveData } from "./save";

export const COSMETIC_SLOTS = itemsData.cosmetic_slots as CosmeticSlot[];
export const PAINT_PARTS = ["shell", "legs", "claws", "pack"] as const;
export type PaintPart = (typeof PAINT_PARTS)[number];
export type PartColors = Record<PaintPart, string>;
export interface CrabAppearance {
  colors: PartColors;
  head: string | null;
  face: string | null;
  claws: string | null;
  shell: string | null;
}
type StoredAppearance = Partial<Omit<CrabAppearance, "colors">> & { colors?: Partial<PartColors>; color?: string };
export const defaultColors = (): PartColors => ({
  shell: characterData.default_color, legs: characterData.default_color, claws: characterData.default_color, pack: characterData.default_pack_color,
});
export const defaultAppearance = (): CrabAppearance => ({ colors: defaultColors(), head: null, face: null, claws: null, shell: null });
const colors = new Set(characterData.colors.map((c) => c.id));
const cosmetics = new Map(itemsData.items.filter((i) => i.category === "cosmetic" && i.cosmetic_slot).map((i) => [i.id, i]));
export const cosmeticOptions = (slot: CosmeticSlot) => [...cosmetics.values()].filter((i) => i.cosmetic_slot === slot);

export function appearanceOf(crab: { appearance?: StoredAppearance }): CrabAppearance {
  const value = crab.appearance;
  const out = defaultAppearance();
  const legacy = value?.color && colors.has(value.color) ? value.color : null;
  for (const part of PAINT_PARTS) {
    const id = value?.colors?.[part];
    if (id && colors.has(id)) out.colors[part] = id;
    else if (legacy && part !== "pack") out.colors[part] = legacy;
  }
  for (const slot of COSMETIC_SLOTS) {
    const id = value?.[slot];
    if (id && cosmetics.get(id)?.cosmetic_slot === slot) out[slot] = id;
  }
  return out;
}

export function validAppearance(save: Pick<SaveData, "storage">, value: CrabAppearance): boolean {
  if (!value || Object.keys(value).some((k) => k !== "colors" && !COSMETIC_SLOTS.includes(k as CosmeticSlot))) return false;
  const paint = value.colors;
  if (!paint || typeof paint !== "object" || Object.keys(paint).length !== PAINT_PARTS.length || !PAINT_PARTS.every((part) => colors.has(paint[part]))) return false;
  return COSMETIC_SLOTS.every((slot) => value[slot] === null || (
    cosmetics.get(value[slot]!)?.cosmetic_slot === slot && save.storage.some((row) => row.itemId === value[slot] && row.count > 0)
  ));
}
