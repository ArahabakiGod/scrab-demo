// HTTP layer of the API (Hono): request parsing, token auth, per-player request queues, storage. Game rules live in commands.ts and world.ts; the contract is in shared/src/api.ts.
// Queues keep parallel requests from overwriting each other: one queue per player, and account linking runs one at a time per server.

import { randomBytes, randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import {
  ApiPaths, MAX_SORTIE_ACTIONS, type ApiErrorBody, type ApiErrorCode, type AuthOkResponse, type FriendEntry, type FriendRequestResponse, type FriendsResponse,
  type AdClaimResponse, type AdStartResponse, type DailyClaimResponse, type MailClaimResponse, type RouletteSpinResponse, type CraftResponse, type DeleteAccountResponse, type GoogleAuthResponse, type GuestResponse, type PhotoUploadResponse, type ShopResponse, type SortieFinishResponse, type StateResponse, type TradeResponse, type MerchantGiftResponse, type MerchantRewardResponse, type CollectionDonateResponse, type MailOpenResponse, type MailSendResponse, type AchievementClaimResponse,
  type VisitEnterResponse, type VisitLikeResponse,
} from "@scrab/shared/api";
import { gameDayKey, isValidTimezone, type Clock } from "@scrab/shared/clock";
import { progressionData } from "@scrab/shared/data";
import { currentHomeId, dropPhoto, layoutOf, reconcileHome, START_HOME_ID } from "@scrab/shared/home";
import { profileOf, type CrabProfile } from "@scrab/shared/profile";
import { setAppearance } from "./commands";
import { appearanceOf, type CrabAppearance } from "@scrab/shared/appearance";
import { visitBlock, type VisitPeer } from "@scrab/shared/visit";
import { MAX_TRADE_COUNT } from "@scrab/shared/merchants";
import { MAX_CRAFT_BATCH } from "@scrab/shared/crafting";
import { adTarget } from "@scrab/shared/ads";
import { getProduct } from "@scrab/shared/shop";
import { friendCodeFromBytes, normalizeFriendCode } from "@scrab/shared/friend-code";
import type { SaveData } from "@scrab/shared/save";
import { AD_TICKET_TTL_MS, isPlayerId, LINK_TICKET_TTL_MS, signAdTicket, signTicket, signToken, verifyAdTicket, verifyTicket, verifyToken } from "./auth";
import type { SortieAction } from "@scrab/shared/sortie";
import { consumeSupply, useTideChart } from "./commands";
import {
  acceptFriendRequest, buySeasonOffer, claimDailyReward, claimMailEntry, spinRouletteFree, arrangeHome, arrangeHomeOps, buyFromMerchant, buyShopOffer, cancelFriendRequest, checkAd, claimAd, craftItem, creditShopPurchase, claimJournalReward, decideGoogleSignIn, declineFriendRequest, devGiveGear, devRefillEnergy, devRefreshSites, equipGear, claimFriendshipRewards, claimMerchantGift, donateToCollection,
  finishSortie, friendsUnlocked, buyUpgradeLevel, learnPerkRank, resetPerkRanks, likeHome, likesView, meetNpc, needsIdentity, newPlayer, publicSave, purgeFromSocial, removeFriend, resetPlayer, socialNeighbors, saveSummary, sellToMerchant, sendFriendRequest, renameCrab, setCrabName, setProfile,
  setHomePrivacy, startSortie, withGoogleLink, type Result, type SocialDoc, type SocialLink, type SocialParty, type SocialResult,
} from "./commands";
import { unavailableVerifier, type IdentityVerifier } from "./google";
import { unavailableAds, type AdVerifier } from "./ads";
import { unavailablePayments, type PurchaseVerifier } from "./payments";
import { homeColors, stateColors } from "./palette";
import { VisitHub } from "./visits";
import { decodePhoto, inspectPhoto, isPhotoId, nextPhotoId, PHOTO_MIME } from "./photo";
import { createPlayerLock, MemoryPhotoRepo, MemorySocialRepo, withLocks, type PhotoRepo, type PlayerRepo, type SocialRepo } from "./repo";
import { tutorialStep } from "@scrab/shared/tutorial";
import { openGift, sendBlock, sendGift, sendsLeft } from "@scrab/shared/mail";
import { awardSocial, claimSocialReward, socialPoints } from "@scrab/shared/social-points";
import { claimAchievement } from "@scrab/shared/achievements";
import { catchUp } from "./world";
import { clientAddress, createRateLimiter, DEFAULT_RATE_LIMITS, type RateLimits, type RateRule } from "./ratelimit";

export interface AppDeps {
  repo: PlayerRepo;
  social?: SocialRepo;
  photos?: PhotoRepo;
  clock: Clock;
  secret: string;
  newId?: () => string;
  newFriendCode?: () => string;
  google?: IdentityVerifier;
  payments?: PurchaseVerifier;
  ads?: AdVerifier;
  dev?: boolean;
  rateLimits?: RateLimits | false;
  trustProxy?: boolean;
}

const STATUS: Record<ApiErrorCode, 400 | 401 | 402 | 403 | 404 | 409 | 429 | 500 | 503> = {
  unauthorized: 401,
  bad_request: 400,
  bad_name: 400,
  name_same: 409,
  no_site: 409,
  site_empty: 409,
  tide_nothing: 409,
  not_in_set: 400,
  already_donated: 409,
  mail_locked: 403,
  mail_recipient_locked: 409,
  mail_self: 400,
  mail_limit: 429,
  mail_recipient_today: 429,
  mail_not_giftable: 400,
  mail_bad: 400,
  mailbox_full: 409,
  mail_not_found: 404,
  no_energy: 409,
  sortie_active: 409,
  no_sortie: 409,
  not_claimable: 409,
  no_room: 409,
  home_full: 409,
  merchant_gone: 409,
  recipe_locked: 403,
  upgrade_max: 409,
  upgrade_locked: 403,
  no_perk_points: 409,
  perk_none: 409,
  not_for_sale: 409,
  not_enough: 409,
  sold_out: 409,
  no_shells: 409,
  no_pearls: 409,
  shop_limit: 409,
  pay_unavailable: 503,
  pay_invalid: 402,
  receipt_used: 409,
  ad_limit: 409,
  ad_unavailable: 503,
  ad_invalid: 403,
  ad_used: 409,
  daily_taken: 409,
  roulette_used: 409,
  auth_unavailable: 503,
  auth_invalid: 401,
  account_other: 409,
  ticket_invalid: 409,
  friends_locked: 403,
  friend_not_found: 404,
  friend_self: 409,
  friend_already: 409,
  friend_duplicate: 409,
  friends_full: 409,
  requests_full: 409,
  friend_unavailable: 409,
  friend_no_request: 409,
  friend_not_friend: 409,
  visit_locked: 403,
  visit_closed: 403,
  visit_not_found: 404,
  visit_self: 409,
  visit_liked: 409,
  photo_limit: 409,
  photo_bad: 400,
  photo_not_found: 404,
  rate_limited: 429,
  internal: 500,
};

const LEGACY_ACTIONS = ["pick", "put", "fill", "move", "take", "auto"] as const;

const IDENTITY_ATTEMPTS = 20;

const uuidField = z.string().refine(isPlayerId);

const pieceTraitsShape = z.object({ tone: z.number().int().min(0).max(100000).optional(), size: z.string().max(32).optional(), pattern: z.string().max(32).optional() }).strict();
const partPiece = z.object({ itemId: z.string().max(64), traits: pieceTraitsShape.optional() }).strict();
const traitsShape = pieceTraitsShape.extend({ parts: z.array(partPiece).max(32).optional() }).strict();

const decorSurface = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("floor") }),
  z.object({ kind: z.literal("wall") }),
  z.object({ kind: z.literal("shelf"), shelf: z.number().int().min(0).max(64) }),
  z.object({ kind: z.literal("item"), uid: z.string().max(32) }),
  z.object({ kind: z.literal("slot"), uid: z.string().max(32), slot: z.string().max(32) }),
]);
const decorTarget = z.object({
  mode: z.enum(["stand", "lay", "hang", "part"]),
  on: decorSurface,
  x: z.number().finite().min(-1000).max(1000),
  y: z.number().finite().min(-1000).max(1000),
  angle: z.number().finite().min(-3600).max(3600),
  flip: z.boolean(),
  z: z.number().finite().min(-100000).max(100000).optional(),
  scale: z.number().finite().min(0.01).max(100).optional(),
  lit: z.boolean().optional(),
});
const homeOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("place"), itemId: z.string().max(64), target: decorTarget, traits: traitsShape.nullable().optional() }),
  z.object({ op: z.literal("move"), uid: z.string().max(32), target: decorTarget }),
  z.object({ op: z.literal("remove"), uid: z.string().max(32) }),
  z.object({ op: z.literal("photo"), uid: z.string().max(32), photo: z.string().max(16).nullable() }),
  z.object({ op: z.literal("group"), uids: z.array(z.string().max(32)).min(1).max(200), group: z.string().max(32).nullable() }),
  z.object({
    op: z.literal("shift"),
    uids: z.array(z.string().max(32)).min(1).max(200),
    dx: z.number().finite().min(-1000).max(1000),
    dd: z.number().finite().min(-1000).max(1000),
    dh: z.number().finite().min(-1000).max(1000),
  }),
  z.object({
    op: z.literal("note"),
    uid: z.string().max(32),
    note: z.object({ lines: z.array(z.string().max(32)).max(16), stamps: z.array(z.string().max(32)).max(16) }).strict().nullable(),
  }),
]);

const schemas = {
  guest: z.object({ timezone: z.string().max(64) }),
  crabName: z.object({ name: z.string().max(64) }),
  crabRename: z.object({ name: z.string().max(64) }),
  crabProfile: z.object({ frame: z.string().max(64).optional(), background: z.string().max(64).optional(), title: z.string().max(64).optional() }).strict(),
  crabAppearance: z.object({ colors: z.object({ shell: z.string().max(32), legs: z.string().max(32), claws: z.string().max(32), pack: z.string().max(32) }).strict(), head: z.string().max(64).nullable(), face: z.string().max(64).nullable(), claws: z.string().max(64).nullable(), shell: z.string().max(64).nullable() }).strict(),
  sortieStart: z.object({ siteId: z.string().max(128) }),
  sortieSupply: z.object({ sortieId: z.string().min(1).max(64), itemId: z.string().min(1).max(64), useId: z.string().uuid() }).strict(),
  tideChart: z.object({ itemId: z.string().min(1).max(64), regionId: z.string().min(1).max(64), useId: z.string().uuid() }).strict(),
  sortieFinish: z.object({
    sortieId: z.string().max(64),
    actions: z
      .array(
        z.discriminatedUnion("t", [
          z.object({ t: z.literal("dig"), cell: z.number().int() }),
          z.object({ t: z.literal("hint") }),
          z.object({ t: z.literal("clean"), item: z.number().int(), progress: z.number().int() }),
          z.object({ t: z.literal("sift") }),
          z.object({ t: z.enum(LEGACY_ACTIONS) }).passthrough(),
        ]),
      )
      .max(MAX_SORTIE_ACTIONS),
  }),
  gearEquip: z.object({ index: z.number().int().min(0).max(15), itemId: z.string().max(64).nullable() }),
  upgradeBuy: z.object({ trackId: z.string().max(64) }).strict(),
  perkLearn: z.object({ perkId: z.string().max(64) }).strict(),
  homeDecor: homeOp,
  homeArrange: z.object({ ops: z.array(homeOp).max(progressionData.home_edit.max_ops) }),
  journalClaim: z.object({ section: z.enum(["items", "ground", "npc", "region"]), at: z.number() }),
  journalMeet: z.object({ npc: z.string().max(64) }),
  trade: z.object({ merchantId: z.string().max(64), itemId: z.string().max(64), count: z.number().int().min(1).max(MAX_TRADE_COUNT) }),
  merchantClaim: z.object({ merchantId: z.string().max(64) }),
  collectionDonate: z.object({ itemId: z.string().max(64) }),
  mailSend: z.object({
    to: z.string().max(64),
    itemId: z.string().max(64).optional(),
    shells: z.number().int().min(1).max(1_000_000).optional(),
    phrase: z.string().max(64).optional(),
  }),
  mailOpen: z.object({ id: z.string().max(64) }),
  socialClaim: z.object({ at: z.number().int().min(0) }),
  achievementClaim: z.object({ id: z.string().max(64) }),
  craft: z.object({ recipeId: z.string().max(64), count: z.number().int().min(1).max(MAX_CRAFT_BATCH), picks: z.array(partPiece).max(32).optional() }),
  shopBuy: z.object({ offerId: z.string().max(64) }),
  shopPurchase: z.object({ productId: z.string().max(64), store: z.enum(["google_play", "dev"]), token: z.string().min(1).max(4096) }),
  adStart: z.object({ placement: z.string().max(64), itemId: z.string().max(64).optional() }),
  adClaim: z.object({ ticket: z.string().min(1).max(2048), store: z.enum(["admob", "dev"]), proof: z.string().min(1).max(4096) }),
  mailClaim: z.object({ id: z.string().max(32).optional(), pick: z.string().max(64).optional() }).strict(),
  seasonBuy: z.object({ itemId: z.string().max(64) }),
  deleteAccount: z.object({ confirm: z.literal(true) }).strict(),
  googleAuth: z.object({ idToken: z.string().min(1).max(8192), timezone: z.string().max(64) }),
  googleResolve: z.object({ ticket: z.string().min(1).max(2048), choice: z.enum(["account", "device"]) }),
  friendRequest: z.object({ code: z.string().max(32) }),
  friendTarget: z.object({ uuid: uuidField }),
  homePrivacy: z.object({ privacy: z.enum(["everyone", "friends", "nobody"]) }),
  visitTarget: z.object({ uuid: uuidField }),
  photoUpload: z.object({ data: z.string().min(1).max(Math.ceil((progressionData.home_fun.photos.max_kb * 1024 * 4) / 3) + 16) }).strict(),
  photoDelete: z.object({ id: z.string().max(16).refine(isPhotoId) }).strict(),
};

class HttpError extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code);
  }
}

async function body<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => undefined));
  if (!parsed.success) throw new HttpError("bad_request");
  return parsed.data;
}

function cryptoFriendCode(): string {
  for (;;) {
    const code = friendCodeFromBytes(randomBytes(16));
    if (code) return code;
  }
}

export function createApp({
  repo, social = new MemorySocialRepo(), photos = new MemoryPhotoRepo(), clock, secret, newId = randomUUID, newFriendCode = cryptoFriendCode, google = unavailableVerifier,
  payments = unavailablePayments, ads = unavailableAds, dev = false, rateLimits = DEFAULT_RATE_LIMITS, trustProxy = false,
}: AppDeps) {
  const app = new Hono();
  const withLock = createPlayerLock();
  const accountsLock = createPlayerLock();
  const socialLock = createPlayerLock();

  app.use("*", cors());
  app.onError((err, c) => {
    const code: ApiErrorCode = err instanceof HttpError ? err.code : "internal";
    if (code === "internal") console.error(err);
    return c.json<ApiErrorBody>({ error: code }, STATUS[code]);
  });

  const limiter = createRateLimiter(clock);
  const limitRequests = (path: string, name: string, rule: RateRule, by: "player" | "address") => {
    app.use(path, async (c, next) => {
      const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket?.remoteAddress;
      const address = clientAddress(socket, c.req.header("x-forwarded-for"), trustProxy);
      let who = address;
      if (by === "player") {
        try {
          who = bearer(c) ?? address;
        } catch {
        }
      }
      const verdict = limiter.hit(`${name}:${who}`, rule);
      if (!verdict.ok) {
        c.header("Retry-After", String(verdict.retryAfterSec));
        return c.json<ApiErrorBody>({ error: "rate_limited" }, STATUS.rate_limited);
      }
      await next();
    });
  };
  if (rateLimits !== false) {
    limitRequests(ApiPaths.guest, "guest", rateLimits.guest, "address");
    limitRequests(ApiPaths.authGoogle, "google", rateLimits.googleAuth, "address");
    limitRequests(ApiPaths.authGoogleResolve, "google", rateLimits.googleAuth, "address");
    limitRequests(ApiPaths.friendRequest, "friend_request", rateLimits.friendRequest, "player");
    limitRequests(ApiPaths.deleteAccount, "delete", rateLimits.deleteAccount, "player");
    limitRequests(ApiPaths.mailSend, "mail", rateLimits.mailSend, "player");
  }

  const stateOf = (save: SaveData, now: number): StateResponse => {
    const pub = publicSave(save);
    return { save: pub, serverNow: now, colors: stateColors(pub) };
  };

  const bearer = (c: Context): string | null => {
    const header = c.req.header("authorization");
    if (!header) return null;
    const id = verifyToken(header.replace(/^Bearer\s+/i, ""), secret);
    if (!id) throw new HttpError("unauthorized");
    return id;
  };
  const authId = (c: Context): string => {
    const id = bearer(c);
    if (!id) throw new HttpError("unauthorized");
    return id;
  };

  const claimUnique = async (prefix: string, id: string, make: () => string): Promise<string> => {
    for (let i = 0; i < IDENTITY_ATTEMPTS; i++) {
      const value = make();
      if (await repo.claim(`${prefix}:${value}`, id)) return value;
    }
    throw new Error(`Cannot issue a unique ${prefix}`);
  };

  const withIdentity = async (id: string, save: SaveData): Promise<SaveData> => {
    if (!needsIdentity(save)) return save;
    const uuid = save.player.uuid || (await claimUnique("uuid", id, newId));
    const friendCode = save.player.friendCode || (await claimUnique("code", id, newFriendCode));
    return { ...save, player: { ...save.player, uuid, friendCode } };
  };

  const loadPlayer = async (id: string, now: number): Promise<SaveData | null> => {
    const stored = await repo.get(id);
    return stored ? withIdentity(id, catchUp(stored, now)) : null;
  };

  const asPlayer = async <T extends object>(
    c: Context,
    command: (save: SaveData, now: number) => Result<T>,
  ): Promise<{ save: SaveData; now: number } & T> => {
    const id = authId(c);
    return withLock(id, async () => {
      const now = clock.now();
      const save = await loadPlayer(id, now);
      if (!save) throw new HttpError("unauthorized");
      const r = command(save, now);
      if (!r.ok) {
        await repo.put(id, save);
        throw new HttpError(r.error);
      }
      const saved = tutorialStep(r.save) === tutorialStep(save) ? r.save : catchUp(r.save, now);
      await repo.put(id, saved);
      return { ...r, save: saved, now };
    });
  };
  const ok = <T extends object>(save: SaveData) => ({ ok: true as const, save }) as Result<T>;


  const saveByUuid = async (uuid: string): Promise<SaveData | null> => {
    const id = await repo.lookup(`uuid:${uuid}`);
    return id ? repo.get(id) : null;
  };
  const peerOf = (save: SaveData): VisitPeer => ({ uuid: save.player.uuid, name: save.crab.name, level: save.crab.level, profile: profileOf(save.crab), appearance: appearanceOf(save.crab) });

  const visitAccess = async (guestUuid: string, hostUuid: string): Promise<ApiErrorCode | null> => {
    if (guestUuid === hostUuid) return "visit_self";
    const [guest, host] = await Promise.all([saveByUuid(guestUuid), saveByUuid(hostUuid)]);
    if (!guest || !host) return "visit_not_found";
    const friends = (await social.get(hostUuid)).friends.some((f) => f.uuid === guestUuid);
    return visitBlock({ level: guest.crab.level }, { level: host.crab.level, privacy: host.player.homePrivacy }, friends);
  };

  const visits = new VisitHub({
    clock,
    identify: async (token) => {
      const id = verifyToken(token, secret);
      const save = id ? await repo.get(id) : null;
      return save?.player.uuid ? peerOf(save) : null;
    },
    profile: async (uuid) => {
      const save = await saveByUuid(uuid);
      return save ? peerOf(save) : null;
    },
    access: visitAccess,
    homeId: async (uuid) => {
      const save = await saveByUuid(uuid);
      return save ? currentHomeId(save) : START_HOME_ID;
    },
  });

  app.get(ApiPaths.health, (c) => c.json({ ok: true, serverNow: clock.now() }));

  app.post(ApiPaths.guest, async (c) => {
    const { timezone } = await body(c, schemas.guest);
    const id = newId();
    const now = clock.now();
    const save = await withIdentity(id, newPlayer(now, isValidTimezone(timezone) ? timezone : "UTC"));
    await repo.put(id, save);
    return c.json<GuestResponse>({ token: signToken(id, secret), ...stateOf(save, now) });
  });

  app.get(ApiPaths.state, async (c) => {
    const r = await asPlayer(c, (save) => ok(save));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.crabName, async (c) => {
    const { name } = await body(c, schemas.crabName);
    const r = await asPlayer(c, (save) => setCrabName(save, name));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.crabRename, async (c) => {
    const { name } = await body(c, schemas.crabRename);
    const r = await asPlayer(c, (save) => renameCrab(save, name));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.crabProfile, async (c) => {
    const patch = await body(c, schemas.crabProfile);
    const r = await asPlayer(c, (save) => setProfile(save, patch));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.sortieStart, async (c) => {
    const { siteId } = await body(c, schemas.sortieStart);
    const r = await asPlayer(c, (save, now) => startSortie(save, siteId, now, newId()));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.crabAppearance, async (c) => {
    const appearance = await body(c, schemas.crabAppearance);
    const r = await asPlayer(c, (save) => setAppearance(save, appearance));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.sortieFinish, async (c) => {
    const { sortieId, actions } = await body(c, schemas.sortieFinish);
    const current = actions.filter((a): a is SortieAction => !(LEGACY_ACTIONS as readonly string[]).includes(a.t));
    const r = await asPlayer(c, (save, now) => {
      const done = finishSortie(save, sortieId, current);
      return done.ok ? { ...done, save: catchUp(done.save, now) } : done;
    });
    return c.json<SortieFinishResponse>({ ...stateOf(r.save, r.now), summary: r.summary });
  });

  app.post(ApiPaths.sortieSupply, async (c) => {
    const { sortieId, itemId, useId } = await body(c, schemas.sortieSupply);
    const r = await asPlayer(c, (save, now) => consumeSupply(save, sortieId, itemId, useId, now));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.tideChart, async (c) => {
    const { itemId, regionId, useId } = await body(c, schemas.tideChart);
    const r = await asPlayer(c, (save, now) => useTideChart(save, itemId, regionId, useId, now));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.gearEquip, async (c) => {
    const { index, itemId } = await body(c, schemas.gearEquip);
    const r = await asPlayer(c, (save) => equipGear(save, index, itemId));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.upgradeBuy, async (c) => {
    const { trackId } = await body(c, schemas.upgradeBuy);
    const r = await asPlayer(c, (save, now) => buyUpgradeLevel(save, now, trackId));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.perkLearn, async (c) => {
    const { perkId } = await body(c, schemas.perkLearn);
    const r = await asPlayer(c, (save, now) => learnPerkRank(save, now, perkId));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.perkReset, async (c) => {
    const r = await asPlayer(c, (save, now) => resetPerkRanks(save, now));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.homeDecor, async (c) => {
    const req = await body(c, schemas.homeDecor);
    const r = await asPlayer(c, (save) => arrangeHome(save, req));
    visits.homeChanged(r.save.player.uuid);
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.homeArrange, async (c) => {
    const req = await body(c, schemas.homeArrange);
    const r = await asPlayer(c, (save) => arrangeHomeOps(save, req));
    visits.homeChanged(r.save.player.uuid);
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.journalClaim, async (c) => {
    const { section, at } = await body(c, schemas.journalClaim);
    const r = await asPlayer(c, (save) => claimJournalReward(save, section, at));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.journalMeet, async (c) => {
    const { npc } = await body(c, schemas.journalMeet);
    const r = await asPlayer(c, (save) => meetNpc(save, npc));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.merchantSell, async (c) => {
    const { merchantId, itemId, count } = await body(c, schemas.trade);
    const r = await asPlayer(c, (save, now) => sellToMerchant(save, now, merchantId, itemId, count));
    return c.json<TradeResponse>({ ...stateOf(r.save, r.now), shells: r.shells, order: r.order });
  });

  app.post(ApiPaths.merchantBuy, async (c) => {
    const { merchantId, itemId, count } = await body(c, schemas.trade);
    const r = await asPlayer(c, (save, now) => buyFromMerchant(save, now, merchantId, itemId, count));
    return c.json<TradeResponse>({ ...stateOf(r.save, r.now), shells: r.shells, order: r.order });
  });

  app.post(ApiPaths.merchantGift, async (c) => {
    const { merchantId } = await body(c, schemas.merchantClaim);
    const r = await asPlayer(c, (save, now) => claimMerchantGift(save, now, merchantId));
    return c.json<MerchantGiftResponse>({ ...stateOf(r.save, r.now), itemId: r.itemId });
  });

  app.post(ApiPaths.merchantReward, async (c) => {
    const { merchantId } = await body(c, schemas.merchantClaim);
    const r = await asPlayer(c, (save, now) => claimFriendshipRewards(save, now, merchantId));
    return c.json<MerchantRewardResponse>({ ...stateOf(r.save, r.now), shells: r.shells, pearls: r.pearls, items: r.items, level: r.level });
  });

  app.post(ApiPaths.collectionDonate, async (c) => {
    const { itemId } = await body(c, schemas.collectionDonate);
    const r = await asPlayer(c, (save) => donateToCollection(save, itemId));
    return c.json<CollectionDonateResponse>({ ...stateOf(r.save, r.now), setId: r.setId, completed: r.completed, xp: r.xp, levelFrom: r.levelFrom, levelTo: r.levelTo });
  });


  app.post(ApiPaths.mailSend, async (c) => {
    const { to, itemId, shells, phrase } = await body(c, schemas.mailSend);
    const id = authId(c);
    const recipientId = await repo.lookup(`uuid:${to}`);
    if (!recipientId) throw new HttpError("mail_not_found");
    if (recipientId === id) throw new HttpError("mail_self");
    const res = await withLocks(withLock, [id, recipientId], async () => {
      const now = clock.now();
      const [sender, recipient] = await Promise.all([loadPlayer(id, now), loadPlayer(recipientId, now)]);
      if (!sender) throw new HttpError("unauthorized");
      if (!recipient) throw new HttpError("mail_not_found");
      const friend = (await social.get(sender.player.uuid)).friends.some((f) => f.uuid === to);
      const offer = { ...(itemId !== undefined ? { itemId } : {}), ...(shells !== undefined ? { shells } : {}), ...(phrase !== undefined ? { phrase } : {}) };
      const block = sendBlock(sender, recipient, offer, friend, now);
      if (block) {
        await repo.put(id, sender);
        throw new HttpError(block);
      }
      const r = sendGift(sender, recipient, offer, friend, now, newId())!;
      await repo.put(recipientId, r.recipient);
      await repo.put(id, r.sender);
      return { save: r.sender, now, friend, social: r.social };
    });
    return c.json<MailSendResponse>({ ...stateOf(res.save, res.now), left: sendsLeft(res.save, res.now, res.friend), social: res.social });
  });


  app.post(ApiPaths.socialClaim, async (c) => {
    const { at } = await body(c, schemas.socialClaim);
    const r = await asPlayer(c, (save) => {
      const next = claimSocialReward(save, at);
      return next ? { ok: true as const, save: next } : { ok: false as const, error: "not_claimable" as const };
    });
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.achievementClaim, async (c) => {
    const { id } = await body(c, schemas.achievementClaim);
    const r = await asPlayer(c, (save) => {
      const got = claimAchievement(save, id);
      return got ? { ok: true as const, save: got.save, got } : { ok: false as const, error: "not_claimable" as const };
    });
    return c.json<AchievementClaimResponse>({ ...stateOf(r.save, r.now), tiers: r.got.tiers, ...r.got.reward });
  });

  app.post(ApiPaths.mailOpen, async (c) => {
    const { id } = await body(c, schemas.mailOpen);
    const r = await asPlayer(c, (save) => {
      const opened = openGift(save, id);
      return opened ? { ok: true as const, save: opened.save, gift: opened.gift } : { ok: false as const, error: "mail_not_found" as const };
    });
    return c.json<MailOpenResponse>({ ...stateOf(r.save, r.now), ...(r.gift.itemId ? { itemId: r.gift.itemId } : {}), ...(r.gift.shells ? { shells: r.gift.shells } : {}) });
  });

  app.post(ApiPaths.craft, async (c) => {
    const { recipeId, count, picks } = await body(c, schemas.craft);
    const r = await asPlayer(c, (save, now) => craftItem(save, now, recipeId, count, picks));
    return c.json<CraftResponse>({ ...stateOf(r.save, r.now), itemId: r.itemId, count: r.count, shells: r.shells });
  });

  app.post(ApiPaths.shopBuy, async (c) => {
    const { offerId } = await body(c, schemas.shopBuy);
    const r = await asPlayer(c, (save, now) => buyShopOffer(save, now, offerId));
    return c.json<ShopResponse>({ ...stateOf(r.save, r.now), grant: r.grant, granted: r.granted });
  });

  app.post(ApiPaths.shopPurchase, async (c) => {
    const { productId, store, token } = await body(c, schemas.shopPurchase);
    const id = authId(c);
    const product = getProduct(productId);
    if (!product) throw new HttpError("bad_request");
    const verified = await payments.verify({ store, sku: product.sku, token });
    if (!verified.ok) throw new HttpError(verified.error);
    const orderKey = `${store}:${verified.orderId}`;
    const r = await withLock(id, async () => {
      const now = clock.now();
      const save = await loadPlayer(id, now);
      if (!save) throw new HttpError("unauthorized");
      if (!(await repo.claim(`order:${orderKey}`, id))) {
        await repo.put(id, save);
        throw new HttpError("receipt_used");
      }
      const done = creditShopPurchase(save, now, productId, orderKey);
      if (!done.ok) throw new HttpError(done.error);
      await repo.put(id, done.save);
      return { ...done, now };
    });
    return c.json<ShopResponse>({ ...stateOf(r.save, r.now), grant: r.grant, granted: r.granted });
  });

  app.post(ApiPaths.dailyClaim, async (c) => {
    const r = await asPlayer(c, (save, now) => claimDailyReward(save, now));
    return c.json<DailyClaimResponse>({ ...stateOf(r.save, r.now), slot: r.slot, grant: r.grant, mailId: r.mailId });
  });

  app.post(ApiPaths.rouletteSpin, async (c) => {
    const r = await asPlayer(c, (save, now) => spinRouletteFree(save, now));
    return c.json<RouletteSpinResponse>({ ...stateOf(r.save, r.now), slot: r.slot, grant: r.grant });
  });

  app.post(ApiPaths.mailClaim, async (c) => {
    const { id, pick } = await body(c, schemas.mailClaim);
    const r = await asPlayer(c, (save, now) => claimMailEntry(save, now, id, pick));
    return c.json<MailClaimResponse>({ ...stateOf(r.save, r.now), grant: r.grant });
  });

  app.post(ApiPaths.seasonBuy, async (c) => {
    const { itemId } = await body(c, schemas.seasonBuy);
    const r = await asPlayer(c, (save, now) => buySeasonOffer(save, now, itemId));
    return c.json<ShopResponse>({ ...stateOf(r.save, r.now), grant: r.grant, granted: r.granted });
  });

  app.post(ApiPaths.adStart, async (c) => {
    const { placement, itemId } = await body(c, schemas.adStart);
    const id = authId(c);
    const r = await asPlayer(c, (save, now) => checkAd(save, now, placement, itemId));
    const ticket = signAdTicket(
      { p: id, a: placement, ...(itemId ? { i: itemId, s: r.save.sortie?.id } : {}), n: newId(), exp: r.now + AD_TICKET_TTL_MS },
      secret,
    );
    return c.json<AdStartResponse>({ ...stateOf(r.save, r.now), ticket });
  });

  app.post(ApiPaths.adClaim, async (c) => {
    const { ticket, store, proof } = await body(c, schemas.adClaim);
    const id = authId(c);
    const t = verifyAdTicket(ticket, secret, clock.now());
    const target = t && t.p === id ? adTarget(t.a, t.i) : null;
    if (!t || !target) throw new HttpError("ad_invalid");
    const verified = await ads.verify({ store, ticket: t.n, proof });
    if (!verified.ok) throw new HttpError(verified.error);
    const adKey = `${store}:${verified.adId}`;
    const r = await withLock(id, async () => {
      const now = clock.now();
      const save = await loadPlayer(id, now);
      if (!save) throw new HttpError("unauthorized");
      if (!(await repo.claim(`ad:${adKey}`, id))) {
        await repo.put(id, save);
        throw new HttpError("ad_used");
      }
      const done = claimAd(save, now, target, adKey, t.s);
      if (!done.ok) {
        await repo.put(id, save);
        throw new HttpError(done.error);
      }
      await repo.put(id, done.save);
      return { ...done, now };
    });
    return c.json<AdClaimResponse>({ ...stateOf(r.save, r.now), reward: r.reward, granted: r.granted });
  });

  app.post(ApiPaths.reset, async (c) => {
    let old: { uuid: string; ids: string[] } = { uuid: "", ids: [] };
    const r = await asPlayer(c, (save, now) => {
      old = { uuid: save.player.uuid, ids: save.photos ?? [] };
      return resetPlayer(save, now);
    });
    for (const id of old.ids) await photos.delete(old.uuid, id).catch((e) => console.error(e));
    visits.homeChanged(r.save.player.uuid);
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.deleteAccount, async (c) => {
    await body(c, schemas.deleteAccount);
    const id = authId(c);
    const gone = await accountsLock("accounts", () =>
      withLock(id, async () => {
        const save = await repo.get(id);
        if (!save) throw new HttpError("unauthorized");
        const uuid = save.player.uuid;
        let others: string[] = [];
        if (uuid) {
          others = await socialLock("social", async () => {
            const neighbors = socialNeighbors(await social.get(uuid)).filter((other) => other !== uuid);
            for (const other of neighbors) await social.put(other, purgeFromSocial(await social.get(other), uuid));
            await social.delete(uuid);
            return neighbors;
          });
          for (const photo of save.photos ?? []) await photos.delete(uuid, photo);
        }
        await repo.releaseAll(id);
        await repo.delete(id);
        return { uuid, others };
      }),
    );
    if (gone.uuid) for (const who of [gone.uuid, ...gone.others]) void visits.revalidate(who).catch((e) => console.error(e));
    return c.json<DeleteAccountResponse>({ deleted: true });
  });


  app.post(ApiPaths.photoUpload, async (c) => {
    const { data } = await body(c, schemas.photoUpload);
    const limits = progressionData.home_fun.photos;
    const decoded = decodePhoto(data, limits);
    if (!decoded) throw new HttpError("photo_bad");
    const id = authId(c);
    const r = await withLock(id, async () => {
      const now = clock.now();
      const save = await loadPlayer(id, now);
      if (!save) throw new HttpError("unauthorized");
      const list = save.photos ?? [];
      if (list.length >= limits.max) {
        await repo.put(id, save);
        throw new HttpError("photo_limit");
      }
      const photoId = nextPhotoId(list);
      await photos.put(save.player.uuid, photoId, decoded.bytes);
      const next: SaveData = { ...save, photos: [...list, photoId] };
      try {
        await repo.put(id, next);
      } catch (e) {
        await photos.delete(save.player.uuid, photoId).catch(() => undefined);
        throw e;
      }
      return { save: next, now, photoId };
    });
    return c.json<PhotoUploadResponse>({ ...stateOf(r.save, r.now), id: r.photoId });
  });

  app.post(ApiPaths.photoDelete, async (c) => {
    const { id: photoId } = await body(c, schemas.photoDelete);
    const id = authId(c);
    const r = await withLock(id, async () => {
      const now = clock.now();
      const save = await loadPlayer(id, now);
      if (!save) throw new HttpError("unauthorized");
      if (!(save.photos ?? []).includes(photoId)) {
        await repo.put(id, save);
        return { save, now };
      }
      const next = dropPhoto(save, photoId);
      await repo.put(id, next);
      await photos.delete(save.player.uuid, photoId).catch((e) => console.error(e));
      return { save: next, now };
    });
    visits.homeChanged(r.save.player.uuid);
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.get(ApiPaths.photoFile, async (c) => {
    const meId = authId(c);
    const ownerUuid = c.req.param("owner");
    const photoId = c.req.param("id");
    if (!ownerUuid || !photoId || !isPlayerId(ownerUuid) || !isPhotoId(photoId)) throw new HttpError("photo_not_found");
    const me = await repo.get(meId);
    if (!me) throw new HttpError("unauthorized");
    const owner = await saveByUuid(ownerUuid);
    if (!owner || !(owner.photos ?? []).includes(photoId)) throw new HttpError("photo_not_found");
    if (me.player.uuid !== ownerUuid) {
      const code = await visitAccess(me.player.uuid, ownerUuid);
      if (code) throw new HttpError(code);
      const framed = layoutOf(reconcileHome(owner), currentHomeId(owner)).items.some((p) => p.photo === photoId);
      if (!framed) throw new HttpError("photo_not_found");
    }
    const bytes = await photos.get(ownerUuid, photoId);
    const info = bytes && inspectPhoto(bytes);
    if (!bytes || !info) throw new HttpError("photo_not_found");
    return c.body(bytes as Uint8Array<ArrayBuffer>, 200, { "content-type": PHOTO_MIME[info.type], "cache-control": "private, max-age=300" });
  });


  const authOk = (id: string, save: SaveData, now: number, switched: boolean): AuthOkResponse => ({
    status: "ok",
    token: signToken(id, secret),
    switched,
    ...stateOf(save, now),
  });

  const switchTo = async (accountId: string, now: number): Promise<AuthOkResponse> => {
    const account = await loadPlayer(accountId, now);
    if (!account) throw new Error("Google key points to a missing save");
    await repo.put(accountId, account);
    return authOk(accountId, account, now, true);
  };

  app.post(ApiPaths.authGoogle, async (c) => {
    const { idToken, timezone } = await body(c, schemas.googleAuth);
    const currentId = bearer(c);
    const verified = await google.verify(idToken);
    if (!verified.ok) throw new HttpError(verified.error);
    const key = `google:${verified.sub}`;

    const res = await accountsLock("accounts", async () => {
      const accountId = await repo.lookup(key);
      return withLocks(withLock, [currentId, accountId], async (): Promise<GoogleAuthResponse> => {
        const now = clock.now();
        const current = currentId ? await loadPlayer(currentId, now) : null;
        if (currentId && !current) throw new HttpError("unauthorized");
        if (currentId && current) await repo.put(currentId, current);
        const decision = decideGoogleSignIn(currentId && current ? { id: currentId, save: current } : null, accountId);

        if (decision === "create") {
          const id = newId();
          const save = withGoogleLink(await withIdentity(id, newPlayer(now, isValidTimezone(timezone) ? timezone : "UTC")), now);
          if (!(await repo.claim(key, id))) throw new Error("Google key taken inside accounts lock");
          await repo.put(id, save);
          return authOk(id, save, now, true);
        }
        if (!currentId || !current) {
          return switchTo(accountId!, now);
        }
        if (decision === "link") {
          if (!(await repo.claim(key, currentId))) throw new Error("Google key taken inside accounts lock");
          const save = withGoogleLink(current, now);
          await repo.put(currentId, save);
          return authOk(currentId, save, now, false);
        }
        if (decision === "already") {
          const save = current.player.linked.google === null ? withGoogleLink(current, now) : current;
          await repo.put(currentId, save);
          return authOk(currentId, save, now, false);
        }
        if (decision === "other") throw new HttpError("account_other");
        if (decision === "switch") {
          if (current.sortie) throw new HttpError("sortie_active");
          return switchTo(accountId!, now);
        }
        const account = await loadPlayer(accountId!, now);
        if (!account) throw new Error("Google key points to a missing save");
        await repo.put(accountId!, account);
        return {
          status: "conflict",
          ticket: signTicket({ sub: verified.sub, guest: currentId, account: accountId!, exp: now + LINK_TICKET_TTL_MS }, secret),
          device: saveSummary(current),
          account: saveSummary(account),
        };
      });
    });
    return c.json<GoogleAuthResponse>(res);
  });

  app.post(ApiPaths.authGoogleResolve, async (c) => {
    const { ticket, choice } = await body(c, schemas.googleResolve);
    const currentId = authId(c);
    const t = verifyTicket(ticket, secret, clock.now());
    if (!t || t.guest !== currentId) throw new HttpError("ticket_invalid");
    const key = `google:${t.sub}`;

    const res = await accountsLock("accounts", async () => {
      const accountId = await repo.lookup(key);
      if (accountId !== t.account) throw new HttpError("ticket_invalid");
      return withLocks(withLock, [currentId, accountId], async (): Promise<AuthOkResponse> => {
        const now = clock.now();
        const current = await loadPlayer(currentId, now);
        if (!current) throw new HttpError("unauthorized");
        await repo.put(currentId, current);
        if (current.player.linked.google !== null) throw new HttpError("ticket_invalid");
        const account = await loadPlayer(accountId, now);
        if (!account) throw new Error("Google key points to a missing save");

        if (choice === "account") {
          if (current.sortie) throw new HttpError("sortie_active");
          await repo.put(accountId, account);
          return authOk(accountId, account, now, true);
        }
        await repo.release(key, accountId);
        if (!(await repo.claim(key, currentId))) throw new Error("Google key taken inside accounts lock");
        await repo.put(accountId, withGoogleLink(account, null));
        const linked = withGoogleLink(current, now);
        await repo.put(currentId, linked);
        return authOk(currentId, linked, now, false);
      });
    });
    return c.json<AuthOkResponse>(res);
  });


  const profile = async (uuid: string): Promise<{ name: string | null; level: number; profile: CrabProfile; appearance: CrabAppearance; privacy: SaveData["player"]["homePrivacy"]; homeItems: number } | null> => {
    const save = await saveByUuid(uuid);
    return save
      ? { name: save.crab.name, level: save.crab.level, profile: profileOf(save.crab), appearance: appearanceOf(save.crab), privacy: save.player.homePrivacy, homeItems: layoutOf(save, currentHomeId(save)).items.length }
      : null;
  };

  const entries = async (links: readonly SocialLink[], me?: SaveData): Promise<FriendEntry[]> => {
    const rows = await Promise.all(links.map(async (l) => {
      const p = await profile(l.uuid);
      if (!p) return null;
      const { privacy, homeItems, ...shown } = p;
      const row: FriendEntry = { uuid: l.uuid, at: l.at, ...shown };
      if (me) {
        row.online = visits.online(l.uuid);
        row.visitable = visitBlock({ level: me.crab.level }, { level: p.level, privacy }, true) === null;
        row.homeItems = homeItems;
      }
      return row;
    }));
    return rows.filter((r): r is FriendEntry => r !== null);
  };

  const friendsView = async (save: SaveData, doc: SocialDoc): Promise<FriendsResponse> => {
    const newest = (a: FriendEntry, b: FriendEntry) => b.at - a.at;
    const [friends, incoming, outgoing] = await Promise.all([entries(doc.friends, save), entries(doc.incoming), entries(doc.outgoing)]);
    return {
      friendCode: save.player.friendCode,
      unlocked: friendsUnlocked(save.crab.level),
      friends: friends.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "") || newest(a, b)),
      incoming: incoming.sort(newest),
      outgoing: outgoing.sort(newest),
    };
  };

  const asFriend = <T>(c: Context, fn: (save: SaveData) => Promise<T>): Promise<T> => {
    const id = authId(c);
    return withLock(id, async () => {
      const save = await loadPlayer(id, clock.now());
      if (!save) throw new HttpError("unauthorized");
      await repo.put(id, save);
      return fn(save);
    });
  };

  const socialCommand = (
    c: Context,
    target: (save: SaveData) => Promise<string | null>,
    command: (me: SocialParty, them: SocialParty | null, now: number) => SocialResult,
  ) =>
    asFriend(c, (save) =>
      socialLock("social", async () => {
        const now = clock.now();
        const me: SocialParty = { uuid: save.player.uuid, level: save.crab.level, social: await social.get(save.player.uuid) };
        const themUuid = await target(save);
        const them: SocialParty | null = themUuid
          ? { uuid: themUuid, level: (await profile(themUuid))?.level ?? 0, social: await social.get(themUuid) }
          : null;
        const r = command(me, them, now);
        if (!r.ok) throw new HttpError(r.error);
        await social.put(me.uuid, r.me);
        if (them && them.uuid !== me.uuid) await social.put(them.uuid, r.them);
        return { view: await friendsView(save, r.me), accepted: r.accepted, me: me.uuid };
      }),
    );

  const targetCommand = (path: string, command: (me: SocialParty, them: SocialParty, now: number) => SocialResult, revalidate = false) =>
    app.post(path, async (c) => {
      const { uuid } = await body(c, schemas.friendTarget);
      const r = await socialCommand(c, async () => uuid, (me, them, now) => command(me, them!, now));
      if (revalidate) for (const who of [r.me, uuid]) void visits.revalidate(who).catch((e) => console.error(e));
      return c.json<FriendsResponse>(r.view);
    });

  app.get(ApiPaths.friends, async (c) => {
    const view = await asFriend(c, async (save) => friendsView(save, await social.get(save.player.uuid)));
    return c.json<FriendsResponse>(view);
  });

  app.post(ApiPaths.friendRequest, async (c) => {
    const { code: raw } = await body(c, schemas.friendRequest);
    const code = normalizeFriendCode(raw);
    const r = await socialCommand(
      c,
      async () => {
        const id = code ? await repo.lookup(`code:${code}`) : null;
        const save = id ? await repo.get(id) : null;
        return save?.player.uuid || null;
      },
      sendFriendRequest,
    );
    return c.json<FriendRequestResponse>({ ...r.view, accepted: r.accepted });
  });

  targetCommand(ApiPaths.friendAccept, acceptFriendRequest);
  targetCommand(ApiPaths.friendDecline, declineFriendRequest);
  targetCommand(ApiPaths.friendCancel, cancelFriendRequest);
  targetCommand(ApiPaths.friendRemove, removeFriend, true);


  app.post(ApiPaths.homePrivacy, async (c) => {
    const { privacy } = await body(c, schemas.homePrivacy);
    const r = await asPlayer(c, (save) => setHomePrivacy(save, privacy));
    void visits.revalidate(r.save.player.uuid).catch((e) => console.error(e));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.visitEnter, async (c) => {
    const { uuid } = await body(c, schemas.visitTarget);
    const res = await asFriend(c, async (me): Promise<VisitEnterResponse> => {
      const code = await visitAccess(me.player.uuid, uuid);
      if (code) throw new HttpError(code);
      const host = await saveByUuid(uuid);
      if (!host) throw new HttpError("visit_not_found");
      const now = clock.now();
      const homeId = currentHomeId(host);
      const layout = layoutOf(reconcileHome(host), homeId);
      const { likes, liked } = likesView(await social.get(uuid), me.player.uuid, gameDayKey(now, host.timezone.id));
      const awarded = awardSocial(me, "home_visit", now);
      if (awarded.points > 0) await repo.put(authId(c), awarded.save);
      return { host: peerOf(host), homeId, layout, state: visits.hostState(uuid), likes, liked, colors: homeColors(layout), serverNow: now, socialPoints: socialPoints(awarded.save) };
    });
    return c.json<VisitEnterResponse>(res);
  });

  app.post(ApiPaths.visitLike, async (c) => {
    const { uuid } = await body(c, schemas.visitTarget);
    const res = await asFriend(c, async (me) => {
      const code = await visitAccess(me.player.uuid, uuid);
      if (code) throw new HttpError(code);
      const host = await saveByUuid(uuid);
      if (!host) throw new HttpError("visit_not_found");
      return socialLock("social", async (): Promise<VisitLikeResponse> => {
        const doc = await social.get(uuid);
        const r = likeHome(doc, me.player.uuid, gameDayKey(clock.now(), host.timezone.id));
        if (!r.ok) throw new HttpError(r.error);
        await social.put(uuid, r.doc);
        const awarded = awardSocial(me, "home_like", clock.now());
        if (awarded.points > 0) await repo.put(authId(c), awarded.save);
        return { likes: r.doc.likes.total, socialPoints: socialPoints(awarded.save) };
      });
    });
    return c.json<VisitLikeResponse>(res);
  });

  app.post(ApiPaths.devEnergy, async (c) => {
    if (!dev) throw new HttpError("bad_request");
    const r = await asPlayer(c, (save, now) => devRefillEnergy(save, now));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.devSites, async (c) => {
    if (!dev) throw new HttpError("bad_request");
    const r = await asPlayer(c, (save, now) => devRefreshSites(save, now));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  app.post(ApiPaths.devGear, async (c) => {
    if (!dev) throw new HttpError("bad_request");
    const r = await asPlayer(c, (save) => devGiveGear(save));
    return c.json<StateResponse>(stateOf(r.save, r.now));
  });

  return Object.assign(app, { visits });
}
