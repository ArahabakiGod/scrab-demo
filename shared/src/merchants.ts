// Visiting merchants: who is here today, what they sell, what they want and at what price. Schedule, stock and orders are not stored but computed from the player seed and the day number, so server and client agree.

import { gameDayIndex, gameDayKey, nextGameDayStart } from "./clock";
import { getItem, merchantsData, statValue, type FriendshipBonusDef, type ItemDef, type MerchantDef, type RewardDef } from "./data";
import { createRng } from "./rng";
import type { SaveData } from "./save";

const rules = merchantsData.rules;

export function getMerchant(id: string): MerchantDef {
  const m = merchantsData.merchants.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown merchant: ${id}`);
  return m;
}


export interface MerchantDayLedger {
  sold: Record<string, number>;
  bought: Record<string, number>;
  done: string[];
  gift?: true;
}

export interface MerchantsState {
  friendship: Record<string, number>;
  trade: { day: string; byMerchant: Record<string, MerchantDayLedger> };
  rewards?: Record<string, number>;
}

export const emptyMerchantsState = (): MerchantsState => ({ friendship: {}, trade: { day: "", byMerchant: {} } });

export const emptyLedger = (): MerchantDayLedger => ({ sold: {}, bought: {}, done: [] });

export function ledgerOf(save: SaveData, merchantId: string): MerchantDayLedger {
  return save.merchants.trade.byMerchant[merchantId] ?? emptyLedger();
}

export function rollTrade(save: SaveData, now: number): SaveData {
  const day = gameDayKey(now, save.timezone.id);
  if (save.merchants.trade.day === day) return save;
  return { ...save, merchants: { ...save.merchants, trade: { day, byMerchant: {} } } };
}


const regulars = (level: number) => merchantsData.merchants.filter((m) => !m.rare && (m.unlock_level ?? 1) <= level);
const rares = () => merchantsData.merchants.filter((m) => m.rare);

function cycleOrders(seed: string, upTo: number, level: number): MerchantDef[][] {
  const orders: MerchantDef[][] = [];
  for (let c = 0; c <= upTo; c++) {
    const order = createRng(`merchants:${seed}:${c}`).shuffle(regulars(level));
    if (c === 0) {
      const i = order.findIndex((m) => m.id === rules.first_visitor);
      if (i > 0) [order[0], order[i]] = [order[i]!, order[0]!];
    } else if (order.length > 1 && order[0]!.id === orders[c - 1]![orders[c - 1]!.length - 1]!.id) {
      [order[0], order[1]] = [order[1]!, order[0]!];
    }
    orders.push(order);
  }
  return orders;
}

export function visitorOnDay(seed: string, dayIndex: number, level = 1): MerchantDef {
  const day = Math.max(0, Math.floor(dayIndex));
  const list = regulars(level);
  const cycle = Math.floor(day / list.length);
  const regular = cycleOrders(seed, cycle, level)[cycle]![day % list.length]!;

  const lastVisit = new Map<string, number>();
  for (let d = 1; d <= day; d++) {
    for (const m of rares()) {
      const last = lastVisit.get(m.id);
      if (last !== undefined && d - last < (m.cooldown_days ?? 1)) continue;
      if (createRng(`rare:${seed}:${m.id}:${d}`).next() >= (m.rare_chance ?? 0)) continue;
      lastVisit.set(m.id, d);
      if (d === day) return m;
      break;
    }
  }
  return regular;
}

export const merchantSeed = (save: SaveData): string => String(save.createdAt);

export const playerDayIndex = (save: SaveData, now: number): number => gameDayIndex(now, save.timezone.id, save.createdAt);

export function visitorNow(save: SaveData, now: number): MerchantDef {
  return visitorOnDay(merchantSeed(save), playerDayIndex(save, now), save.crab.level);
}

export const visitEndsAt = (save: SaveData, now: number): number => nextGameDayStart(now, save.timezone.id);

export interface ScheduleEntry {
  merchantId: string;
  inDays: number;
}

export function schedulePreview(save: SaveData, now: number): ScheduleEntry[] {
  const today = playerDayIndex(save, now);
  return Array.from({ length: rules.schedule_preview_days }, (_, i) => ({
    merchantId: visitorOnDay(merchantSeed(save), today + 1 + i, save.crab.level).id,
    inDays: 1 + i,
  }));
}


export const friendshipLevel = (points: number): number => rules.friendship_levels.filter((t) => points >= t).length;

export const friendshipOf = (save: SaveData, merchantId: string): number => save.merchants.friendship[merchantId] ?? 0;

export interface FriendshipEffects {
  discount: number;
  extraStock: number;
  gift: boolean;
}

export function friendshipEffects(level: number): FriendshipEffects {
  const reached = rules.friendship_bonuses.filter((b: FriendshipBonusDef) => b.level <= level);
  return {
    discount: Math.max(0, ...reached.map((b) => b.discount ?? 0)),
    extraStock: reached.reduce((sum, b) => sum + (b.extra_stock ?? 0), 0),
    gift: reached.some((b) => b.gift),
  };
}


export interface StockEntry {
  itemId: string;
  copies: number;
}

const stockSeed = (save: SaveData, merchantId: string, now: number, what: string) =>
  `${what}:${merchantSeed(save)}:${merchantId}:${gameDayKey(now, save.timezone.id)}`;

const copiesOf = (item: ItemDef) => (item.unique ? 1 : rules.stock_copies);

export function stockOfDay(save: SaveData, merchantId: string, now: number): StockEntry[] {
  const m = getMerchant(merchantId);
  const level = friendshipLevel(friendshipOf(save, merchantId));
  const rng = createRng(stockSeed(save, merchantId, now, "stock"));
  const pool = [...m.stock_pool];
  const size = Math.min(pool.length, m.stock_size + friendshipEffects(level).extraStock);
  const ids: string[] = [];
  while (ids.length < size) {
    const pick = rng.weighted(pool, (e) => e.weight);
    pool.splice(pool.indexOf(pick), 1);
    ids.push(pick.item);
  }
  for (const [lvl, itemId] of Object.entries(m.friendship_exclusives ?? {})) {
    if (Number(lvl) <= level && !ids.includes(itemId)) ids.push(itemId);
  }
  return ids.map((itemId) => ({ itemId, copies: copiesOf(getItem(itemId)) }));
}

export function stockLeft(save: SaveData, merchantId: string, itemId: string, now: number): number {
  const entry = stockOfDay(save, merchantId, now).find((e) => e.itemId === itemId);
  return entry ? Math.max(0, entry.copies - (ledgerOf(save, merchantId).bought[itemId] ?? 0)) : 0;
}

export function ordersOfDay(save: SaveData, merchantId: string, now: number): string[] {
  const m = getMerchant(merchantId);
  const rng = createRng(stockSeed(save, merchantId, now, "orders"));
  const [min, max] = rules.orders_per_visit;
  return rng.shuffle(m.wanted_pool).slice(0, Math.min(m.wanted_pool.length, rng.int(min, max)));
}

export function openOrders(save: SaveData, merchantId: string, now: number): string[] {
  const done = ledgerOf(save, merchantId).done;
  return ordersOfDay(save, merchantId, now).filter((id) => !done.includes(id));
}


export const canSellToMerchant = (itemId: string): boolean => !getItem(itemId).exclusive;

export function affinityOf(merchantId: string, itemId: string): number {
  const tags = getItem(itemId).tags;
  if (tags.length === 0) return 1;
  const m = getMerchant(merchantId);
  return tags.reduce((sum, t) => sum + (m.affinity[t] ?? 1), 0) / tags.length;
}

export interface SellContext {
  soldBefore?: number;
  wanted?: boolean;
  bonus?: number;
}

export function sellPrice(merchantId: string, itemId: string, ctx: SellContext = {}): number {
  const price =
    getItem(itemId).value *
    rules.sell_ratio *
    affinityOf(merchantId, itemId) *
    (ctx.wanted ? rules.wanted_multiplier : 1) *
    Math.pow(rules.saturation_per_copy, ctx.soldBefore ?? 0) *
    (1 + (ctx.bonus ?? 0));
  return Math.max(1, Math.round(price));
}

export function sellTotal(merchantId: string, itemId: string, count: number, ctx: SellContext = {}): number {
  let total = 0;
  for (let i = 0; i < count; i++) {
    total += sellPrice(merchantId, itemId, { ...ctx, soldBefore: (ctx.soldBefore ?? 0) + i, wanted: ctx.wanted && i === 0 });
  }
  return total;
}

export function buyPrice(itemId: string, discount = 0): number {
  return Math.max(1, Math.ceil(getItem(itemId).value * rules.buy_markup * (1 - discount)));
}


export const MAX_TRADE_COUNT = 999;

export interface SaleQuote {
  total: number;
  order: boolean;
}

export function quoteSale(save: SaveData, merchantId: string, itemId: string, count: number, now: number, bonus = 0): SaleQuote {
  const order = openOrders(save, merchantId, now).includes(itemId);
  const soldBefore = ledgerOf(save, merchantId).sold[itemId] ?? 0;
  return { total: sellTotal(merchantId, itemId, count, { soldBefore, wanted: order, bonus: bonus + statValue("sell_price_pct", save) }), order };
}

export const MAX_BUY_DISCOUNT = 0.5;

export function buyDiscount(save: SaveData, merchantId: string): number {
  const friendship = friendshipEffects(friendshipLevel(friendshipOf(save, merchantId))).discount;
  return Math.min(MAX_BUY_DISCOUNT, friendship + statValue("buy_discount_pct", save));
}

export function quoteBuy(save: SaveData, merchantId: string, itemId: string): number {
  return buyPrice(itemId, buyDiscount(save, merchantId));
}

export const friendshipForShells = (shells: number): number =>
  Math.floor(shells / rules.friendship_per_shells.per) * rules.friendship_per_shells.points;

export function friendshipGain(save: SaveData, points: number): number {
  return Math.round(points * (1 + statValue("friendship_pct", save)));
}

export function recordTrade(save: SaveData, merchantId: string, change: (ledger: MerchantDayLedger) => MerchantDayLedger, friendshipPoints: number): SaveData {
  const { friendship, trade } = save.merchants;
  return {
    ...save,
    merchants: {
      ...save.merchants,
      friendship: { ...friendship, [merchantId]: (friendship[merchantId] ?? 0) + friendshipPoints },
      trade: { ...trade, byMerchant: { ...trade.byMerchant, [merchantId]: change(ledgerOf(save, merchantId)) } },
    },
  };
}

export const ORDER_FRIENDSHIP = rules.friendship_per_order;


export function giftLevel(): number | null {
  const levels = rules.friendship_bonuses.filter((b) => b.gift).map((b) => b.level);
  return levels.length ? Math.min(...levels) : null;
}

export function giftOfDay(save: SaveData, merchantId: string, now: number): string | null {
  const from = giftLevel();
  if (from === null || friendshipLevel(friendshipOf(save, merchantId)) < from || ledgerOf(save, merchantId).gift) return null;
  const m = getMerchant(merchantId);
  const pool = (m.gift_pool ?? m.stock_pool).filter((e) => !getItem(e.item).unique && !getItem(e.item).exclusive);
  if (pool.length === 0) return null;
  return createRng(stockSeed(save, merchantId, now, "gift")).weighted(pool, (e) => e.weight).item;
}

export function markGift(save: SaveData, merchantId: string): SaveData {
  return recordTrade(save, merchantId, (l) => ({ ...l, gift: true }), 0);
}

export type FriendshipReward = RewardDef & { level: number };

export const friendshipRewards = (): FriendshipReward[] => [...(rules.friendship_rewards ?? [])].sort((a, b) => a.level - b.level);

export function friendshipRewardsDue(save: SaveData, merchantId: string): FriendshipReward[] {
  const level = friendshipLevel(friendshipOf(save, merchantId));
  const claimed = save.merchants.rewards?.[merchantId] ?? 0;
  return friendshipRewards().filter((r) => r.level > claimed && r.level <= level);
}

export function markFriendshipRewards(save: SaveData, merchantId: string, level: number): SaveData {
  return { ...save, merchants: { ...save.merchants, rewards: { ...save.merchants.rewards, [merchantId]: level } } };
}
