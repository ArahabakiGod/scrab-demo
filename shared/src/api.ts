// API contract between client and server: paths, request bodies and responses. The server is the source of truth for progress; the client plays a sortie itself and sends the action journal (see sortie.ts). Change the contract on both sides at once.

import type { AdReward } from "./ads";
import type { CrabAppearance } from "./appearance";
import type { JournalSectionId, ShopGrant } from "./data";
import type { HomeLayout, HomeOp } from "./home";
import type { PartPiece } from "./traits";
import type { CrabProfile } from "./profile";
import type { SaveData } from "./save";
import type { SortieAction, SortieSummary } from "./sortie";
import type { HomePrivacy, HostState, VisitPeer } from "./visit";

export const API_VERSION = "v1";

export interface StateResponse {
  save: SaveData;
  serverNow: number;
  colors: Record<string, string>;
}

export interface GuestRequest {
  timezone: string;
}
export interface GuestResponse extends StateResponse {
  token: string;
}

export interface CrabProfileRequest {
  frame?: string;
  background?: string;
  title?: string;
}

export interface CrabNameRequest {
  name: string;
}
export type CrabAppearanceRequest = CrabAppearance;

export interface SortieStartRequest {
  siteId: string;
}

export interface SortieFinishRequest {
  sortieId: string;
  actions: SortieAction[];
}
export interface SortieSupplyRequest {
  sortieId: string;
  itemId: string;
  useId: string;
}
export interface TideChartRequest {
  itemId: string;
  regionId: string;
  useId: string;
}
export interface SortieFinishResponse extends StateResponse {
  summary: SortieSummary;
}

export interface GearEquipRequest {
  index: number;
  itemId: string | null;
}

export interface UpgradeBuyRequest {
  trackId: string;
}

export interface PerkLearnRequest {
  perkId: string;
}

export type HomeDecorRequest = HomeOp;

export interface HomeArrangeRequest {
  ops: HomeOp[];
}

export interface JournalClaimRequest {
  section: JournalSectionId;
  at: number;
}

export interface JournalMeetRequest {
  npc: string;
}

export interface TradeRequest {
  merchantId: string;
  itemId: string;
  count: number;
}
export interface TradeResponse extends StateResponse {
  shells: number;
  order: boolean;
}

export interface CollectionDonateRequest {
  itemId: string;
}
export interface CollectionDonateResponse extends StateResponse {
  setId: string;
  completed: boolean;
  xp: number;
  levelFrom: number;
  levelTo: number;
}

export interface MailSendRequest {
  to: string;
  itemId?: string;
  shells?: number;
  phrase?: string;
}
export interface MailSendResponse extends StateResponse {
  left: number;
  social: number;
}
export interface MailOpenRequest {
  id: string;
}
export interface MailOpenResponse extends StateResponse {
  itemId?: string;
  shells?: number;
}

export interface SocialClaimRequest {
  at: number;
}
export interface AchievementClaimRequest {
  id: string;
}
export interface AchievementClaimResponse extends StateResponse {
  tiers: number[];
  shells: number;
  pearls: number;
  items: string[];
  profile: string[];
}

export interface MerchantClaimRequest {
  merchantId: string;
}
export interface MerchantGiftResponse extends StateResponse {
  itemId: string;
}
export interface MerchantRewardResponse extends StateResponse {
  shells: number;
  pearls: number;
  items: string[];
  level: number;
}

export interface CraftRequest {
  recipeId: string;
  count: number;
  picks?: PartPiece[];
}
export interface CraftResponse extends StateResponse {
  itemId: string;
  count: number;
  shells: number;
}


export interface ShopBuyRequest {
  offerId: string;
}

export type PayStore = "google_play" | "dev";

export interface ShopPurchaseRequest {
  productId: string;
  store: PayStore;
  token: string;
}

export interface ShopResponse extends StateResponse {
  grant: ShopGrant;
  granted: boolean;
}


export type AdStore = "admob" | "dev";

export interface AdStartRequest {
  placement: string;
  itemId?: string;
}
export interface AdStartResponse extends StateResponse {
  ticket: string;
}

export interface AdClaimRequest {
  ticket: string;
  store: AdStore;
  proof: string;
}
export interface AdClaimResponse extends StateResponse {
  reward: AdReward;
  granted: boolean;
}


export interface DailyClaimResponse extends StateResponse {
  slot: number;
  grant: ShopGrant;
  mailId: string | null;
}

export interface RouletteSpinResponse extends StateResponse {
  slot: number;
  grant: ShopGrant;
}

export interface MailClaimRequest {
  id?: string;
  pick?: string;
}
export interface MailClaimResponse extends StateResponse {
  grant: ShopGrant;
}

export interface SeasonBuyRequest {
  itemId: string;
}


export interface GoogleAuthRequest {
  idToken: string;
  timezone: string;
}

export interface SaveSummary {
  name: string | null;
  level: number;
  items: number;
  discovered: number;
  createdAt: number;
  lastSeenAt: number;
}

export interface AuthOkResponse extends StateResponse {
  status: "ok";
  token: string;
  switched: boolean;
}

export interface AuthConflictResponse {
  status: "conflict";
  ticket: string;
  device: SaveSummary;
  account: SaveSummary;
}

export type GoogleAuthResponse = AuthOkResponse | AuthConflictResponse;

export type ConflictChoice = "account" | "device";
export interface GoogleResolveRequest {
  ticket: string;
  choice: ConflictChoice;
}


export interface FriendEntry {
  uuid: string;
  name: string | null;
  level: number;
  profile?: CrabProfile;
  appearance?: CrabAppearance;
  at: number;
  online?: boolean;
  visitable?: boolean;
  homeItems?: number;
}

export interface FriendsResponse {
  friendCode: string;
  unlocked: boolean;
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

export interface FriendRequestRequest {
  code: string;
}
export interface FriendRequestResponse extends FriendsResponse {
  accepted: boolean;
}

export interface FriendTargetRequest {
  uuid: string;
}


export interface HomePrivacyRequest {
  privacy: HomePrivacy;
}

export interface VisitEnterRequest {
  uuid: string;
}
export interface VisitEnterResponse {
  host: VisitPeer;
  homeId: string;
  layout: HomeLayout;
  state: HostState;
  likes: number;
  liked: boolean;
  colors: Record<string, string>;
  serverNow: number;
  socialPoints?: number;
}

export interface VisitLikeRequest {
  uuid: string;
}
export interface VisitLikeResponse {
  likes: number;
  socialPoints?: number;
}


export interface PhotoUploadRequest {
  data: string;
}
export interface PhotoUploadResponse extends StateResponse {
  id: string;
}

export interface PhotoDeleteRequest {
  id: string;
}

export interface DeleteAccountRequest {
  confirm: true;
}

export interface DeleteAccountResponse {
  deleted: true;
}

export type ApiErrorCode =
  | "unauthorized"
  | "bad_request"
  | "bad_name"
  | "name_same"
  | "no_site"
  | "site_empty"
  | "tide_nothing"
  | "not_in_set"
  | "already_donated"
  | "mail_locked"
  | "mail_recipient_locked"
  | "mail_self"
  | "mail_limit"
  | "mail_recipient_today"
  | "mail_not_giftable"
  | "mail_bad"
  | "mailbox_full"
  | "mail_not_found"
  | "no_energy"
  | "sortie_active"
  | "no_sortie"
  | "not_claimable"
  | "no_room"
  | "home_full"
  | "merchant_gone"
  | "not_for_sale"
  | "not_enough"
  | "sold_out"
  | "no_shells"
  | "no_pearls"
  | "shop_limit"
  | "pay_unavailable"
  | "pay_invalid"
  | "receipt_used"
  | "ad_limit"
  | "ad_unavailable"
  | "ad_invalid"
  | "ad_used"
  | "daily_taken"
  | "roulette_used"
  | "mail_not_found"
  | "upgrade_max"
  | "upgrade_locked"
  | "no_perk_points"
  | "perk_none"
  | "recipe_locked"
  | "auth_unavailable"
  | "auth_invalid"
  | "account_other"
  | "ticket_invalid"
  | "friends_locked"
  | "friend_not_found"
  | "friend_self"
  | "friend_already"
  | "friend_duplicate"
  | "friends_full"
  | "requests_full"
  | "friend_unavailable"
  | "friend_no_request"
  | "friend_not_friend"
  | "visit_locked"
  | "visit_closed"
  | "visit_not_found"
  | "visit_self"
  | "visit_liked"
  | "photo_limit"
  | "photo_bad"
  | "photo_not_found"
  | "rate_limited"
  | "internal";

export interface ApiErrorBody {
  error: ApiErrorCode;
}

export const MAX_SORTIE_ACTIONS = 2000;

export const ApiPaths = {
  health: `/${API_VERSION}/health`,
  guest: `/${API_VERSION}/auth/guest`,
  state: `/${API_VERSION}/state`,
  crabName: `/${API_VERSION}/crab/name`,
  crabRename: `/${API_VERSION}/crab/rename`,
  crabProfile: `/${API_VERSION}/crab/profile`,
  crabAppearance: `/${API_VERSION}/crab/appearance`,
  sortieStart: `/${API_VERSION}/sortie/start`,
  sortieFinish: `/${API_VERSION}/sortie/finish`,
  sortieSupply: `/${API_VERSION}/sortie/supply`,
  tideChart: `/${API_VERSION}/map/tide`,
  gearEquip: `/${API_VERSION}/gear/equip`,
  upgradeBuy: `/${API_VERSION}/progress/upgrade`,
  perkLearn: `/${API_VERSION}/progress/perk`,
  perkReset: `/${API_VERSION}/progress/perk/reset`,
  homeDecor: `/${API_VERSION}/home/decor`,
  homeArrange: `/${API_VERSION}/home/arrange`,
  journalClaim: `/${API_VERSION}/journal/claim`,
  journalMeet: `/${API_VERSION}/journal/meet`,
  merchantSell: `/${API_VERSION}/merchant/sell`,
  merchantBuy: `/${API_VERSION}/merchant/buy`,
  merchantGift: `/${API_VERSION}/merchant/gift`,
  collectionDonate: `/${API_VERSION}/collection/donate`,
  mailSend: `/${API_VERSION}/mail/send`,
  socialClaim: `/${API_VERSION}/social/claim`,
  achievementClaim: `/${API_VERSION}/achievements/claim`,
  mailOpen: `/${API_VERSION}/mail/open`,
  merchantReward: `/${API_VERSION}/merchant/reward`,
  craft: `/${API_VERSION}/workshop/craft`,
  shopBuy: `/${API_VERSION}/shop/buy`,
  shopPurchase: `/${API_VERSION}/shop/purchase`,
  adStart: `/${API_VERSION}/ads/start`,
  adClaim: `/${API_VERSION}/ads/claim`,
  dailyClaim: `/${API_VERSION}/daily/claim`,
  rouletteSpin: `/${API_VERSION}/roulette/spin`,
  mailClaim: `/${API_VERSION}/mail/claim`,
  seasonBuy: `/${API_VERSION}/shop/season`,
  reset: `/${API_VERSION}/player/reset`,
  deleteAccount: `/${API_VERSION}/player/delete`,
  authGoogle: `/${API_VERSION}/auth/google`,
  authGoogleResolve: `/${API_VERSION}/auth/google/resolve`,
  friends: `/${API_VERSION}/friends`,
  friendRequest: `/${API_VERSION}/friends/request`,
  friendAccept: `/${API_VERSION}/friends/accept`,
  friendDecline: `/${API_VERSION}/friends/decline`,
  friendCancel: `/${API_VERSION}/friends/cancel`,
  friendRemove: `/${API_VERSION}/friends/remove`,
  homePrivacy: `/${API_VERSION}/home/privacy`,
  visitEnter: `/${API_VERSION}/visit/enter`,
  visitLike: `/${API_VERSION}/visit/like`,
  photoUpload: `/${API_VERSION}/photo`,
  photoDelete: `/${API_VERSION}/photo/delete`,
  photoFile: `/${API_VERSION}/photo/:owner/:id`,
  visitSocket: `/${API_VERSION}/visit/ws`,
  devEnergy: `/${API_VERSION}/dev/energy`,
  devSites: `/${API_VERSION}/dev/sites`,
  devGear: `/${API_VERSION}/dev/gear`,
} as const;

export const photoPath = (owner: string, id: string): string => `/${API_VERSION}/photo/${owner}/${id}`;
