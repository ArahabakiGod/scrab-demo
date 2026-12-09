// API client. Everything that changes progress goes through the server; this file is only transport, token and errors. The contract is in @scrab/shared/api. Base URL: VITE_API_URL for phone builds, otherwise /api proxied by the Vite dev server.

import {
  ApiPaths, type AdClaimRequest, type AdClaimResponse, type AdStartRequest, type AdStartResponse, type ApiErrorBody, type ApiErrorCode, type AuthOkResponse, type ConflictChoice, type CrabProfileRequest, type CraftRequest, type CraftResponse, type DeleteAccountRequest, type DeleteAccountResponse, type FriendRequestResponse, type FriendsResponse, type FriendTargetRequest,
  type GearEquipRequest, type HomeArrangeRequest, type GoogleAuthRequest, type GoogleAuthResponse, type GoogleResolveRequest, type GuestRequest, type GuestResponse, type JournalClaimRequest,
  type DailyClaimResponse, type MailClaimRequest, type MailClaimResponse, type RouletteSpinResponse, type SeasonBuyRequest,
  type ShopBuyRequest, type ShopPurchaseRequest, type ShopResponse, type SortieFinishRequest, type SortieFinishResponse, type SortieSupplyRequest, type StateResponse, type TradeRequest, type TradeResponse,
  type HomePrivacyRequest, type PhotoDeleteRequest, type PhotoUploadRequest, type PhotoUploadResponse, photoPath, type VisitEnterRequest, type VisitEnterResponse, type VisitLikeRequest, type VisitLikeResponse,
} from "@scrab/shared/api";
import type { HomePrivacy } from "@scrab/shared/visit";
import type { AchievementClaimResponse, CollectionDonateRequest, CollectionDonateResponse, MailOpenResponse, MailSendRequest, MailSendResponse, CrabAppearanceRequest, MerchantClaimRequest, MerchantGiftResponse, MerchantRewardResponse, PerkLearnRequest, UpgradeBuyRequest } from "@scrab/shared/api";
import { storage } from "../platform/storage";

const TOKEN_KEY = "scrab.token";
const TIMEOUT_MS = 10_000;
const BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? "/api").replace(/\/$/, "");
const TUNNEL_HEADERS: Record<string, string> = BASE.includes("ngrok") ? { "ngrok-skip-browser-warning": "1" } : {};

export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode | "network",
    readonly status: number,
  ) {
    super(`API ${status}: ${code}`);
  }
}

let token: string | null = null;

export const currentToken = (): string | null => token;

const tokenListeners = new Set<() => void>();
export function onTokenChange(fn: () => void): () => void {
  tokenListeners.add(fn);
  return () => tokenListeners.delete(fn);
}
const tokenChanged = () => tokenListeners.forEach((fn) => fn());

export function visitSocketUrl(): string {
  const path = ApiPaths.visitSocket;
  const base = BASE.startsWith("http") ? BASE.replace(/^http/, "ws") : `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${BASE}`;
  return `${base}${path}${BASE.includes("ngrok") ? "?ngrok-skip-browser-warning=1" : ""}`;
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...TUNNEL_HEADERS, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiError("network", 0);
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError((json as ApiErrorBody | null)?.error ?? (res.status >= 500 ? "internal" : "bad_request"), res.status);
  return json as T;
}

async function registerGuest(timezone: string): Promise<StateResponse> {
  token = null;
  const r = await request<GuestResponse>(ApiPaths.guest, { timezone } satisfies GuestRequest);
  token = r.token;
  await storage.set(TOKEN_KEY, r.token);
  tokenChanged();
  return { save: r.save, serverNow: r.serverNow, colors: r.colors };
}

async function adoptToken(next: string): Promise<void> {
  token = next;
  await storage.set(TOKEN_KEY, next);
  tokenChanged();
}

export type FriendAction = "accept" | "decline" | "cancel" | "remove";
const FRIEND_PATHS: Record<FriendAction, string> = {
  accept: ApiPaths.friendAccept,
  decline: ApiPaths.friendDecline,
  cancel: ApiPaths.friendCancel,
  remove: ApiPaths.friendRemove,
};

async function photoBlob(owner: string, id: string): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(BASE + photoPath(owner, id), { headers: { ...TUNNEL_HEADERS, ...(token ? { authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new ApiError("network", 0);
  }
  if (!res.ok) {
    const json: unknown = await res.json().catch(() => null);
    throw new ApiError((json as ApiErrorBody | null)?.error ?? (res.status >= 500 ? "internal" : "photo_not_found"), res.status);
  }
  return res.blob();
}

export const api = {
  async session(timezone: string): Promise<StateResponse> {
    token ??= await storage.get(TOKEN_KEY);
    if (!token) return registerGuest(timezone);
    try {
      return await request<StateResponse>(ApiPaths.state);
    } catch (e) {
      if (e instanceof ApiError && e.code === "unauthorized") return registerGuest(timezone);
      throw e;
    }
  },
  state: () => request<StateResponse>(ApiPaths.state),
  crabName: (name: string) => request<StateResponse>(ApiPaths.crabName, { name }),
  crabRename: (name: string) => request<StateResponse>(ApiPaths.crabRename, { name }),
  crabProfile: (patch: CrabProfileRequest) => request<StateResponse>(ApiPaths.crabProfile, patch),
  crabAppearance: (appearance: CrabAppearanceRequest) => request<StateResponse>(ApiPaths.crabAppearance, appearance),
  sortieStart: (siteId: string) => request<StateResponse>(ApiPaths.sortieStart, { siteId }),
  sortieFinish: (req: SortieFinishRequest) => request<SortieFinishResponse>(ApiPaths.sortieFinish, req),
  sortieSupply: (req: SortieSupplyRequest) => request<StateResponse>(ApiPaths.sortieSupply, req),
  gearEquip: (req: GearEquipRequest) => request<StateResponse>(ApiPaths.gearEquip, req),
  upgradeBuy: (trackId: string) => request<StateResponse>(ApiPaths.upgradeBuy, { trackId } satisfies UpgradeBuyRequest),
  perkLearn: (perkId: string) => request<StateResponse>(ApiPaths.perkLearn, { perkId } satisfies PerkLearnRequest),
  perkReset: () => request<StateResponse>(ApiPaths.perkReset, {}),
  homeArrange: (req: HomeArrangeRequest) => request<StateResponse>(ApiPaths.homeArrange, req),
  journalClaim: (req: JournalClaimRequest) => request<StateResponse>(ApiPaths.journalClaim, req),
  journalMeet: (npc: string) => request<StateResponse>(ApiPaths.journalMeet, { npc }),
  merchantSell: (req: TradeRequest) => request<TradeResponse>(ApiPaths.merchantSell, req),
  merchantBuy: (req: TradeRequest) => request<TradeResponse>(ApiPaths.merchantBuy, req),
  mailSend: (req: MailSendRequest) => request<MailSendResponse>(ApiPaths.mailSend, req),
  socialClaim: (at: number) => request<StateResponse>(ApiPaths.socialClaim, { at }),
  achievementClaim: (id: string) => request<AchievementClaimResponse>(ApiPaths.achievementClaim, { id }),
  mailOpen: (id: string) => request<MailOpenResponse>(ApiPaths.mailOpen, { id }),
  collectionDonate: (req: CollectionDonateRequest) => request<CollectionDonateResponse>(ApiPaths.collectionDonate, req),
  merchantGift: (req: MerchantClaimRequest) => request<MerchantGiftResponse>(ApiPaths.merchantGift, req),
  merchantReward: (req: MerchantClaimRequest) => request<MerchantRewardResponse>(ApiPaths.merchantReward, req),
  craft: (req: CraftRequest) => request<CraftResponse>(ApiPaths.craft, req),
  shopBuy: (req: ShopBuyRequest) => request<ShopResponse>(ApiPaths.shopBuy, req),
  shopPurchase: (req: ShopPurchaseRequest) => request<ShopResponse>(ApiPaths.shopPurchase, req),
  adStart: (req: AdStartRequest) => request<AdStartResponse>(ApiPaths.adStart, req),
  adClaim: (req: AdClaimRequest) => request<AdClaimResponse>(ApiPaths.adClaim, req),
  dailyClaim: () => request<DailyClaimResponse>(ApiPaths.dailyClaim, {}),
  rouletteSpin: () => request<RouletteSpinResponse>(ApiPaths.rouletteSpin, {}),
  mailClaim: (req: MailClaimRequest) => request<MailClaimResponse>(ApiPaths.mailClaim, req),
  seasonBuy: (req: SeasonBuyRequest) => request<ShopResponse>(ApiPaths.seasonBuy, req),
  reset: () => request<StateResponse>(ApiPaths.reset, {}),
  async deleteAccount(): Promise<void> {
    await request<DeleteAccountResponse>(ApiPaths.deleteAccount, { confirm: true } satisfies DeleteAccountRequest);
    token = null;
    await storage.remove(TOKEN_KEY);
    tokenChanged();
  },
  async authGoogle(idToken: string, timezone: string): Promise<GoogleAuthResponse> {
    const r = await request<GoogleAuthResponse>(ApiPaths.authGoogle, { idToken, timezone } satisfies GoogleAuthRequest);
    if (r.status === "ok") await adoptToken(r.token);
    return r;
  },
  async resolveAccount(ticket: string, choice: ConflictChoice): Promise<AuthOkResponse> {
    const r = await request<AuthOkResponse>(ApiPaths.authGoogleResolve, { ticket, choice } satisfies GoogleResolveRequest);
    await adoptToken(r.token);
    return r;
  },
  friends: () => request<FriendsResponse>(ApiPaths.friends),
  friendRequest: (code: string) => request<FriendRequestResponse>(ApiPaths.friendRequest, { code }),
  friendAction: (action: FriendAction, uuid: string) => request<FriendsResponse>(FRIEND_PATHS[action], { uuid } satisfies FriendTargetRequest),
  homePrivacy: (privacy: HomePrivacy) => request<StateResponse>(ApiPaths.homePrivacy, { privacy } satisfies HomePrivacyRequest),
  visitEnter: (uuid: string) => request<VisitEnterResponse>(ApiPaths.visitEnter, { uuid } satisfies VisitEnterRequest),
  visitLike: (uuid: string) => request<VisitLikeResponse>(ApiPaths.visitLike, { uuid } satisfies VisitLikeRequest),
  photoUpload: (data: string) => request<PhotoUploadResponse>(ApiPaths.photoUpload, { data } satisfies PhotoUploadRequest),
  photoDelete: (id: string) => request<StateResponse>(ApiPaths.photoDelete, { id } satisfies PhotoDeleteRequest),
  photoBlob,
  devEnergy: () => request<StateResponse>(ApiPaths.devEnergy, {}),
  devSites: () => request<StateResponse>(ApiPaths.devSites, {}),
  devGear: () => request<StateResponse>(ApiPaths.devGear, {}),
};
