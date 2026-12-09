// Global client state. React reads it through useGame(), Phaser through useGame.getState() / subscribe().
// The server is the source of truth for progress; here lives a copy of the save plus what only the device knows. During a sortie the client plays on its own: actions are applied to the copy with the shared logic and written to a journal, which the server replays when the crab goes home.

import { create } from "zustand";
import type { CrabAppearanceRequest, MailSendRequest } from "@scrab/shared/api";
import type { AuthConflictResponse, AuthOkResponse, ConflictChoice, CraftRequest, CrabProfileRequest, FriendsResponse, StateResponse, TradeRequest } from "@scrab/shared/api";
import type { AdReward } from "@scrab/shared/ads";
import { detectTimezone } from "@scrab/shared/clock";
import { socialData, type JournalSectionId, type ShopGrant } from "@scrab/shared/data";
import type { CleanResult, DigResult, HintResult } from "@scrab/shared/digsite";
import { currentEnergy, travelEnergyParams } from "@scrab/shared/energy";
import { FALLBACK_LANG } from "@scrab/shared/i18n/languages";
import type { SaveData } from "@scrab/shared/save";
import type { HomeOp } from "@scrab/shared/home";
import type { HomePrivacy } from "@scrab/shared/visit";
import { getProduct, productAvailable } from "@scrab/shared/shop";
import {
  applySortieAction, replaySortie, sortieDig, sortieHint, type Sortie, type SortieAction, type SortieRejected, type SortieStep, type SortieSummary,
} from "@scrab/shared/sortie";
import { currentLanguage, resolveLanguage, switchLanguage } from "../i18n";
import { setToneColors } from "../game/palette";
import { ApiError, api, type FriendAction } from "../net/api";
import { goBehindClouds } from "./mapTransit";
import { SignInCancelled, signInWithGoogle } from "../platform/auth";
import { AdCancelled, adsSupported, AdsUnavailable, showRewardedAd } from "../platform/ads";
import { BillingUnavailable, purchase, PurchaseCancelled } from "../platform/billing";
import {
  DEFAULT_SETTINGS, clearLocal, loadSettings, loadSortieLog, saveSettings, saveSortieLog, type ControlScheme, type DeviceSettings,
} from "./local";

export type Screen = "hub" | "dig" | "home";

export type Outcome = "ok" | "offline" | "busy" | "home_too_many" | ApiError["code"];

export type ProgressTab = "upgrades" | "perks";

export interface TradeResult {
  shells: number;
  order: boolean;
}

export interface FriendshipRewardResult {
  shells: number;
  pearls: number;
  items: string[];
  level: number;
}

export interface CraftResult {
  itemId: string;
  count: number;
  shells: number;
}

export type SignInOutcome = Outcome | "linked" | "switched" | "conflict" | "cancelled";

interface GameState {
  status: "loading" | "ready" | "offline" | "error";
  error: string | null;
  save: SaveData | null;
  settings: DeviceSettings;
  now: number;
  screen: Screen;
  sortie: Sortie | null;
  sortieLog: SortieAction[];
  busy: boolean;
  settingsOpen: boolean;
  journalOpen: boolean;
  crabOpen: boolean;
  tradeOpen: boolean;
  workshopOpen: boolean;
  gearOpen: boolean;
  progressTab: ProgressTab | null;
  shopSection: string | null;
  journalTarget: { section: JournalSectionId; id: string } | null;
  lastSortieOpen: boolean;
  levelUp: { from: number; to: number } | null;
  previewSite: string | null;
  cleaning: number | null;
  revisitSite: string | null;
  foundOpen: boolean;
  exitAsk: boolean;
  lang: string;
  friendsOpen: boolean;
  friends: FriendsResponse | null;
  friendsBusy: boolean;
  accountConflict: AuthConflictResponse | null;

  load(): Promise<void>;
  tick(): void;
  refresh(): Promise<void>;
  setCrabName(name: string): Promise<Outcome>;
  renameCrab(name: string): Promise<Outcome>;
  setProfile(patch: CrabProfileRequest): Promise<Outcome>;
  setAppearance(appearance: CrabAppearanceRequest): Promise<Outcome>;
  setControls(scheme: ControlScheme): void;
  setSound(on: boolean): void;
  setSoundVolume(v: number): void;
  setMusic(on: boolean): void;
  setSideCollapsed(collapsed: boolean): void;
  rememberMapRegion(id: string): void;
  setTutorialHints(on: boolean): void;
  setHomeGrid(on: boolean): void;
  setItemAnims(v: boolean | null): void;
  setFpsMeter(on: boolean): void;
  setMusicVolume(v: number): void;
  setLanguage(code: string | null): Promise<void>;
  setSettingsOpen(open: boolean): void;
  setExitAsk(open: boolean): void;
  setJournalOpen(open: boolean): void;
  setCrabOpen(open: boolean): void;
  setTradeOpen(open: boolean): void;
  setWorkshopOpen(open: boolean): void;
  setGearOpen(open: boolean): void;
  setProgressOpen(tab: ProgressTab | null): void;
  buyUpgrade(trackId: string): Promise<Outcome>;
  learnPerk(perkId: string): Promise<Outcome>;
  resetPerks(): Promise<Outcome>;
  openShop(section: string | null): void;
  openJournalEntry(section: JournalSectionId, id: string): void;
  setLastSortieOpen(open: boolean): void;
  setLevelUp(levelUp: { from: number; to: number } | null): void;
  openPreview(siteId: string): void;
  closePreview(): void;
  openClean(itemIndex: number): void;
  closeClean(): void;
  cleanProgress(itemIndex: number, percent: number): CleanResult | SortieRejected | null;
  setFoundOpen(open: boolean): void;
  askExpedition(siteId: string): Promise<Outcome | null>;
  confirmRevisit(go: boolean): Promise<Outcome | null>;
  equipGear(index: number, itemId: string | null): Promise<Outcome>;
  saveHome(ops: HomeOp[]): Promise<Outcome>;
  claimJournalReward(section: JournalSectionId, at: number): Promise<Outcome>;
  meetNpc(id: string): Promise<void>;
  trade(kind: "sell" | "buy", req: TradeRequest): Promise<TradeResult | Outcome>;
  sendMail(req: MailSendRequest): Promise<{ left: number; social: number } | Outcome>;
  claimSocialReward(at: number): Promise<Outcome>;
  claimAchievement(id: string): Promise<{ shells: number; pearls: number; items: string[]; profile: string[] } | Outcome>;
  openMail(id: string): Promise<{ itemId?: string; shells?: number } | Outcome>;
  donateToCollection(itemId: string): Promise<{ setId: string; completed: boolean; xp: number } | Outcome>;
  merchantGift(merchantId: string): Promise<{ itemId: string } | Outcome>;
  friendshipReward(merchantId: string): Promise<FriendshipRewardResult | Outcome>;
  craft(req: CraftRequest): Promise<CraftResult | Outcome>;
  shopBuy(offerId: string): Promise<ShopGrant | Outcome>;
  serverCall<T extends StateResponse>(call: () => Promise<T>): Promise<T | Outcome>;
  shopPurchase(productId: string): Promise<ShopGrant | Outcome | "cancelled">;
  watchAd(placement: string, itemId?: string): Promise<AdReward | Outcome | "cancelled">;
  goTo(screen: Screen): void;
  startExpedition(siteId: string): Promise<Outcome>;
  dig(cell: number): DigResult | SortieRejected | null;
  useSupply(itemId: string): Promise<Outcome>;
  spendHint(): HintResult | SortieRejected | null;
  endSortie(): Promise<SortieSummary | Outcome>;
  resetSave(): Promise<void>;
  deleteAccount(): Promise<Outcome>;
  setFriendsOpen(open: boolean): void;
  setHomePrivacy(privacy: HomePrivacy): Promise<Outcome>;
  uploadPhoto(data: string): Promise<{ outcome: Outcome; id: string | null }>;
  deletePhoto(id: string): Promise<Outcome>;
  loadFriends(): Promise<Outcome>;
  sendFriendRequest(code: string): Promise<Outcome | "accepted">;
  friendAction(action: FriendAction, uuid: string): Promise<Outcome>;
  signInGoogle(devName?: string): Promise<SignInOutcome>;
  resolveAccountConflict(choice: ConflictChoice): Promise<SignInOutcome>;
  dismissAccountConflict(): void;
  devRefillEnergy(): Promise<Outcome>;
  devRefreshSites(): Promise<Outcome>;
  devGiveGear(): Promise<Outcome>;
}

const VOLUME_SAVE_MS = 400;

let clockOffset = 0;
const serverNow = () => Date.now() + clockOffset;

export const outcomeOf = (e: unknown): Outcome => {
  if (e instanceof ApiError) return e.code === "network" ? "offline" : e.code;
  throw e;
};

export const useGame = create<GameState>((set, get) => {
  let logWrites = Promise.resolve();
  const persistLog = () => {
    const { sortie, sortieLog } = get();
    const log = sortie ? { id: sortie.id, actions: sortieLog } : null;
    logWrites = logWrites.then(() => saveSortieLog(log)).catch(() => undefined);
  };

  const adopt = (r: StateResponse, explicitLog?: SortieAction[]) => {
    clockOffset = r.serverNow - Date.now();
    setToneColors(r.colors);
    const base = r.save;
    if (!base.sortie) {
      set({ save: base, sortie: null, sortieLog: [], now: r.serverNow });
      return;
    }
    const { sortie, sortieLog } = get();
    const log = explicitLog ?? (sortie?.id === base.sortie.id ? sortieLog : []);
    const played = replaySortie(base, base.sortie, log);
    set({ save: played.save, sortie: played.sortie, sortieLog: log.slice(0, played.applied), now: r.serverNow });
  };

  const mutate = async (call: () => Promise<StateResponse>): Promise<Outcome> => {
    if (get().busy) return "busy";
    set({ busy: true });
    try {
      adopt(await call());
      return "ok";
    } catch (e) {
      return outcomeOf(e);
    } finally {
      set({ busy: false });
    }
  };

  const act = <R extends { ok: boolean }>(action: SortieAction, step: (save: SaveData, sortie: Sortie) => SortieStep<R>) => {
    const { save, sortie, sortieLog } = get();
    if (!save || !sortie) return null;
    const r = step(save, sortie);
    if (r.result.ok) {
      set({ save: r.save, sortie: r.sortie, sortieLog: [...sortieLog, action] });
      persistLog();
    }
    return r.result;
  };

  const adoptAccount = (r: AuthOkResponse): SignInOutcome => {
    set({ accountConflict: null });
    if (!r.switched) {
      adopt(r);
      return "linked";
    }
    adopt(r, []);
    persistLog();
    set({ friends: null, screen: get().sortie ? "dig" : "home" });
    return "switched";
  };

  const socialCall = async <T extends FriendsResponse>(call: () => Promise<T>): Promise<T | Outcome> => {
    if (get().friendsBusy) return "busy";
    set({ friendsBusy: true });
    try {
      const r = await call();
      set({ friends: r });
      return r;
    } catch (e) {
      return outcomeOf(e);
    } finally {
      set({ friendsBusy: false });
    }
  };

  const updateSettings = (patch: Partial<DeviceSettings>) => {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    void saveSettings(settings);
  };

  let volumeSave = 0;
  const updateVolume = (patch: Partial<DeviceSettings>) => {
    set({ settings: { ...get().settings, ...patch } });
    window.clearTimeout(volumeSave);
    volumeSave = window.setTimeout(() => void saveSettings(get().settings), VOLUME_SAVE_MS);
  };

  const applyLanguage = async (choice: string | null) => {
    const lang = resolveLanguage(choice);
    try {
      await switchLanguage(lang);
      return lang;
    } catch {
      await switchLanguage(FALLBACK_LANG);
      return FALLBACK_LANG;
    }
  };

  const doLoad = async () => {
    const settings = await loadSettings();
    set({ settings, lang: await applyLanguage(settings.language), status: "loading", error: null });
    try {
      const r = await api.session(detectTimezone());
      const log = await loadSortieLog();
      adopt(r, log && log.id === r.save.sortie?.id ? log.actions : []);
      set({ status: "ready", screen: get().sortie ? "dig" : "home" });
      if (r.save.crab.level >= socialData.friends.unlock_level) void get().loadFriends();
    } catch (e) {
      const offline = e instanceof ApiError && e.code === "network";
      set({ status: offline ? "offline" : "error", error: e instanceof Error ? e.message : String(e) });
    }
  };
  let loading: Promise<void> | null = null;

  return {
    status: "loading",
    error: null,
    save: null,
    settings: DEFAULT_SETTINGS,
    now: Date.now(),
    screen: "home",
    sortie: null,
    sortieLog: [],
    busy: false,
    settingsOpen: false,
    journalOpen: false,
    crabOpen: false,
    tradeOpen: false,
    workshopOpen: false,
    gearOpen: false,
    progressTab: null,
    shopSection: null,
    journalTarget: null,
    lastSortieOpen: false,
    levelUp: null,
    previewSite: null,
    cleaning: null,
    revisitSite: null,
    foundOpen: false,
    exitAsk: false,
    lang: currentLanguage(),
    friendsOpen: false,
    friends: null,
    friendsBusy: false,
    accountConflict: null,

    load() {
      loading ??= doLoad().finally(() => { loading = null; });
      return loading;
    },

    tick() {
      set({ now: serverNow() });
    },

    async refresh() {
      if (get().status !== "ready" || get().sortie || get().busy) return;
      try {
        adopt(await api.state());
      } catch {
      }
    },

    setCrabName(name) {
      return mutate(() => api.crabName(name));
    },

    renameCrab(name) {
      return mutate(() => api.crabRename(name));
    },

    setProfile(patch) {
      return mutate(() => api.crabProfile(patch));
    },
    setAppearance(appearance) {
      return mutate(() => api.crabAppearance(appearance));
    },

    setControls(scheme) {
      updateSettings({ controls: scheme });
    },

    setSound(on) {
      updateSettings({ sound: on });
    },

    setSoundVolume(v) {
      updateVolume({ soundVolume: Math.max(0, Math.min(1, v)) });
    },

    setMusic(on) {
      updateSettings({ music: on });
    },

    setSideCollapsed(collapsed) {
      updateSettings({ sideCollapsed: collapsed });
    },

    rememberMapRegion(id) {
      const { mapRegion, seenRegions } = get().settings;
      if (mapRegion === id && seenRegions.includes(id)) return;
      updateSettings({ mapRegion: id, seenRegions: seenRegions.includes(id) ? seenRegions : [...seenRegions, id] });
    },

    setTutorialHints(on) {
      updateSettings({ tutorialHints: on });
    },

    setHomeGrid(on) {
      updateSettings({ homeGrid: on });
    },

    setItemAnims(v) {
      updateSettings({ itemAnims: v });
    },

    setFpsMeter(on) {
      updateSettings({ fpsMeter: on });
    },

    setMusicVolume(v) {
      updateVolume({ musicVolume: Math.max(0, Math.min(1, v)) });
    },

    async setLanguage(code) {
      const lang = await applyLanguage(code);
      updateSettings({ language: code });
      set({ lang });
    },

    setSettingsOpen(open) {
      set({ settingsOpen: open });
    },

    setExitAsk(open) {
      set({ exitAsk: open });
    },

    setJournalOpen(open) {
      set({ journalOpen: open, journalTarget: null });
    },

    setCrabOpen(open) {
      set({ crabOpen: open });
    },

    setTradeOpen(open) {
      set({ tradeOpen: open });
    },

    setWorkshopOpen(open) {
      set({ workshopOpen: open });
    },

    setProgressOpen(tab) {
      set({ progressTab: tab });
    },

    buyUpgrade(trackId) {
      return mutate(() => api.upgradeBuy(trackId));
    },

    learnPerk(perkId) {
      return mutate(() => api.perkLearn(perkId));
    },

    resetPerks() {
      return mutate(() => api.perkReset());
    },

    setGearOpen(open) {
      set({ gearOpen: open });
    },

    openShop(section) {
      set({ shopSection: section && !get().sortie ? section : null });
    },

    openJournalEntry(section, id) {
      set({ journalOpen: true, journalTarget: { section, id } });
    },

    setLastSortieOpen(open) {
      set({ lastSortieOpen: open });
    },

    setLevelUp(levelUp) {
      set({ levelUp });
    },

    openPreview(siteId) {
      if (!get().sortie) set({ previewSite: siteId });
    },

    closePreview() {
      set({ previewSite: null });
    },

    openClean(itemIndex) {
      if (get().sortie) set({ cleaning: itemIndex });
    },

    closeClean() {
      set({ cleaning: null });
    },

    cleanProgress(itemIndex, percent) {
      const action: SortieAction = { t: "clean", item: itemIndex, progress: percent };
      return act(action, (save, sortie) => applySortieAction(save, sortie, action) as SortieStep<CleanResult>);
    },

    setFoundOpen(open) {
      set({ foundOpen: open });
    },

    async askExpedition(siteId) {
      const site = get().save?.sites[siteId];
      if (site && site.visits > 0) {
        set({ revisitSite: siteId });
        return null;
      }
      return get().startExpedition(siteId);
    },

    async confirmRevisit(go) {
      const zone = get().revisitSite;
      set({ revisitSite: null });
      return go && zone ? get().startExpedition(zone) : null;
    },

    equipGear(index, itemId) {
      return mutate(() => api.gearEquip({ index, itemId }));
    },

    async uploadPhoto(data) {
      let id: string | null = null;
      const outcome = await mutate(async () => {
        const r = await api.photoUpload(data);
        id = r.id;
        return r;
      });
      return { outcome, id: outcome === "ok" ? id : null };
    },

    deletePhoto(id) {
      return mutate(() => api.photoDelete(id));
    },

    saveHome(ops) {
      if (get().sortie) return Promise.resolve("sortie_active");
      return mutate(() => api.homeArrange({ ops }));
    },

    async claimJournalReward(section, at) {
      if (get().sortie) return "not_claimable";
      return mutate(() => api.journalClaim({ section, at }));
    },

    async meetNpc(id) {
      await mutate(() => api.journalMeet(id));
    },

    async trade(kind, req) {
      if (get().sortie) return "sortie_active";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await (kind === "sell" ? api.merchantSell(req) : api.merchantBuy(req));
        adopt(r);
        return { shells: r.shells, order: r.order };
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async sendMail(req) {
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.mailSend(req);
        adopt(r);
        return { left: r.left, social: r.social };
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async claimSocialReward(at) {
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        adopt(await api.socialClaim(at));
        return "ok";
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async claimAchievement(id) {
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.achievementClaim(id);
        adopt(r);
        return { shells: r.shells, pearls: r.pearls, items: r.items, profile: r.profile };
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async openMail(id) {
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.mailOpen(id);
        adopt(r);
        return { ...(r.itemId ? { itemId: r.itemId } : {}), ...(r.shells ? { shells: r.shells } : {}) };
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async donateToCollection(itemId) {
      if (get().sortie) return "sortie_active";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.collectionDonate({ itemId });
        adopt(r);
        if (r.levelTo > r.levelFrom) set({ levelUp: { from: r.levelFrom, to: r.levelTo } });
        return { setId: r.setId, completed: r.completed, xp: r.xp };
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async merchantGift(merchantId) {
      if (get().sortie) return "sortie_active";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.merchantGift({ merchantId });
        adopt(r);
        return { itemId: r.itemId };
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async friendshipReward(merchantId) {
      if (get().sortie) return "sortie_active";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.merchantReward({ merchantId });
        adopt(r);
        return { shells: r.shells, pearls: r.pearls, items: r.items, level: r.level };
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async craft(req) {
      if (get().sortie) return "sortie_active";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.craft(req);
        adopt(r);
        return { itemId: r.itemId, count: r.count, shells: r.shells };
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async serverCall(call) {
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await call();
        adopt(r);
        return r;
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async shopBuy(offerId) {
      if (get().sortie) return "sortie_active";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.shopBuy({ offerId });
        adopt(r);
        return r.grant;
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async shopPurchase(productId) {
      const product = getProduct(productId);
      if (!product) return "bad_request";
      const save = get().save;
      if (save && !productAvailable(save, product)) return "shop_limit";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        let receipt;
        try {
          receipt = await purchase(product.sku);
        } catch (e) {
          if (e instanceof PurchaseCancelled) return "cancelled";
          if (e instanceof BillingUnavailable) return "pay_unavailable";
          throw e;
        }
        const r = await api.shopPurchase({ productId, store: receipt.store, token: receipt.token });
        adopt(r);
        return r.grant;
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async watchAd(placement, itemId) {
      if (!adsSupported()) return "ad_unavailable";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        const started = await api.adStart({ placement, itemId });
        adopt(started);
        let shown;
        try {
          shown = await showRewardedAd(started.ticket);
        } catch (e) {
          if (e instanceof AdCancelled) return "cancelled";
          if (e instanceof AdsUnavailable) return "ad_unavailable";
          throw e;
        }
        const r = await api.adClaim({ ticket: started.ticket, store: shown.store, proof: shown.proof });
        adopt(r);
        return r.reward;
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    goTo(screen) {
      if (get().sortie && screen !== "dig") return;
      const from = get().screen;
      if ((screen === "hub" && from === "home") || (screen === "home" && from === "hub")) {
        void goBehindClouds(screen);
        return;
      }
      set({ screen });
    },

    async startExpedition(siteId) {
      if (get().busy) return "busy";
      const r = await mutate(() => api.sortieStart(siteId));
      if (r === "sortie_active") await mutate(() => api.state());
      if (get().sortie) set({ screen: "dig" });
      return r;
    },

    useSupply(itemId) {
      const sortie = get().sortie;
      if (!sortie) return Promise.resolve("no_sortie");
      return mutate(() => api.sortieSupply({ sortieId: sortie.id, itemId, useId: crypto.randomUUID() }));
    },

    dig(cell) {
      return act({ t: "dig", cell }, (save, sortie) => sortieDig(save, sortie, cell));
    },

    spendHint() {
      return act({ t: "hint" }, sortieHint);
    },

    async endSortie() {
      const { sortie, sortieLog, busy } = get();
      if (!sortie) return "no_sortie";
      if (busy) return "busy";
      set({ busy: true });
      try {
        const r = await api.sortieFinish({ sortieId: sortie.id, actions: sortieLog });
        adopt(r, []);
        persistLog();
        set({ screen: "home", cleaning: null, foundOpen: false });
        return r.summary;
      } catch (e) {
        const outcome = outcomeOf(e);
        if (outcome === "no_sortie") {
          set({ sortie: null, sortieLog: [], screen: "home", busy: false, cleaning: null, foundOpen: false });
          persistLog();
          void get().refresh();
        }
        return outcome;
      } finally {
        set({ busy: false });
      }
    },

    devRefillEnergy() {
      return mutate(() => api.devEnergy());
    },

    devRefreshSites() {
      return mutate(() => api.devSites());
    },

    devGiveGear() {
      return mutate(() => api.devGear());
    },

    async resetSave() {
      const r = await api.reset().catch(outcomeOf);
      if (typeof r === "string") return;
      await clearLocal();
      set({ friends: null, friendsOpen: false, accountConflict: null });
      set({ settings: DEFAULT_SETTINGS, screen: "home", settingsOpen: false, journalOpen: false, crabOpen: false, progressTab: null, journalTarget: null, lastSortieOpen: false, levelUp: null, previewSite: null, cleaning: null, foundOpen: false, revisitSite: null, lang: await applyLanguage(null) });
      adopt(r, []);
    },

    async deleteAccount() {
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        try {
          await api.deleteAccount();
        } catch (e) {
          return outcomeOf(e);
        }
        await clearLocal();
        set({ friends: null, friendsOpen: false, accountConflict: null, screen: "home", settingsOpen: false, journalOpen: false, crabOpen: false, progressTab: null, journalTarget: null, lastSortieOpen: false, levelUp: null, previewSite: null, cleaning: null, foundOpen: false, revisitSite: null, save: null, sortie: null, sortieLog: [], status: "loading" });
        await doLoad();
        return "ok";
      } finally {
        set({ busy: false });
      }
    },

    setFriendsOpen(open) {
      set({ friendsOpen: open });
    },

    setHomePrivacy(privacy) {
      return mutate(() => api.homePrivacy(privacy));
    },

    async loadFriends() {
      const r = await socialCall(() => api.friends());
      return typeof r === "string" ? r : "ok";
    },

    async sendFriendRequest(code) {
      const r = await socialCall(() => api.friendRequest(code));
      if (typeof r === "string") return r;
      return r.accepted ? "accepted" : "ok";
    },

    async friendAction(action, uuid) {
      const r = await socialCall(() => api.friendAction(action, uuid));
      return typeof r === "string" ? r : "ok";
    },

    async signInGoogle(devName) {
      if (get().sortie) return "sortie_active";
      if (get().busy) return "busy";
      let idToken: string;
      try {
        idToken = await signInWithGoogle(devName);
      } catch (e) {
        return e instanceof SignInCancelled ? "cancelled" : "auth_unavailable";
      }
      set({ busy: true });
      try {
        const r = await api.authGoogle(idToken, detectTimezone());
        if (r.status === "conflict") {
          set({ accountConflict: r, settingsOpen: false });
          return "conflict";
        }
        return adoptAccount(r);
      } catch (e) {
        return outcomeOf(e);
      } finally {
        set({ busy: false });
      }
    },

    async resolveAccountConflict(choice) {
      const conflict = get().accountConflict;
      if (!conflict) return "ticket_invalid";
      if (get().busy) return "busy";
      set({ busy: true });
      try {
        return adoptAccount(await api.resolveAccount(conflict.ticket, choice));
      } catch (e) {
        const outcome = outcomeOf(e);
        if (outcome === "ticket_invalid") set({ accountConflict: null });
        return outcome;
      } finally {
        set({ busy: false });
      }
    },

    dismissAccountConflict() {
      set({ accountConflict: null });
    },
  };
});

export function selectTravelEnergy(s: GameState): number {
  return s.save ? currentEnergy(s.save.travelEnergy, travelEnergyParams(s.save), s.now) : 0;
}
