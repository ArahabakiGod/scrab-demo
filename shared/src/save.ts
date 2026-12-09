// Player save schema. The server is the source of truth: it stores, migrates and changes the save. Any structure change means a new version plus a migration in MIGRATIONS. Device settings are not part of it.

import { emptyAdsState, type AdsState } from "./ads";
import { emptyDailyState, emptyRouletteState, type DailyState, type RouletteState } from "./daily";
import { appearanceOf, defaultAppearance, type CrabAppearance } from "./appearance";
import { getItem, statBase } from "./data";
import type { SiteState } from "./digsite";
import type { EnergyState } from "./energy";
import { emptyGear, GEAR_SLOT_COUNT, type Gear } from "./gear";
import { generateLayout, isRevealed } from "./digsite";
import { deliverByGull } from "./gull";
import { regionOfZone } from "./journal";
import { emptyHomeState, START_HOME_ID, type HomeLayout, type HomeState, type Placement, type PlaceMode } from "./home";
import { cellsSize, shapeCells, type Rotation } from "./grid-pack";
import { emptyMailState, type MailState } from "./mail";
import { emptyMerchantsState, type MerchantsState } from "./merchants";
import type { SocialState } from "./social-points";
import { emptyPerks, type PerksState } from "./progress";
import { emptyShopState, type ShopState } from "./shop";
import type { Sortie, SortieSummary } from "./sortie";
import { hasTraits, rollTraits, type ItemTraits } from "./traits";
import type { TutorialState } from "./tutorial";
import { addToStorage } from "./inventory";
import { DEFAULT_HOME_PRIVACY, type HomePrivacy } from "./visit";

export const SAVE_VERSION = 32;

export interface StoredItem {
  itemId: string;
  count: number;
  traits?: ItemTraits;
}

export interface PlayerIdentity {
  uuid: string;
  friendCode: string;
  linked: { google: number | null };
  homePrivacy: HomePrivacy;
}

export const PENDING_IDENTITY: PlayerIdentity = { uuid: "", friendCode: "", linked: { google: null }, homePrivacy: DEFAULT_HOME_PRIVACY };

export interface SaveData {
  version: number;
  createdAt: number;
  player: PlayerIdentity;
  lastSeenAt: number;
  crab: {
    name: string | null;
    level: number;
    xp: number;
    renames?: number;
    profile?: Partial<Record<"frame" | "background" | "title", string>>;
    appearance?: CrabAppearance;
    unlocks?: string[];
  };
  timezone: {
    id: string;
    changedAt: number | null;
  };
  currencies: {
    shells: number;
    pearls: number;
  };
  travelEnergy: EnergyState;
  gear: Gear;
  storage: StoredItem[];
  home: HomeState;
  photos?: string[];
  upgrades: Record<string, number>;
  perks: PerksState;
  collections?: Record<string, string[]>;
  social?: SocialState;
  stats?: Record<string, number>;
  achievements?: string[];
  discovered: string[];
  journal: {
    ground: string[];
    npc: string[];
    region: string[];
    cleared: Record<string, number>;
    claimed: string[];
  };
  merchants: MerchantsState;
  shop: ShopState;
  ads: AdsState;
  daily: DailyState;
  roulette: RouletteState;
  mail: MailState;
  sites: Record<string, SiteState>;
  mapUses?: string[];
  sortie: Sortie | null;
  lastSortie: { id: string; summary: SortieSummary } | null;
  tutorial?: TutorialState;
}

export function createNewSave(now: number, timezone: string, player: PlayerIdentity = PENDING_IDENTITY): SaveData {
  return {
    version: SAVE_VERSION,
    createdAt: now,
    player: { ...player, linked: { ...player.linked } },
    lastSeenAt: now,
    crab: { name: null, level: 1, xp: 0, appearance: defaultAppearance() },
    timezone: { id: timezone, changedAt: null },
    currencies: { shells: 0, pearls: 0 },
    travelEnergy: { value: statBase<number>("travel_max"), updatedAt: now },
    gear: emptyGear(),
    storage: [],
    home: emptyHomeState(),
    upgrades: {},
    perks: emptyPerks(),
    collections: {},
    discovered: [],
    journal: { ground: [], npc: [], region: [], cleared: {}, claimed: [] },
    merchants: emptyMerchantsState(),
    shop: emptyShopState(),
    ads: emptyAdsState(),
    daily: emptyDailyState(),
    roulette: emptyRouletteState(),
    mail: emptyMailState(),
    sites: {},
    sortie: null,
    lastSortie: null,
    tutorial: { step: "l1" },
  };
}

type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

const MIGRATIONS: Record<number, Migration> = {
  1: (d) => ({ ...d, settings: { controls: null }, sites: {} }),
  2: (d) => ({ ...d, sites: {} }),
  3: (d) => ({ ...d, settings: { ...(d.settings as object), language: null } }),
  4: (d) => ({ ...d, sites: {} }),
  5: (d) => ({ ...d, journal: { ground: [], npc: [], claimed: [] } }),
  6: ({ settings: _settings, ...d }) => ({ ...d, sortie: null, lastSortie: null }),
  7: (d) => {
    const oldSites = (d.sites ?? {}) as Record<string, Record<string, unknown>>;
    const sites = Object.fromEntries(Object.entries(oldSites).map(([zone, site]) => [zone, { ...site, clean: {} }]));
    const old = d.lastSortie as { id: string; summary?: { carried?: { itemId: string; count: number }[] } } | null;
    const oldItems = (old?.summary?.carried ?? []).map((c) => ({ ...c, fate: "carried" as const }));
    const base = {
      ...d,
      sites,
      sortie: null,
      journal: { ...(d.journal as object), cleared: {} },
      lastSortie: old ? { id: old.id, summary: { items: oldItems } } : null,
    } as unknown as SaveData;

    const gull = deliverByGull(base);
    const lastSortie =
      gull.items.length > 0
        ? { id: base.lastSortie?.id ?? "gull-v8", summary: { items: [...(base.lastSortie?.summary.items ?? []), ...gull.items] } }
        : base.lastSortie;
    return { ...gull.save, lastSortie } as unknown as Record<string, unknown>;
  },
  8: (d) => {
    const oldSites = (d.sites ?? {}) as Record<string, Record<string, unknown>>;
    const sites = Object.fromEntries(
      Object.entries(oldSites).map(([zone, site]) => {
        const hits = (site.hits as number[] | undefined) ?? [];
        const carried = (site.carried as Record<string, number> | undefined) ?? {};
        const oldClean = (site.clean as Record<string, number> | undefined) ?? {};
        const clean: Record<string, number> = {};
        try {
          const layout = generateLayout(site.eventId as string, site.seed as string);
          for (const [idx, strokes] of Object.entries(oldClean)) {
            const needed = 2 + (layout.items[Number(idx)]?.cells.length ?? 1);
            clean[idx] = Math.min(100, Math.floor((strokes / needed) * 100));
          }
        } catch {
        }
        const visited = hits.some((h) => h > 0) || Object.keys(carried).length > 0;
        return [zone, { ...site, clean, visits: visited ? 1 : 0 }];
      }),
    );
    return { ...d, sites };
  },
  9: (d) => {
    const sortie = d.sortie as Record<string, unknown> | null;
    return { ...d, gear: emptyGear(), sortie: sortie ? { ...sortie, gear: emptyGear() } : null };
  },
  10: (d) => {
    const toGear = (g: unknown): { tool: string | null; gadgets: string[] } => {
      const old = g as { tool?: string | null; gadget?: string | null } | undefined;
      return { tool: old?.tool ?? null, gadgets: old?.gadget ? [old.gadget] : [] };
    };
    const sortie = d.sortie as (Record<string, unknown> & { gear?: unknown }) | null;
    return { ...d, gear: toGear(d.gear), sortie: sortie ? { ...sortie, gear: toGear(sortie.gear) } : null };
  },
  11: (d) => {
    const { carry: _carry, ...rest } = d;
    const { pelicanCalls, ...currencies } = d.currencies as { shells: number; pelicanCalls?: number };
    const sortie = d.sortie as (Record<string, unknown> & { zoneId?: string }) | null;
    let sortieOut: Record<string, unknown> | null = null;
    if (sortie) {
      const { grids: _grids, uidSeq: _uidSeq, ...keep } = sortie;
      sortieOut = keep;
    }
    const base = { ...rest, currencies: { ...currencies, shells: currencies.shells + (pelicanCalls ?? 0) * 100 }, sortie: sortieOut } as unknown as SaveData;
    const busy = sortie?.zoneId ? { [sortie.zoneId]: base.sites[sortie.zoneId] } : {};
    const idle = Object.fromEntries(Object.entries(base.sites).filter(([zone]) => !(zone in busy)));
    const gull = deliverByGull({ ...base, sites: idle }, isRevealed);
    const lastSortie =
      gull.items.length > 0
        ? { id: base.lastSortie?.id ?? "gull-v12", summary: { items: [...(base.lastSortie?.summary.items ?? []), ...gull.items] } }
        : base.lastSortie;
    return { ...gull.save, sites: { ...gull.save.sites, ...busy }, lastSortie } as unknown as Record<string, unknown>;
  },
  12: (d) => ({ ...d, player: { ...PENDING_IDENTITY, linked: { ...PENDING_IDENTITY.linked } } }),
  13: (d) => ({ ...d, merchants: emptyMerchantsState() }),
  14: (d) => ({ ...d, home: emptyHomeState() }),
  15: (d) => {
    const home = (d.home ?? emptyHomeState()) as { layouts: Record<string, { ground: OldGround[]; hanging: V20Hanging[] }>; seq: number };
    const [fw, fd] = [70, 100];
    const layouts: Record<string, { ground: V16Ground[]; hanging: V20Hanging[] }> = {};
    for (const [id, l] of Object.entries(home.layouts)) {
      const target = id === "palm_bush" ? START_HOME_ID : id;
      layouts[target] = { ground: l.ground.map((p) => oldGroundToFloor(p, fw, fd)), hanging: l.hanging };
    }
    return { ...d, home: { layouts, seq: home.seq } };
  },
  16: (d) => {
    const home = (d.home ?? emptyHomeState()) as { layouts: Record<string, { ground: V16Ground[]; hanging: V20Hanging[] }>; seq: number };
    const layouts: Record<string, V20Layout> = {};
    for (const [id, l] of Object.entries(home.layouts)) {
      layouts[id] = { ground: l.ground.map(({ rot, ...p }) => ({ ...p, angle: rot * 90, flip: false, z: p.y })), hanging: l.hanging };
    }
    return { ...d, home: { layouts, seq: home.seq } };
  },
  17: (d) => {
    const who = String((d.player as { uuid?: string } | undefined)?.uuid ?? "") + "|" + String(d.createdAt ?? "");
    let storage: StoredItem[] = [];
    ((d.storage ?? []) as StoredItem[]).forEach((row, i) => {
      if (!hasTraits(row.itemId) || row.traits) {
        storage = addToStorage(storage, [row]);
        return;
      }
      for (let k = 0; k < row.count; k++) storage = addToStorage(storage, [{ itemId: row.itemId, count: 1, traits: rollTraits(row.itemId, `legacy|${who}|${i}|${k}`) }]);
    });
    const home = (d.home ?? emptyHomeState()) as V20HomeState;
    const layouts: Record<string, V20Layout> = {};
    const withTraits = <T extends { uid: string; itemId: string; traits?: ItemTraits }>(p: T): T =>
      hasTraits(p.itemId) && !p.traits ? { ...p, traits: rollTraits(p.itemId, `legacy|${who}|${p.uid}`) } : p;
    for (const [id, l] of Object.entries(home.layouts)) layouts[id] = { ground: l.ground.map(withTraits), hanging: l.hanging.map(withTraits) };
    return { ...d, storage, home: { layouts, seq: home.seq } };
  },
  18: (d) => {
    const who = String((d.player as { uuid?: string } | undefined)?.uuid ?? "") + "|" + String(d.createdAt ?? "");
    const retone = (itemId: string, t: (ItemTraits & { color?: unknown }) | undefined, key: string): ItemTraits | undefined => {
      if (!t || !("color" in t)) return t;
      const { color: _old, ...rest } = t;
      const tone = rollTraits(itemId, `retone|${who}|${key}`)?.tone;
      return tone === undefined ? (Object.keys(rest).length ? rest : undefined) : { ...rest, tone };
    };
    let storage: StoredItem[] = [];
    ((d.storage ?? []) as StoredItem[]).forEach((row, i) => {
      if (!row.traits || !("color" in row.traits)) {
        storage = addToStorage(storage, [row]);
        return;
      }
      for (let k = 0; k < row.count; k++) {
        const traits = retone(row.itemId, row.traits, `${i}|${k}`);
        storage = addToStorage(storage, [traits ? { itemId: row.itemId, count: 1, traits } : { itemId: row.itemId, count: 1 }]);
      }
    });
    const home = (d.home ?? emptyHomeState()) as V20HomeState;
    const layouts: Record<string, V20Layout> = {};
    const fix = <T extends { uid: string; itemId: string; traits?: ItemTraits }>(p: T): T => {
      const traits = retone(p.itemId, p.traits, p.uid);
      if (traits === p.traits) return p;
      const { traits: _t, ...rest } = p;
      return (traits ? { ...rest, traits } : rest) as T;
    };
    for (const [id, l] of Object.entries(home.layouts)) layouts[id] = { ground: l.ground.map(fix), hanging: l.hanging.map(fix) };
    return { ...d, storage, home: { layouts, seq: home.seq } };
  },
  19: (d) => {
    const home = (d.home ?? emptyHomeState()) as V20HomeState;
    const old = home.layouts[START_HOME_ID];
    if (!old) return d;
    const [fw, fd] = [120, 60];
    const [ow, od] = [70, 100];
    const cm = (v: number, max: number) => Number(Math.min(max, Math.max(0, v)).toFixed(1));
    const ground = old.ground.map((p) => {
      const y = cm((p.y * fd) / od, fd);
      return { ...p, x: cm(p.x + (fw - ow) / 2, fw), y, z: Number((p.z - p.y + y).toFixed(3)) };
    });
    const hanging = old.hanging.map((p) => ({ ...p, point: p.point + 1 }));
    return { ...d, home: { layouts: { ...home.layouts, [START_HOME_ID]: { ground, hanging } }, seq: home.seq } };
  },
  20: (d) => {
    const home = (d.home ?? emptyHomeState()) as V20HomeState;
    const modes = (itemId: string): PlaceMode[] => {
      try {
        return getItem(itemId).place ?? ["lay"];
      } catch {
        return ["lay"];
      }
    };
    const [width, points, hangAt] = [120, 5, 40];
    const layouts: Record<string, HomeLayout> = {};
    for (const [id, l] of Object.entries(home.layouts)) {
      const items: Placement[] = [];
      for (const g of l.ground ?? []) {
        const m = modes(g.itemId);
        const mode: PlaceMode = m.includes("lay") ? "lay" : m.includes("stand") ? "stand" : "lay";
        const base: Placement = { uid: g.uid, itemId: g.itemId, mode, on: { kind: "floor" }, x: g.x, y: g.y, angle: mode === "lay" ? g.angle : 0, flip: g.flip, z: g.z };
        items.push(g.traits ? { ...base, traits: g.traits } : base);
      }
      for (const h of l.hanging ?? []) {
        const x = Number((((h.point + 0.5) / points) * width).toFixed(1));
        const hang = modes(h.itemId).includes("hang");
        const base: Placement = hang
          ? { uid: h.uid, itemId: h.itemId, mode: "hang", on: { kind: "wall" }, x, y: hangAt, angle: 0, flip: false, z: hangAt }
          : { uid: h.uid, itemId: h.itemId, mode: "lay", on: { kind: "floor" }, x, y: 5, angle: 0, flip: false, z: 5 };
        items.push(h.traits ? { ...base, traits: h.traits } : base);
      }
      layouts[id] = { items };
    }
    return { ...d, home: { layouts, seq: home.seq } };
  },
  21: (d) => ({ ...d, shop: emptyShopState() }),
  22: (d) => ({ ...d, ads: emptyAdsState() }),
  23: (d) => ({ ...d, player: { ...(d.player as object), homePrivacy: DEFAULT_HOME_PRIVACY } }),
  24: (d) => {
    const old = (d.sites ?? {}) as Record<string, { id: string } | undefined>;
    return { ...d, sites: Object.fromEntries(Object.values(old).flatMap((site) => (site ? [[site.id, site]] : []))) };
  },
  25: (d) => ({ ...d, crab: { ...(d.crab as object), appearance: defaultAppearance() } }),
  26: (d) => {
    const crab = d.crab as { appearance?: Parameters<typeof appearanceOf>[0]["appearance"] };
    return { ...d, crab: { ...crab, appearance: appearanceOf(crab) } };
  },
  27: (d) => {
    const toSlots = (g: unknown): Gear => {
      const old = g as { tool?: string | null; gadgets?: (string | null)[] } | undefined;
      const slots = [old?.tool ?? null, ...(old?.gadgets ?? [])].slice(0, GEAR_SLOT_COUNT);
      while (slots.length > 0 && slots[slots.length - 1] === null) slots.pop();
      return { slots };
    };
    const sortie = d.sortie as (Record<string, unknown> & { gear?: unknown }) | null;
    return { ...d, gear: toSlots(d.gear), sortie: sortie ? { ...sortie, gear: toSlots(sortie.gear) } : null };
  },
  28: (d) => {
    const journal = d.journal as Record<string, unknown> & { cleared?: Record<string, number> };
    const zones = Object.values((d.sites ?? {}) as Record<string, SiteState>).filter((s) => (s.visits ?? 0) > 0).map((s) => s.zoneId);
    const sortie = d.sortie as { zoneId?: string } | null;
    if (sortie?.zoneId) zones.push(sortie.zoneId);
    if (zones.length === 0 && Object.keys(journal.cleared ?? {}).length > 0) zones.push(TUTORIAL_ZONE);
    const region = [...new Set(zones.map(regionOfZone).filter((r): r is string => r !== null))];
    return { ...d, journal: { ...journal, region } };
  },
  29: (d) => ({ ...d, upgrades: {}, perks: emptyPerks() }),
  30: (d) => ({ ...d, daily: emptyDailyState(), roulette: emptyRouletteState(), mail: emptyMailState() }),
  31: (d) => ({ ...d, mail: { ...emptyMailState(), ...(d.mail as object) } }),
};

const TUTORIAL_ZONE = "surf_line";

interface V20Ground {
  uid: string;
  itemId: string;
  x: number;
  y: number;
  angle: number;
  flip: boolean;
  z: number;
  traits?: ItemTraits;
}
interface V20Hanging {
  uid: string;
  itemId: string;
  point: number;
  traits?: ItemTraits;
}
interface V20Layout {
  ground: V20Ground[];
  hanging: V20Hanging[];
}
interface V20HomeState {
  layouts: Record<string, V20Layout>;
  seq: number;
}

interface V16Ground {
  uid: string;
  itemId: string;
  x: number;
  y: number;
  rot: Rotation;
}

interface OldGround {
  uid: string;
  itemId: string;
  x: number;
  y: number;
  rot: Rotation;
}
const OLD_GRID = 6;

function oldGroundToFloor(p: OldGround, fw: number, fd: number): V16Ground {
  let w = 1;
  let h = 1;
  try {
    const size = cellsSize(shapeCells(getItem(p.itemId).shape, p.rot));
    w = size.w;
    h = size.h;
  } catch {
    // предмет убрали из игры: ставим по левому верхнему углу
  }
  const cm = (cells: number, total: number) => Number(((cells / OLD_GRID) * total).toFixed(1));
  return { uid: p.uid, itemId: p.itemId, x: cm(p.x + w / 2, fw), y: cm(p.y + h / 2, fd), rot: p.rot };
}

export function migrateSave(raw: unknown): SaveData {
  if (!raw || typeof raw !== "object") throw new Error("Save is not an object");
  let data = raw as Record<string, unknown>;
  let version = typeof data.version === "number" ? data.version : 0;
  if (version > SAVE_VERSION) throw new Error(`Save version ${version} is newer than the game (${SAVE_VERSION})`);
  while (version < SAVE_VERSION) {
    const m = MIGRATIONS[version];
    if (!m) throw new Error(`No migration from save version ${version}`);
    data = { ...m(data), version: version + 1 };
    version++;
  }
  return data as unknown as SaveData;
}

export function serializeSave(save: SaveData): string {
  return JSON.stringify(save);
}

export function parseSave(json: string): SaveData {
  return migrateSave(JSON.parse(json));
}
