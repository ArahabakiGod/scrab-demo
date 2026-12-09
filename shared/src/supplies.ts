import { itemsData, type ItemDef } from "./data";
import { addEnergy, travelEnergyParams } from "./energy";
import { removeFromStorage } from "./inventory";
import type { SaveData } from "./save";
import type { Sortie } from "./sortie";

export const STAMINA_SUPPLY_STATS: readonly string[] = ["sortie_stamina_now", "sortie_stamina_pct_now"];

const supported = (item: ItemDef) => item.category === "consumable"
  && [...STAMINA_SUPPLY_STATS, "travel_energy"].includes(item.effect?.stat ?? "")
  && typeof item.effect?.value === "number" && item.effect.value > 0;

export function supplyStaminaGain(item: ItemDef, sortie: Pick<Sortie, "baseStamina" | "maxStamina">): number {
  const value = Number(item.effect?.value);
  if (!(value > 0)) return 0;
  if (item.effect?.stat === "sortie_stamina_now") return value;
  if (item.effect?.stat === "sortie_stamina_pct_now") return Math.max(1, Math.round((sortie.baseStamina ?? sortie.maxStamina) * value));
  return 0;
}

export const storedSupplyItems = () => itemsData.items.filter(supported).map((item) => item.id);

export function useStoredSupply(save: SaveData, sortieId: string, itemId: string, useId: string, now: number):
  { ok: true; save: SaveData } | { ok: false; error: "no_sortie" | "bad_request" | "not_enough" } {
  const sortie = save.sortie;
  if (!sortie || sortie.id !== sortieId) return { ok: false, error: "no_sortie" };
  const used = sortie.suppliesUsed ?? [];
  const receipt = used.find((entry) => entry.useId === useId);
  if (receipt) return receipt.itemId === itemId ? { ok: true, save } : { ok: false, error: "bad_request" };
  const item = itemsData.items.find((entry) => entry.id === itemId);
  if (!useId || !item || !supported(item)) return { ok: false, error: "bad_request" };
  const storage = removeFromStorage(save.storage, itemId, 1);
  if (!storage) return { ok: false, error: "not_enough" };
  const value = item.effect!.value as number;
  const nextSortie = { ...sortie, suppliesUsed: [...used, { useId, itemId }] };
  const gain = supplyStaminaGain(item, sortie);
  if (gain > 0) {
    nextSortie.stamina += gain;
    nextSortie.maxStamina += gain;
  }
  return { ok: true, save: {
    ...save, storage, sortie: nextSortie,
    ...(item.effect!.stat === "travel_energy" ? { travelEnergy: addEnergy(save.travelEnergy, travelEnergyParams(save), value, now) } : {}),
  } };
}
