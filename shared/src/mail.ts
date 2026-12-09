// Mailbox: two sections, World (calendar parcels, season box, system parcels) and Friends (gifts between players). Both live in save.mail.

import { gameDayKey } from "./clock";
import { dailyData, getItem, itemsData, postcardData, socialData, statValue, type ShopGrant } from "./data";
import { addToStorage, freeCount, removeFromStorage } from "./inventory";
import { discover } from "./journal";
import type { SaveData } from "./save";
import { applyGrant } from "./shop";
import { awardSocial } from "./social-points";
import { bumpStat } from "./stats";
import type { ItemTraits } from "./traits";

const rules = socialData.mailbox;


export type MailFrom = "calendar" | "system";

export interface MailEntry {
  id: string;
  at: number;
  from: MailFrom;
  slot?: number;
  items?: Record<string, number>;
  box?: { season: string; options: string[] };
}

export interface MailGift {
  id: string;
  from: string;
  fromName: string | null;
  at: number;
  itemId?: string;
  traits?: ItemTraits;
  shells?: number;
  phrase?: string;
}

export interface MailSentState {
  day: string;
  sent: number;
  to: Record<string, number>;
}

export interface MailState {
  seq: number;
  world: MailEntry[];
  picks: Record<string, string[]>;
  friends: MailGift[];
  sent: MailSentState | null;
}

export const emptyMailState = (): MailState => ({ seq: 0, world: [], picks: {}, friends: [], sent: null });

export const hasMail = (save: SaveData): boolean => save.mail.world.length > 0 || save.mail.friends.length > 0;


export function addMail(save: SaveData, entry: Omit<MailEntry, "id">): { save: SaveData; id: string } {
  const seq = save.mail.seq + 1;
  const id = `m${seq}`;
  return { save: { ...save, mail: { ...save.mail, seq, world: [...save.mail.world, { ...entry, id }] } }, id };
}

export function boxChoices(save: SaveData, box: NonNullable<MailEntry["box"]>): string[] {
  const taken = save.mail.picks[box.season] ?? [];
  return box.options.filter((id) => !taken.includes(id));
}

export type MailFail = "mail_not_found" | "bad_request";
export type MailResult = { ok: true; save: SaveData; grant: ShopGrant } | { ok: false; error: MailFail };

const withoutEntry = (save: SaveData, id: string): SaveData => ({ ...save, mail: { ...save.mail, world: save.mail.world.filter((m) => m.id !== id) } });

export function claimMail(save: SaveData, id: string, now: number, pick?: string): MailResult {
  const entry = save.mail.world.find((m) => m.id === id);
  if (!entry) return { ok: false, error: "mail_not_found" };
  const seed = `mail|${save.player.uuid}|${entry.id}`;
  if (entry.box) {
    const choices = boxChoices(save, entry.box);
    if (choices.length === 0) {
      const g = dailyData.season_box.empty_grant;
      return { ok: true, save: applyGrant(withoutEntry(save, id), g, now, seed), grant: g };
    }
    if (!pick || !choices.includes(pick)) return { ok: false, error: "bad_request" };
    const picked = withoutEntry(save, id);
    const picks = { ...picked.mail.picks, [entry.box.season]: [...(picked.mail.picks[entry.box.season] ?? []), pick] };
    return { ok: true, save: applyGrant({ ...picked, mail: { ...picked.mail, picks } }, { items: { [pick]: 1 } }, now, seed), grant: { items: { [pick]: 1 } } };
  }
  if (pick !== undefined) return { ok: false, error: "bad_request" };
  const items = entry.items ?? {};
  return { ok: true, save: applyGrant(withoutEntry(save, id), { items }, now, seed), grant: { items } };
}

export function claimAllMail(save: SaveData, now: number): { save: SaveData; grant: ShopGrant } {
  let out = save;
  const items: Record<string, number> = {};
  for (const entry of save.mail.world) {
    if (entry.box) continue;
    const r = claimMail(out, entry.id, now);
    if (!r.ok) continue;
    out = r.save;
    for (const [k, n] of Object.entries(r.grant.items ?? {})) items[k] = (items[k] ?? 0) + n;
  }
  return { save: out, grant: { items } };
}


export interface MailOffer {
  itemId?: string;
  shells?: number;
  phrase?: string;
}

export type MailBlock =
  | "mail_locked"
  | "mail_recipient_locked"
  | "mail_self"
  | "mail_limit"
  | "mail_recipient_today"
  | "mail_not_giftable"
  | "mail_bad"
  | "not_enough"
  | "no_shells"
  | "mailbox_full";

export const mailUnlockLevel = (): number => rules.unlock_level;
export const mailUnlocked = (save: Pick<SaveData, "crab">): boolean => save.crab.level >= rules.unlock_level;

export function mailboxCapacity(save: SaveData): number {
  return Math.max(0, Math.floor(statValue(rules.capacity_stat, save)));
}

export const mailboxOf = (save: Pick<SaveData, "mail">): MailGift[] => save.mail.friends;

export const mailboxFull = (save: SaveData): boolean => mailboxOf(save).length >= mailboxCapacity(save);

export function sentToday(save: SaveData, now: number): MailSentState {
  const day = gameDayKey(now, save.timezone.id);
  const sent = save.mail.sent;
  return sent?.day === day ? sent : { day, sent: 0, to: {} };
}

function limitsFor(friend: boolean) {
  return friend ? { ...rules.rules.from_friends, per_recipient_per_day: Infinity, shells_max: Infinity } : rules.rules.from_strangers;
}

export function sendsLeft(save: SaveData, now: number, friend: boolean): number {
  return Math.max(0, limitsFor(friend).daily_send_limit - sentToday(save, now).sent);
}

const RARITY_ORDER = Object.keys(itemsData.rarities);

export function giftableItem(itemId: string, friend: boolean): boolean {
  const it = getItem(itemId);
  if (it.giftable === false) return false;
  const never = rules.rules.never_giftable;
  if (never.includes(it.rarity) || (it.exclusive && never.includes(`exclusive:${it.exclusive}`))) return false;
  return RARITY_ORDER.indexOf(it.rarity) <= RARITY_ORDER.indexOf(limitsFor(friend).max_rarity);
}

const PHRASES = new Set(postcardData.phrases.map((p) => p.id));

export function sendBlock(sender: SaveData, recipient: SaveData, offer: MailOffer, friend: boolean, now: number): MailBlock | null {
  if (!mailUnlocked(sender)) return "mail_locked";
  if (sender.player.uuid === recipient.player.uuid) return "mail_self";
  if (!mailUnlocked(recipient)) return "mail_recipient_locked";
  const hasItem = offer.itemId !== undefined, hasShells = offer.shells !== undefined;
  if (hasItem === hasShells) return "mail_bad";
  if (offer.phrase !== undefined && !PHRASES.has(offer.phrase)) return "mail_bad";
  const lim = limitsFor(friend);
  const today = sentToday(sender, now);
  if (today.sent >= lim.daily_send_limit) return "mail_limit";
  if ((today.to[recipient.player.uuid] ?? 0) >= lim.per_recipient_per_day) return "mail_recipient_today";
  if (hasItem) {
    if (!itemsData.items.some((i) => i.id === offer.itemId)) return "mail_bad";
    if (!giftableItem(offer.itemId!, friend)) return "mail_not_giftable";
    if (freeCount(sender, offer.itemId!) < 1) return "not_enough";
  } else {
    const n = offer.shells!;
    if (!Number.isInteger(n) || n < 1 || n > lim.shells_max) return "mail_bad";
    if (sender.currencies.shells < n) return "no_shells";
  }
  if (mailboxFull(recipient)) return "mailbox_full";
  return null;
}

export interface SendResult {
  sender: SaveData;
  recipient: SaveData;
  gift: MailGift;
  social: number;
}

export function sendGift(sender: SaveData, recipient: SaveData, offer: MailOffer, friend: boolean, now: number, id: string): SendResult | null {
  if (sendBlock(sender, recipient, offer, friend, now)) return null;
  let from = sender;
  const gift: MailGift = { id, from: sender.player.uuid, fromName: sender.crab.name, at: now, ...(offer.phrase ? { phrase: offer.phrase } : {}) };
  if (offer.itemId !== undefined) {
    const row = sender.storage.find((s) => s.itemId === offer.itemId)!;
    const storage = removeFromStorage(sender.storage, offer.itemId, 1, row.traits);
    if (!storage) return null;
    from = { ...from, storage };
    gift.itemId = offer.itemId;
    if (row.traits) gift.traits = row.traits;
  } else {
    from = { ...from, currencies: { ...from.currencies, shells: from.currencies.shells - offer.shells! } };
    gift.shells = offer.shells!;
  }
  const today = sentToday(sender, now);
  const to = recipient.player.uuid;
  from = { ...from, mail: { ...from.mail, sent: { day: today.day, sent: today.sent + 1, to: { ...today.to, [to]: (today.to[to] ?? 0) + 1 } } } };
  const awarded = awardSocial(bumpStat(from, "gifts_sent"), "gift_sent", now);
  return {
    sender: awarded.save,
    recipient: { ...recipient, mail: { ...recipient.mail, friends: [...mailboxOf(recipient), gift] } },
    gift,
    social: awarded.points,
  };
}

export function openGift(save: SaveData, id: string): { save: SaveData; gift: MailGift } | null {
  const gift = mailboxOf(save).find((g) => g.id === id);
  if (!gift) return null;
  const friends = mailboxOf(save).filter((g) => g.id !== id);
  let next: SaveData = { ...save, mail: { ...save.mail, friends } };
  if (gift.itemId) {
    next = discover({ ...next, storage: addToStorage(next.storage, [{ itemId: gift.itemId, count: 1, ...(gift.traits ? { traits: gift.traits } : {}) }]) }, "items", [gift.itemId]);
  } else if (gift.shells) {
    next = { ...next, currencies: { ...next.currencies, shells: next.currencies.shells + gift.shells } };
  }
  return { save: next, gift };
}
