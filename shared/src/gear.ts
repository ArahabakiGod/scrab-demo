// Crab equipment: four tool slots unlocked by crab level. A tool is tuned to specific rocks and digs those faster (fewer hits per layer).

import { eventsData, getItem, progressionData, type CleanStyleDef, type ClawSlot, type ItemDef } from "./data";

export interface Gear {
  slots: (string | null)[];
}

export const CLAW_SLOTS: readonly ClawSlot[] = ["tool", "gadget"];

export const GEAR_SLOT_LEVELS: readonly number[] = progressionData.gear.slot_levels;

export const GEAR_SLOT_COUNT = GEAR_SLOT_LEVELS.length;

export function emptyGear(): Gear {
  return { slots: [] };
}

export function isSlotOpen(index: number, crabLevel: number): boolean {
  const need = GEAR_SLOT_LEVELS[index];
  return need !== undefined && crabLevel >= need;
}

export function openSlots(crabLevel: number): number {
  return GEAR_SLOT_LEVELS.filter((lvl) => crabLevel >= lvl).length;
}

export function slotUnlockLevel(index: number): number | undefined {
  return GEAR_SLOT_LEVELS[index];
}

export function activeGear(gear: Gear, crabLevel: number): Gear {
  const n = openSlots(crabLevel);
  return { slots: Array.from({ length: Math.min(n, gear.slots.length) }, (_, i) => gear.slots[i] ?? null) };
}

export function wornIds(gear: Gear): string[] {
  return gear.slots.filter((id): id is string => !!id);
}

export function wornCount(gear: Gear, itemId: string): number {
  return gear.slots.filter((id) => id === itemId).length;
}

export function isGearItem(itemId: string): boolean {
  try {
    const it = getItem(itemId);
    return it.category === "upgrade" && !!it.claw;
  } catch {
    return false;
  }
}

function wornOfKind(gear: Gear, kind: ClawSlot): ItemDef[] {
  return wornIds(gear).map(getItem).filter((it) => it.claw === kind);
}

export interface GroundToolEntry {
  hits?: number;
  clean?: Partial<CleanStyleDef>;
}

function groundsOf(it: ItemDef): Record<string, GroundToolEntry> {
  const eff = it.effect;
  return eff && eff.stat === "ground_tool" ? (eff.value as Record<string, GroundToolEntry>) : {};
}

export function toolGrounds(gear: Gear): Record<string, GroundToolEntry> {
  const out: Record<string, GroundToolEntry> = {};
  for (const tool of wornOfKind(gear, "tool")) {
    for (const [ground, entry] of Object.entries(groundsOf(tool))) {
      const cur = out[ground];
      if (!cur || (entry.hits ?? Infinity) < (cur.hits ?? Infinity)) out[ground] = entry;
    }
  }
  return out;
}

export function toolTaps(gear: Gear, ground: string): number | undefined {
  const n = toolGrounds(gear)[ground]?.hits;
  return typeof n === "number" && n >= 1 ? n : undefined;
}

export function cleanDefOf(gear: Gear, ground: string): CleanStyleDef {
  const base = eventsData.clean.styles[eventsData.ground[ground]!.clean_style];
  const o = toolGrounds(gear)[ground]?.clean;
  return o ? { brush: o.brush ?? base.brush, strength: o.strength ?? base.strength, follow: o.follow ?? base.follow } : base;
}

function gadgetEffects(gear: Gear, stat: string): unknown[] {
  return wornOfKind(gear, "gadget").flatMap((it) => (it.effect && it.effect.stat === stat ? [it.effect.value] : []));
}

export function gearStamina(gear: Gear): number {
  return gadgetEffects(gear, "sortie_stamina").reduce<number>((n, v) => n + (typeof v === "number" ? v : 0), 0);
}

export function gearShine(gear: Gear): number {
  return gadgetEffects(gear, "shine_items").reduce<number>((n, v) => n + (typeof v === "number" ? v : 0), 0);
}

export type EquipError = "bad_request";

export function equipSlot(
  gear: Gear,
  crabLevel: number,
  index: number,
  itemId: string | null,
  have: (itemId: string) => boolean,
): { ok: true; gear: Gear } | { ok: false; error: EquipError } {
  if (!Number.isInteger(index) || !isSlotOpen(index, crabLevel)) return { ok: false, error: "bad_request" };
  const slots = Array.from({ length: GEAR_SLOT_COUNT }, (_, i) => gear.slots[i] ?? null);
  if (itemId !== null) {
    if (!isGearItem(itemId) || !have(itemId)) return { ok: false, error: "bad_request" };
    const from = slots.findIndex((id, i) => id === itemId && i !== index);
    if (from >= 0) slots[from] = slots[index] ?? null;
  }
  slots[index] = itemId;
  while (slots.length > 0 && slots[slots.length - 1] === null) slots.pop();
  return { ok: true, gear: { slots } };
}
