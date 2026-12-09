// Player commands as pure functions: save and time in, new save or a refusal out. HTTP, tokens and storage are in app.ts; this file holds only the game rules that cannot be trusted to the client.

import type { ApiErrorCode, HomeArrangeRequest, HomeDecorRequest, SaveSummary } from "@scrab/shared/api";
import { getEvent, itemsData, socialData, statValue, type JournalSectionId, type ShopGrant } from "@scrab/shared/data";
import { adBlock, adTarget, applyAd, type AdReward, type AdTarget } from "@scrab/shared/ads";
import { applyHint, expeditionStamina, expeditionTravelCost, findsLeft, isSiteActive, isSiteDepleted, remainingCount } from "@scrab/shared/digsite";
import { activeGear, equipSlot, GEAR_SLOT_LEVELS, gearShine, gearStamina } from "@scrab/shared/gear";
import { applyHomeOp, applyHomeOps, currentHomeId, placedTotal } from "@scrab/shared/home";
import { spendEnergy, travelEnergyParams } from "@scrab/shared/energy";
import { addToStorage, freeCount, removeFromStorage, rolledPieces } from "@scrab/shared/inventory";
import { cleanTraits, type PartPiece } from "@scrab/shared/traits";
import { applyCraft, cleanPicks, craftBlock, craftMaster, getRecipe, hasSlots, MAX_CRAFT_BATCH, recipeFee, recipeYield, workshopOpen } from "@scrab/shared/crafting";
import { applyReward, claimReward, discover, journalEntries, regionOfZone } from "@scrab/shared/journal";
import {
  canSellToMerchant, friendshipForShells, friendshipGain, friendshipRewardsDue, giftOfDay, ledgerOf, markFriendshipRewards, markGift, MAX_TRADE_COUNT, ORDER_FRIENDSHIP,
  quoteBuy, quoteSale, recordTrade, stockLeft, visitorNow,
} from "@scrab/shared/merchants";
import { addXp, cleanCrabName, renameCost, sortieXp, validCrabName } from "@scrab/shared/crab";
import { applyProfileChoice, type CrabProfile } from "@scrab/shared/profile";
import { validAppearance, type CrabAppearance } from "@scrab/shared/appearance";
import { buyUpgrade, learnPerk, resetPerks } from "@scrab/shared/progress";
import { createRng } from "@scrab/shared/rng";
import { createNewSave, type PlayerIdentity, type SaveData } from "@scrab/shared/save";
import { buyOffer, creditPurchase, getProduct } from "@scrab/shared/shop";
import { buySeasonItem, claimDaily, spinRoulette } from "@scrab/shared/daily";
import { claimAllMail, claimMail } from "@scrab/shared/mail";
import { mergeSummaryItems, replaySortie, returnHome, siteLayout, sortieSite, type Sortie, type SortieAction, type SortieSummary } from "@scrab/shared/sortie";
import { sieveFinish } from "@scrab/shared/sieve";
import {
  lessonGoalsMet, lessonOfEvent, lessonOfStep, stepAfterCraft, stepAfterEquip, stepAfterLesson, tutorialStep, type TutorialStep,
} from "@scrab/shared/tutorial";
import { isHomePrivacy, type HomePrivacy } from "@scrab/shared/visit";
import { catchUp } from "./world";
import { useStoredSupply } from "@scrab/shared/supplies";
import { applyTideChart } from "@scrab/shared/tide";
import { donateBlock, donateToSet } from "@scrab/shared/collections";
import { bumpStat } from "@scrab/shared/stats";

export function consumeSupply(save: SaveData, sortieId: string, itemId: string, useId: string, now: number): Result {
  return useStoredSupply(save, sortieId, itemId, useId, now);
}

export function useTideChart(save: SaveData, itemId: string, regionId: string, useId: string, now: number): Result {
  const r = applyTideChart(save, itemId, regionId, useId);
  if (!r.ok) return fail(r.error);
  return { ok: true, save: r.repeat ? r.save : catchUp(r.save, now, r.gone) };
}

export type Result<T = object> = ({ ok: true; save: SaveData } & T) | { ok: false; error: ApiErrorCode };

const fail = (error: ApiErrorCode) => ({ ok: false, error }) as const;

export function publicSave(save: SaveData): SaveData {
  const sites = Object.fromEntries(Object.entries(save.sites).map(([id, site]) => [id, (site.visits ?? 0) > 0 ? site : { ...site, seed: "" }]));
  return { ...save, sites };
}

export function newPlayer(now: number, timezone: string, player?: PlayerIdentity): SaveData {
  return catchUp(createNewSave(now, timezone, player), now);
}

export function setCrabName(save: SaveData, raw: string): Result {
  const name = cleanCrabName(raw);
  if (save.crab.name !== null || !validCrabName(name)) return fail("bad_name");
  return { ok: true, save: { ...save, crab: { ...save.crab, name } } };
}

export function renameCrab(save: SaveData, raw: string): Result {
  const name = cleanCrabName(raw);
  if (save.crab.name === null || !validCrabName(name)) return fail("bad_name");
  if (name === save.crab.name) return fail("name_same");
  const cost = renameCost(save);
  if (save.currencies.pearls < cost) return fail("no_pearls");
  return {
    ok: true,
    save: {
      ...save,
      crab: { ...save.crab, name, renames: (save.crab.renames ?? 0) + 1 },
      currencies: { ...save.currencies, pearls: save.currencies.pearls - cost },
    },
  };
}

export function setProfile(save: SaveData, patch: Partial<CrabProfile>): Result {
  if (save.crab.name === null) return fail("bad_request");
  const next = applyProfileChoice(save.crab, patch);
  if (!next) return fail("bad_request");
  return { ok: true, save: { ...save, crab: { ...save.crab, profile: next } } };
}

export function setAppearance(save: SaveData, appearance: CrabAppearance): Result {
  if (save.sortie) return fail("sortie_active");
  if (save.crab.name === null || !validAppearance(save, appearance)) return fail("bad_request");
  return { ok: true, save: { ...save, crab: { ...save.crab, appearance: { ...appearance } } } };
}

export function startSortie(save: SaveData, siteId: string, now: number, id: string): Result<{ sortie: Sortie }> {
  if (save.sortie) return fail("sortie_active");
  const site = save.sites[siteId];
  if (!site || !isSiteActive(site, now)) return fail("no_site");
  const layout = siteLayout(site);
  if (isSiteDepleted(layout, site)) return fail("site_empty");
  const params = travelEnergyParams(save);
  const spent = spendEnergy(save.travelEnergy, params, expeditionTravelCost(), now);
  if (!spent) return fail("no_energy");
  const freeTrip = createRng(`trip|${id}`).next() < statValue("free_trip_chance", save);
  const gear = activeGear(save.gear, save.crab.level);
  const stamina = expeditionStamina(site.eventId, statValue("sortie_stamina", save), gearStamina(gear));
  const strike = { strong: statValue("strong_hit_chance", save), free: statValue("free_hit_chance", save) };
  const lesson = lessonOfEvent(site.eventId);
  const sortie: Sortie = {
    id,
    zoneId: site.zoneId,
    siteId: site.id,
    stamina,
    maxStamina: stamina,
    baseStamina: stamina,
    hints: lesson?.hints ?? statValue("dig_hints", save),
    ...(lesson?.sieve ? { sieveFill: lesson.sieve.layers_per_fill } : {}),
    ...(lesson?.sieve?.first_loot ? { sieveFirst: lesson.sieve.first_loot } : {}),
    gear,
    ...(strike.strong > 0 || strike.free > 0 ? { strike } : {}),
    ...(freeTrip ? { freeTrip: true as const } : {}),
    found: [],
  };
  let started = { ...site, visits: (site.visits ?? 0) + 1 };
  const shine = gearShine(gear) + statValue("start_shine", save);
  for (let i = 0; i < shine; i++) {
    const hint = applyHint(layout, started, 1);
    if (hint.ok) started = hint.site;
  }
  const sites = { ...save.sites, [site.id]: started };
  const region = regionOfZone(site.zoneId);
  const next = discover({ ...save, travelEnergy: freeTrip ? save.travelEnergy : spent, sites, sortie }, "region", region ? [region] : []);
  return { ok: true, save: next, sortie };
}

export function finishSortie(save: SaveData, sortieId: string, actions: readonly SortieAction[]): Result<{ summary: SortieSummary }> {
  if (save.sortie?.id !== sortieId) {
    if (save.lastSortie?.id === sortieId) return { ok: true, save, summary: save.lastSortie.summary };
    return fail("no_sortie");
  }
  const played = replaySortie(save, save.sortie, actions);
  let next = played.save;
  let summary: SortieSummary = { items: [] };
  const site = sortieSite(played.save, played.sortie);
  if (site) {
    const layout = siteLayout(site);
    const finds = played.sortie.found.filter((idx) => remainingCount(site, layout, idx) > 0).map((idx) => layout.items[idx]!.itemId);
    const gain = sortieXp({
      size: getEvent(site.eventId).size,
      difficulty: site.difficulty,
      digs: actions.slice(0, played.applied).filter((a) => a.t === "dig").length,
      firstVisit: (site.visits ?? 0) <= 1,
      cleared: finds.length > 0 && findsLeft(layout, site, played.sortie.found) === 0,
      finds,
      known: save.discovered, // сохранение до повтора: во время вылазки откапывание отмечается в копии, а не здесь
      bonusPct: statValue("xp_pct", save),
    });
    const lesson = lessonOfEvent(site.eventId);
    const passed = lesson && lessonOfStep(tutorialStep(save))?.id === lesson.id && lessonGoalsMet(lesson, layout, site, played.sortie.found) ? lesson : null;
    const r = returnHome(layout, site, played.sortie.found, next.storage);
    next = {
      ...next,
      storage: r.storage,
      sites: { ...next.sites, [played.sortie.siteId]: r.site },
      discovered: [...new Set([...next.discovered, ...r.carried.map((c) => c.itemId)])],
    };
    if (gain.trip > 0) next = bumpStat(bumpStat(next, "sorties"), `event:${site.eventId}`);
    next = bumpStat(next, "finds", played.sortie.found.filter((idx) => remainingCount(site, layout, idx) > 0).length);
    if (!isSiteDepleted(layout, site) && isSiteDepleted(layout, r.site)) next = bumpStat(next, "sites_cleared");
    if (passed) next = passLesson(next, passed.reward.shells, played.sortie.siteId);
    const sieve = sieveFinish(next, played.sortie);
    next = sieve.save;
    const leveled = addXp(next, gain.total);
    next = leveled.save;
    summary = {
      items: mergeSummaryItems([...r.items, ...sieve.items]),
      xp: { ...gain, levelFrom: leveled.from, levelTo: leveled.to },
      ...(sieve.shells > 0 ? { shells: sieve.shells } : {}),
    };
  }
  return { ok: true, save: { ...next, sortie: null, lastSortie: { id: sortieId, summary } }, summary };
}

function passLesson(save: SaveData, shells: number, siteId: string): SaveData {
  const { [siteId]: _done, ...sites } = save.sites;
  return {
    ...save,
    sites,
    currencies: { ...save.currencies, shells: save.currencies.shells + shells },
    tutorial: { step: stepAfterLesson(tutorialStep(save)) },
  };
}

export function claimJournalReward(save: SaveData, section: JournalSectionId, at: number): Result {
  const next = claimReward(save, section, at);
  return next ? { ok: true, save: next } : fail("not_claimable");
}

export function meetNpc(save: SaveData, npc: string): Result {
  if (!journalEntries("npc").includes(npc)) return fail("bad_request");
  return { ok: true, save: discover(save, "npc", [npc]) };
}


function checkTrade(save: SaveData, now: number, merchantId: string, itemId: string, count: number): ApiErrorCode | null {
  if (save.sortie) return "sortie_active";
  if (!Number.isInteger(count) || count < 1 || count > MAX_TRADE_COUNT) return "bad_request";
  if (!itemsData.items.some((i) => i.id === itemId)) return "bad_request";
  if (visitorNow(save, now).id !== merchantId) return "merchant_gone";
  return null;
}

export function sellToMerchant(save: SaveData, now: number, merchantId: string, itemId: string, count: number): Result<{ shells: number; order: boolean }> {
  const bad = checkTrade(save, now, merchantId, itemId, count);
  if (bad) return fail(bad);
  const ledger = ledgerOf(save, merchantId);
  if (!canSellToMerchant(itemId) || (ledger.bought[itemId] ?? 0) > 0) return fail("not_for_sale");
  if (freeCount(save, itemId) < count) return fail("not_enough");

  const { total, order } = quoteSale(save, merchantId, itemId, count, now);
  const storage = removeFromStorage(save.storage, itemId, count)!;
  const traded = recordTrade(
    save,
    merchantId,
    (l) => ({ ...l, sold: { ...l.sold, [itemId]: (l.sold[itemId] ?? 0) + count }, done: order ? [...l.done, itemId] : l.done }),
    friendshipGain(save, friendshipForShells(total) + (order ? ORDER_FRIENDSHIP : 0)),
  );
  const next = bumpStat(discover({ ...traded, storage, currencies: { ...save.currencies, shells: save.currencies.shells + total } }, "npc", [merchantId]), "shells_earned", total);
  return { ok: true, save: next, shells: total, order };
}

export function buyFromMerchant(save: SaveData, now: number, merchantId: string, itemId: string, count: number): Result<{ shells: number; order: boolean }> {
  const bad = checkTrade(save, now, merchantId, itemId, count);
  if (bad) return fail(bad);
  if (stockLeft(save, merchantId, itemId, now) < count) return fail("sold_out");
  const cost = quoteBuy(save, merchantId, itemId) * count;
  if (save.currencies.shells < cost) return fail("no_shells");

  const traded = recordTrade(save, merchantId, (l) => ({ ...l, bought: { ...l.bought, [itemId]: (l.bought[itemId] ?? 0) + count } }), friendshipGain(save, friendshipForShells(cost)));
  const next = discover(
    { ...traded, storage: addToStorage(save.storage, rolledPieces(itemId, count, `buy|${save.player.uuid}|${merchantId}|${now}`)), currencies: { ...save.currencies, shells: save.currencies.shells - cost } },
    "npc",
    [merchantId],
  );
  return { ok: true, save: next, shells: cost, order: false };
}

export function claimMerchantGift(save: SaveData, now: number, merchantId: string): Result<{ itemId: string }> {
  if (save.sortie) return fail("sortie_active");
  if (visitorNow(save, now).id !== merchantId) return fail("merchant_gone");
  const itemId = giftOfDay(save, merchantId, now);
  if (!itemId) return fail("not_claimable");
  const given = markGift(save, merchantId);
  const storage = addToStorage(given.storage, rolledPieces(itemId, 1, `gift|${save.player.uuid}|${merchantId}|${given.merchants.trade.day}`));
  const next = discover(discover({ ...given, storage }, "items", [itemId]), "npc", [merchantId]);
  return { ok: true, save: next, itemId };
}

export function claimFriendshipRewards(save: SaveData, now: number, merchantId: string): Result<{ shells: number; pearls: number; items: string[]; level: number }> {
  if (save.sortie) return fail("sortie_active");
  if (visitorNow(save, now).id !== merchantId) return fail("merchant_gone");
  const due = friendshipRewardsDue(save, merchantId);
  if (due.length === 0) return fail("not_claimable");
  let next = save;
  for (const r of due) next = applyReward(next, r);
  const level = due[due.length - 1]!.level;
  next = markFriendshipRewards(next, merchantId, level);
  return {
    ok: true,
    save: next,
    shells: due.reduce((n, r) => n + (r.shells ?? 0), 0),
    pearls: due.reduce((n, r) => n + (r.pearls ?? 0), 0),
    items: due.flatMap((r) => r.items ?? []),
    level,
  };
}

export function donateToCollection(save: SaveData, itemId: string): Result<{ setId: string; completed: boolean; xp: number; levelFrom: number; levelTo: number }> {
  if (save.sortie) return fail("sortie_active");
  if (!itemsData.items.some((i) => i.id === itemId)) return fail("bad_request");
  const block = donateBlock(save, itemId);
  if (block) return fail(block);
  const r = donateToSet(save, itemId)!;
  return { ok: true, save: r.save, setId: r.setId, completed: r.completed, xp: r.xp, levelFrom: r.levelFrom, levelTo: r.levelTo };
}


export function craftItem(save: SaveData, now: number, recipeId: string, count: number, picks?: unknown): Result<{ itemId: string; count: number; shells: number }> {
  if (save.sortie) return fail("sortie_active");
  if (!Number.isInteger(count) || count < 1 || count > MAX_CRAFT_BATCH) return fail("bad_request");
  const recipe = getRecipe(recipeId);
  if (!recipe) return fail("bad_request");
  if (!workshopOpen(save)) return fail("recipe_locked");
  let chosen: PartPiece[] = [];
  if (hasSlots(recipe)) {
    const clean = count === 1 ? cleanPicks(recipe, picks) : null;
    if (!clean) return fail("bad_request");
    chosen = clean;
  } else if (picks !== undefined && !(Array.isArray(picks) && picks.length === 0)) return fail("bad_request");
  const block = craftBlock(save, recipe, count, hasSlots(recipe) ? chosen : undefined);
  if (block) return fail(block);
  const crafted = applyCraft(save, recipe, count, `craft|${save.player.uuid}|${recipe.id}|${now}`, chosen);
  const found = discover(crafted, "npc", [craftMaster().id]);
  const step: TutorialStep = tutorialStep(found);
  const after = stepAfterCraft(step, recipe.id);
  const next = bumpStat(after === step ? found : { ...found, tutorial: { step: after } }, "crafted", recipeYield(recipe) * count);
  return { ok: true, save: next, itemId: recipe.result, count: recipeYield(recipe) * count, shells: recipeFee(recipe, save) * count };
}


export function buyUpgradeLevel(save: SaveData, now: number, trackId: string): Result<{ cost: number }> {
  if (save.sortie) return fail("sortie_active");
  const r = buyUpgrade(save, trackId, now);
  return r.ok ? { ok: true, save: r.save, cost: r.cost } : fail(r.error);
}

export function learnPerkRank(save: SaveData, now: number, perkId: string): Result<{ cost: number }> {
  if (save.sortie) return fail("sortie_active");
  const r = learnPerk(save, perkId, now);
  return r.ok ? { ok: true, save: r.save, cost: r.cost } : fail(r.error);
}

export function resetPerkRanks(save: SaveData, now: number): Result<{ cost: number }> {
  if (save.sortie) return fail("sortie_active");
  const r = resetPerks(save, now);
  return r.ok ? { ok: true, save: r.save, cost: r.cost } : fail(r.error);
}


export function buyShopOffer(save: SaveData, now: number, offerId: string): Result<{ grant: ShopGrant; granted: boolean }> {
  if (save.sortie) return fail("sortie_active");
  const r = buyOffer(save, offerId, now);
  return r.ok ? { ok: true, save: r.save, grant: r.grant, granted: true } : fail(r.error);
}

export function creditShopPurchase(save: SaveData, now: number, productId: string, orderKey: string): Result<{ grant: ShopGrant; granted: boolean }> {
  const product = getProduct(productId);
  if (!product) return fail("bad_request");
  const r = creditPurchase(save, product, orderKey, now);
  return { ok: true, save: r.save, grant: product.grant, granted: r.granted };
}


export function claimDailyReward(save: SaveData, now: number): Result<{ slot: number; grant: ShopGrant; mailId: string | null }> {
  const r = claimDaily(save, now);
  return r.ok ? { ok: true, save: r.save, slot: r.slot, grant: r.grant, mailId: r.mailId } : fail(r.error);
}

export function spinRouletteFree(save: SaveData, now: number): Result<{ slot: number; grant: ShopGrant }> {
  const r = spinRoulette(save, now, true);
  return r.ok ? { ok: true, save: r.save, slot: r.slot, grant: r.grant } : fail(r.error);
}

export function claimMailEntry(save: SaveData, now: number, id: string | undefined, pick: string | undefined): Result<{ grant: ShopGrant }> {
  if (id === undefined) {
    if (pick !== undefined) return fail("bad_request");
    const all = claimAllMail(save, now);
    return { ok: true, save: all.save, grant: all.grant };
  }
  const r = claimMail(save, id, now, pick);
  return r.ok ? { ok: true, save: r.save, grant: r.grant } : fail(r.error);
}

export function buySeasonOffer(save: SaveData, now: number, itemId: string): Result<{ grant: ShopGrant; granted: boolean }> {
  if (save.sortie) return fail("sortie_active");
  const r = buySeasonItem(save, now, itemId);
  return r.ok ? { ok: true, save: r.save, grant: r.grant, granted: true } : fail(r.error);
}


export function checkAd(save: SaveData, now: number, placement: string, itemId: string | undefined): Result<{ target: AdTarget }> {
  const target = adTarget(placement, itemId);
  if (!target) return fail("bad_request");
  const block = adBlock(save, target, now);
  return block ? fail(block) : { ok: true, save, target };
}

export function claimAd(save: SaveData, now: number, target: AdTarget, adKey: string, sortieId: string | undefined): Result<{ reward: AdReward; granted: boolean }> {
  if (save.ads.seen.includes(adKey)) return { ok: true, save, reward: {}, granted: false };
  if (target.kind === "supply" && save.sortie?.id !== sortieId) return fail("ad_invalid");
  const r = applyAd(save, target, now, adKey);
  return r.ok ? { ok: true, save: r.save, reward: r.reward, granted: true } : fail(r.error);
}

export function devRefillEnergy(save: SaveData, now: number): Result {
  return { ok: true, save: { ...save, travelEnergy: { value: travelEnergyParams(save).max, updatedAt: now } } };
}

export function devRefreshSites(save: SaveData, now: number): Result {
  const sites = Object.fromEntries(Object.entries(save.sites).filter(([id]) => id === save.sortie?.siteId));
  return { ok: true, save: catchUp({ ...save, sites }, now) };
}

export function equipGear(save: SaveData, index: number, itemId: string | null): Result {
  if (save.sortie) return fail("sortie_active");
  const r = equipSlot(save.gear, save.crab.level, index, itemId, (id) => save.storage.some((s) => s.itemId === id && s.count > 0));
  if (!r.ok) return fail(r.error);
  const step = tutorialStep(save);
  const after = stepAfterEquip(step, itemId);
  const tutorial = after === step ? {} : { tutorial: { step: after } };
  return { ok: true, save: { ...save, gear: r.gear, ...tutorial } };
}

export function arrangeHome(save: SaveData, req: HomeDecorRequest): Result {
  if (save.sortie) return fail("sortie_active");
  const r = applyHomeOp(save, currentHomeId(save), req, cleanTraits);
  return r.ok ? { ok: true, save: r.save } : fail(r.error);
}

export function arrangeHomeOps(save: SaveData, req: HomeArrangeRequest): Result {
  if (save.sortie) return fail("sortie_active");
  const r = applyHomeOps(save, currentHomeId(save), req.ops, cleanTraits);
  return r.ok ? { ok: true, save: r.save } : fail(r.error);
}

export function devGiveGear(save: SaveData): Result {
  const gearItems = itemsData.items.filter((i) => i.category === "upgrade" && i.claw);
  const storage = [...save.storage];
  for (const it of gearItems) if (!storage.some((s) => s.itemId === it.id)) storage.push({ itemId: it.id, count: 1 });
  const level = Math.max(save.crab.level, GEAR_SLOT_LEVELS[GEAR_SLOT_LEVELS.length - 1]!);
  return { ok: true, save: { ...save, storage, crab: { ...save.crab, level } } };
}

export function resetPlayer(save: SaveData, now: number): Result {
  return { ok: true, save: newPlayer(now, save.timezone.id, save.player) };
}


export function needsIdentity(save: SaveData): boolean {
  return !save.player.uuid || !save.player.friendCode;
}

export function saveSummary(save: SaveData): SaveSummary {
  return {
    name: save.crab.name,
    level: save.crab.level,
    items: save.storage.reduce((n, s) => n + s.count, 0) + placedTotal(save),
    discovered: save.discovered.length,
    createdAt: save.createdAt,
    lastSeenAt: save.lastSeenAt,
  };
}

export function isFreshSave(save: SaveData): boolean {
  return (
    save.crab.name === null &&
    save.crab.level <= 1 &&
    save.crab.xp === 0 &&
    save.storage.length === 0 &&
    save.discovered.length === 0 &&
    save.sortie === null &&
    save.lastSortie === null &&
    Object.keys(save.journal.cleared).length === 0
  );
}

export type GoogleDecision = "create" | "link" | "already" | "switch" | "conflict" | "other";

export function decideGoogleSignIn(current: { id: string; save: SaveData } | null, accountId: string | null): GoogleDecision {
  if (!current) return accountId ? "switch" : "create";
  if (accountId === current.id) return "already";
  const linked = current.save.player.linked.google !== null;
  if (!accountId) return linked ? "other" : "link";
  if (linked || isFreshSave(current.save)) return "switch";
  return "conflict";
}

export function withGoogleLink(save: SaveData, at: number | null): SaveData {
  return { ...save, player: { ...save.player, linked: { ...save.player.linked, google: at } } };
}


export interface SocialLink {
  uuid: string;
  at: number;
}

export interface HomeLikes {
  total: number;
  day: string;
  today: string[];
}

export interface SocialDoc {
  friends: SocialLink[];
  incoming: SocialLink[];
  outgoing: SocialLink[];
  likes: HomeLikes;
}

export const emptySocial = (): SocialDoc => ({ friends: [], incoming: [], outgoing: [], likes: { total: 0, day: "", today: [] } });

export function normalizeSocial(raw: Partial<SocialDoc>): SocialDoc {
  return { ...emptySocial(), ...raw };
}

export interface SocialParty {
  uuid: string;
  level: number;
  social: SocialDoc;
}

export type SocialResult = { ok: true; me: SocialDoc; them: SocialDoc; accepted: boolean } | { ok: false; error: ApiErrorCode };

const has = (links: readonly SocialLink[], uuid: string) => links.some((l) => l.uuid === uuid);
const without = (links: readonly SocialLink[], uuid: string) => links.filter((l) => l.uuid !== uuid);

export function friendsUnlocked(level: number): boolean {
  return level >= socialData.friends.unlock_level;
}

function befriend(me: SocialParty, them: SocialParty, now: number): SocialResult {
  const { max_friends } = socialData.friends;
  if (me.social.friends.length >= max_friends) return fail("friends_full");
  if (them.social.friends.length >= max_friends || !friendsUnlocked(them.level)) return fail("friend_unavailable");
  const clean = (d: SocialDoc, other: string): SocialDoc => ({
    ...d,
    friends: [...without(d.friends, other), { uuid: other, at: now }],
    incoming: without(d.incoming, other),
    outgoing: without(d.outgoing, other),
  });
  return { ok: true, me: clean(me.social, them.uuid), them: clean(them.social, me.uuid), accepted: true };
}

export function sendFriendRequest(me: SocialParty, them: SocialParty | null, now: number): SocialResult {
  const { max_friends, max_pending_requests } = socialData.friends;
  if (!friendsUnlocked(me.level)) return fail("friends_locked");
  if (!them) return fail("friend_not_found");
  if (them.uuid === me.uuid) return fail("friend_self");
  if (has(me.social.friends, them.uuid)) return fail("friend_already");
  if (has(me.social.outgoing, them.uuid)) return fail("friend_duplicate");
  if (has(me.social.incoming, them.uuid)) return befriend(me, them, now);
  if (me.social.friends.length >= max_friends) return fail("friends_full");
  if (me.social.outgoing.length >= max_pending_requests) return fail("requests_full");
  if (!friendsUnlocked(them.level) || them.social.friends.length >= max_friends || them.social.incoming.length >= max_pending_requests) {
    return fail("friend_unavailable");
  }
  return {
    ok: true,
    me: { ...me.social, outgoing: [...me.social.outgoing, { uuid: them.uuid, at: now }] },
    them: { ...them.social, incoming: [...them.social.incoming, { uuid: me.uuid, at: now }] },
    accepted: false,
  };
}

export function acceptFriendRequest(me: SocialParty, them: SocialParty, now: number): SocialResult {
  if (!friendsUnlocked(me.level)) return fail("friends_locked");
  if (!has(me.social.incoming, them.uuid)) return fail("friend_no_request");
  return befriend(me, them, now);
}

export function declineFriendRequest(me: SocialParty, them: SocialParty): SocialResult {
  if (!has(me.social.incoming, them.uuid)) return fail("friend_no_request");
  return {
    ok: true,
    me: { ...me.social, incoming: without(me.social.incoming, them.uuid) },
    them: { ...them.social, outgoing: without(them.social.outgoing, me.uuid) },
    accepted: false,
  };
}

export function cancelFriendRequest(me: SocialParty, them: SocialParty): SocialResult {
  if (!has(me.social.outgoing, them.uuid)) return fail("friend_no_request");
  return {
    ok: true,
    me: { ...me.social, outgoing: without(me.social.outgoing, them.uuid) },
    them: { ...them.social, incoming: without(them.social.incoming, me.uuid) },
    accepted: false,
  };
}

export function removeFriend(me: SocialParty, them: SocialParty): SocialResult {
  if (!has(me.social.friends, them.uuid)) return fail("friend_not_friend");
  return {
    ok: true,
    me: { ...me.social, friends: without(me.social.friends, them.uuid) },
    them: { ...them.social, friends: without(them.social.friends, me.uuid) },
    accepted: false,
  };
}


export function setHomePrivacy(save: SaveData, privacy: unknown): Result {
  if (!isHomePrivacy(privacy)) return fail("bad_request");
  return { ok: true, save: { ...save, player: { ...save.player, homePrivacy: privacy as HomePrivacy } } };
}

export function socialNeighbors(doc: SocialDoc): string[] {
  return [...new Set([...doc.friends, ...doc.incoming, ...doc.outgoing].map((l) => l.uuid))];
}

export function purgeFromSocial(doc: SocialDoc, uuid: string): SocialDoc {
  return {
    ...doc,
    friends: without(doc.friends, uuid),
    incoming: without(doc.incoming, uuid),
    outgoing: without(doc.outgoing, uuid),
    likes: { ...doc.likes, today: doc.likes.today.filter((g) => g !== uuid) },
  };
}

export function likesView(doc: SocialDoc, guest: string, day: string): { likes: number; liked: boolean } {
  return { likes: doc.likes.total, liked: doc.likes.day === day && doc.likes.today.includes(guest) };
}

export const MAX_LIKES_PER_DAY = 500;

export function likeHome(doc: SocialDoc, guest: string, day: string): { ok: true; doc: SocialDoc } | { ok: false; error: ApiErrorCode } {
  const today = doc.likes.day === day ? doc.likes.today : [];
  if (today.includes(guest)) return fail("visit_liked");
  const kept = today.length >= MAX_LIKES_PER_DAY ? today.slice(1) : today;
  return { ok: true, doc: { ...doc, likes: { total: doc.likes.total + 1, day, today: [...kept, guest] } } };
}
