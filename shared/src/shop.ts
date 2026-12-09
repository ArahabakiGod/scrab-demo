// Shop: gem packs and one-time bundles for money, energy, supplies and sparkles for gems. Pure logic without screens or payment; the server verifies purchases with the platform receipt.

import { gameDayKey } from "./clock";
import { shopData, type ShopGrant, type ShopOfferDef, type ShopProductDef, type ShopSectionDef } from "./data";
import { addEnergy, travelEnergyParams } from "./energy";
import { addToStorage, rolledPieces } from "./inventory";
import type { SaveData } from "./save";
import { stepAfterGift, tutorialStep } from "./tutorial";

export interface ShopState {
  day: string;
  bought: Record<string, number>;
  once: string[];
  orders: string[];
}

export const emptyShopState = (): ShopState => ({ day: "", bought: {}, once: [], orders: [] });

const productById = new Map(shopData.products.map((p) => [p.id, p]));
const offerById = new Map(shopData.offers.map((o) => [o.id, o]));

export const shopSections = (): ShopSectionDef[] => shopData.sections;
export const shopProducts = (): ShopProductDef[] => shopData.products;
export const shopOffers = (): ShopOfferDef[] => shopData.offers;
export const getProduct = (id: string): ShopProductDef | undefined => productById.get(id);
export const getOffer = (id: string): ShopOfferDef | undefined => offerById.get(id);

export function boughtToday(save: SaveData, offerId: string, now: number): number {
  return save.shop.day === gameDayKey(now, save.timezone.id) ? (save.shop.bought[offerId] ?? 0) : 0;
}

export function offerLeft(save: SaveData, offer: ShopOfferDef, now: number): number | null {
  if (offer.once && save.shop.once.includes(offer.id)) return 0;
  if (offer.daily === undefined) return offer.once ? 1 : null;
  return Math.max(0, offer.daily - boughtToday(save, offer.id, now));
}

export const offerVisible = (save: SaveData, offer: ShopOfferDef): boolean => !offer.tutorial || tutorialStep(save) === "gift";

export const productAvailable = (save: SaveData, product: ShopProductDef): boolean => !(product.once && save.shop.once.includes(product.id));

export function productBonus(product: ShopProductDef): number {
  const plain = (p: ShopProductDef) => !p.once && p.grant.pearls !== undefined && Object.keys(p.grant).length === 1;
  if (!plain(product)) return 0;
  const rates = shopData.products.filter(plain).map((p) => p.grant.pearls! / p.price_hint);
  const base = Math.min(...rates);
  return Math.max(0, Math.round(((product.grant.pearls! / product.price_hint) / base - 1) * 100));
}

export function applyGrant(save: SaveData, grant: ShopGrant, now: number, seed: string): SaveData {
  let storage = save.storage;
  for (const [itemId, count] of Object.entries(grant.items ?? {})) storage = addToStorage(storage, rolledPieces(itemId, count, `${seed}|${itemId}`));
  return {
    ...save,
    storage,
    currencies: { shells: save.currencies.shells + (grant.shells ?? 0), pearls: save.currencies.pearls + (grant.pearls ?? 0) },
    travelEnergy: grant.travel_energy ? addEnergy(save.travelEnergy, travelEnergyParams(save), grant.travel_energy, now) : save.travelEnergy,
    discovered: grant.items ? [...new Set([...save.discovered, ...Object.keys(grant.items)])] : save.discovered,
  };
}

function rollDay(save: SaveData, now: number): SaveData {
  const day = gameDayKey(now, save.timezone.id);
  return save.shop.day === day ? save : { ...save, shop: { ...save.shop, day, bought: {} } };
}

export type ShopFail = "bad_request" | "shop_limit" | "no_pearls";
export type ShopResult = { ok: true; save: SaveData; grant: ShopGrant } | { ok: false; error: ShopFail };

export function buyOffer(save: SaveData, offerId: string, now: number): ShopResult {
  const offer = getOffer(offerId);
  if (!offer) return { ok: false, error: "bad_request" };
  if (!offerVisible(save, offer)) return { ok: false, error: "shop_limit" };
  if (offerLeft(save, offer, now) === 0) return { ok: false, error: "shop_limit" };
  if (save.currencies.pearls < offer.cost) return { ok: false, error: "no_pearls" };
  const rolled = rollDay(save, now);
  const paid: SaveData = {
    ...rolled,
    currencies: { ...rolled.currencies, pearls: rolled.currencies.pearls - offer.cost },
    shop: {
      ...rolled.shop,
      bought: { ...rolled.shop.bought, [offer.id]: (rolled.shop.bought[offer.id] ?? 0) + 1 },
      once: offer.once ? [...rolled.shop.once, offer.id] : rolled.shop.once,
    },
  };
  const granted = applyGrant(paid, offer.grant, now, `shop|${save.player.uuid}|${offer.id}|${now}`);
  const done = offer.tutorial && granted.tutorial ? { ...granted, tutorial: { step: stepAfterGift(granted.tutorial.step) } } : granted;
  return { ok: true, save: done, grant: offer.grant };
}

export function creditPurchase(save: SaveData, product: ShopProductDef, orderKey: string, now: number): { save: SaveData; granted: boolean } {
  if (save.shop.orders.includes(orderKey)) return { save, granted: false };
  const shop = {
    ...save.shop,
    orders: [...save.shop.orders, orderKey],
    once: product.once && !save.shop.once.includes(product.id) ? [...save.shop.once, product.id] : save.shop.once,
  };
  return { save: applyGrant({ ...save, shop }, product.grant, now, `pay|${save.player.uuid}|${orderKey}`), granted: true };
}

