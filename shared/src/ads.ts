import { gameDayKey } from "./clock";
import { rouletteAdsLeft, spinRoulette } from "./daily";
import { adsData, getItem, type AdDailyDef, type ShopGrant } from "./data";
import { addEnergy, travelEnergyParams } from "./energy";
import type { SaveData } from "./save";
import { applyGrant } from "./shop";
import { supplyStaminaGain } from "./supplies";

export interface AdsState {
  day: string;
  watched: Record<string, number>;
  seen: string[];
}

export const emptyAdsState = (): AdsState => ({ day: "", watched: {}, seen: [] });

export const ADS_SEEN_MAX = 50;

export const SUPPLY_PLACEMENT = "supply";
export const ROULETTE_PLACEMENT = "roulette";

export type AdTarget = { kind: "daily"; id: string } | { kind: "supply"; itemId: string } | { kind: "roulette" };

export type AdReward = ShopGrant & { sortie_stamina?: number;  roulette_slot?: number };

export type AdFail = "bad_request" | "ad_limit" | "no_sortie";

export const adDailyList = (): AdDailyDef[] => adsData.daily;
export const getAdDaily = (id: string): AdDailyDef | undefined => adsData.daily.find((d) => d.id === id);
export const supplyAdItems = (): string[] => adsData.supply.items;

export function adTarget(placement: string, itemId?: string): AdTarget | null {
  if (placement === ROULETTE_PLACEMENT) return itemId === undefined ? { kind: "roulette" } : null;
  if (placement === SUPPLY_PLACEMENT) return itemId && supplyAdItems().includes(itemId) ? { kind: "supply", itemId } : null;
  return itemId === undefined && getAdDaily(placement) ? { kind: "daily", id: placement } : null;
}

export const adRequestOf = (target: AdTarget): { placement: string; itemId?: string } =>
  target.kind === "daily" ? { placement: target.id } : target.kind === "roulette" ? { placement: ROULETTE_PLACEMENT } : { placement: SUPPLY_PLACEMENT, itemId: target.itemId };

export function watchedToday(save: SaveData, id: string, now: number): number {
  return save.ads.day === gameDayKey(now, save.timezone.id) ? (save.ads.watched[id] ?? 0) : 0;
}

export function dailyLeft(save: SaveData, def: AdDailyDef, now: number): number {
  return Math.max(0, def.limit - watchedToday(save, def.id, now));
}

export const supplyTaken = (save: SaveData, itemId: string): boolean => !!save.sortie?.ads?.includes(itemId);

export function adBlock(save: SaveData, target: AdTarget, now: number): AdFail | null {
  if (target.kind === "daily") {
    const def = getAdDaily(target.id);
    return !def ? "bad_request" : dailyLeft(save, def, now) === 0 ? "ad_limit" : null;
  }
  if (target.kind === "roulette") return rouletteAdsLeft(save, now) === 0 ? "ad_limit" : null;
  if (!supplyAdItems().includes(target.itemId)) return "bad_request";
  if (!save.sortie) return "no_sortie";
  return supplyTaken(save, target.itemId) ? "ad_limit" : null;
}

export type AdResult = { ok: true; save: SaveData; reward: AdReward } | { ok: false; error: AdFail };

export function applyAd(save: SaveData, target: AdTarget, now: number, adKey: string): AdResult {
  if (save.ads.seen.includes(adKey)) return { ok: true, save, reward: {} };
  const block = adBlock(save, target, now);
  if (block) return { ok: false, error: block };
  const day = gameDayKey(now, save.timezone.id);
  const fresh = save.ads.day === day;
  const ads = (watched: Record<string, number>): AdsState => ({ day, watched, seen: [...save.ads.seen, adKey].slice(-ADS_SEEN_MAX) });

  if (target.kind === "daily") {
    const def = getAdDaily(target.id)!;
    const watched = { ...(fresh ? save.ads.watched : {}), [def.id]: (fresh ? (save.ads.watched[def.id] ?? 0) : 0) + 1 };
    return { ok: true, save: { ...applyGrant(save, def.grant, now, `ad|${save.player.uuid}|${adKey}`), ads: ads(watched) }, reward: def.grant };
  }

  if (target.kind === "roulette") {
    const r = spinRoulette(save, now, false);
    if (!r.ok) return { ok: false, error: "ad_limit" };
    return { ok: true, save: { ...r.save, ads: ads(fresh ? save.ads.watched : {}) }, reward: { ...r.grant, roulette_slot: r.slot } };
  }

  const effect = getItem(target.itemId).effect;
  const sortie = save.sortie!;
  const value = Number(effect?.value);
  const taken = [...(sortie.ads ?? []), target.itemId];
  const gain = supplyStaminaGain(getItem(target.itemId), sortie);
  if (gain > 0) {
    return {
      ok: true,
      save: { ...save, ads: ads(fresh ? save.ads.watched : {}), sortie: { ...sortie, stamina: sortie.stamina + gain, maxStamina: sortie.maxStamina + gain, ads: taken } },
      reward: { sortie_stamina: gain },
    };
  }
  if (effect?.stat === "travel_energy" && value > 0) {
    return {
      ok: true,
      save: { ...save, ads: ads(fresh ? save.ads.watched : {}), travelEnergy: addEnergy(save.travelEnergy, travelEnergyParams(save), value, now), sortie: { ...sortie, ads: taken } },
      reward: { travel_energy: value },
    };
  }
  return { ok: false, error: "bad_request" };
}
