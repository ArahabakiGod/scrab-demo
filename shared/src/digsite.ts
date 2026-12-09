// Dig site: generation from an event (deterministic by seed), digging, finds, hints. A site has a fixed number of layers set by its difficulty; each layer cell is made of a rock whose hardness is the number of taps needed to break it. The layout is never saved: it is regenerated from the seed.

import { eventsData, getEvent, getItem, statBase, tutorialData, type DifficultyDef, type DifficultyId, type EventDef, type GroundDef, type SiteSize } from "./data";
import { HOUR } from "./clock";
import { uniqueRotations, shapeCells, type Rotation } from "./grid-pack";
import { createRng, type Rng } from "./rng";

const PLACE_TRIES = 30;
export const BASE_GROUND = "sand";

const SHAPE_MIN_SIDE = 5;
const SHAPE_PLAIN = 0.35;
const SHAPE_CORNERS = 0.65;
const SHAPE_ISLANDS = 0.5;
const CORNER_EACH = 0.5;
const CORNER_CUT_DIV = 3.5;
const ISLAND_PER_CELLS = 50;
const ISLAND_MAX = 3;
const ISLAND_SIZE_MAX = 4;
const SHAPE_MIN_ACTIVE = 0.75;
const SHAPE_TRIES = 3;

const ORGANIC = {
  minCells: 20,
  share: 0.7,
  room: 0.35,
  scales: [0.6, 2.2, 0.04] as const,
  aspect: 1.25,
  blobs: [0.2, 0.45, 0.35] as const,
  tilt: 0.6,
  spread: [0.32, 0.48] as const,
  round: [0.7, 0.95] as const,
  ratio: [0.8, 1.8] as const,
  side: 0.3,
  wave: 0.24,
  wavePeriod: 3,
  tries: 8,
};

export interface SiteCell {
  ground: string[];
}

export interface SiteItem {
  cells: number[];
  x: number;
  y: number;
  rot: Rotation;
  layer: number;
  itemId: string;
  count: number;
}

export interface SiteLayout {
  eventId: string;
  w: number;
  h: number;
  layers: number;
  cells: SiteCell[];
  items: SiteItem[];
  itemAt: number[];
  active?: Uint8Array;
  deck?: Uint8Array;
}

export interface SiteState {
  id: string;
  eventId: string;
  zoneId: string;
  seed: string;
  createdAt: number;
  expiresAt: number;
  hits: number[];
  carried: Record<number, number>;
  shine: number[];
  clean: Record<number, number>;
  visits: number;
  gen?: number;
  difficulty?: DifficultyId;
  spot?: number;
  luck?: number;
}


export function siteSizeDef(size: SiteSize) {
  return eventsData.site_sizes[size];
}

export function siteCells(ev: EventDef, difficulty?: DifficultyId): number {
  if (ev.cells_override !== undefined) return ev.cells_override;
  const base = siteSizeDef(ev.size).cells;
  return difficulty ? Math.max(ORGANIC.minCells, Math.round(base * difficultyDef(difficulty).cells_mult)) : base;
}


export function difficultyDef(id: DifficultyId): DifficultyDef {
  const d = eventsData.difficulties[id];
  if (!d) throw new Error(`Unknown difficulty: ${id}`);
  return d;
}

export function fixedDifficulty(ev: EventDef): DifficultyId | null {
  return ev.difficulty ?? (ev.scripted ? "easy" : null);
}

export function difficultyWeights(level: number): [DifficultyId, number][] {
  const rows = eventsData.difficulty_weights.filter((r) => r.from_level <= level);
  const row = rows[rows.length - 1] ?? eventsData.difficulty_weights[0]!;
  return (Object.entries(row.weights) as [DifficultyId, number][]).filter(([, w]) => w > 0);
}

export function siteSizeWeight(size: SiteSize, level: number): number {
  const rows = (eventsData.size_weights ?? []).filter((r) => r.from_level <= level);
  return rows[rows.length - 1]?.weights[size] ?? 1;
}

export function rollDifficulty(eventId: string, level: number, rng: Rng): DifficultyId {
  return fixedDifficulty(getEvent(eventId)) ?? rng.weighted(difficultyWeights(level), ([, w]) => w)[0];
}

const LEGACY_LAYERS: Record<string, number> = {
  dev_all_grounds: 3, supermoon: 3, treasure_hunter: 3, archaeologists: 3, fishermen: 2, shipwreck_debris: 3, meteor_shower: 3,
};

export function siteLayers(site: Pick<SiteState, "eventId" | "gen" | "difficulty">): number {
  const ev = getEvent(site.eventId);
  if (ev.scripted) return tutorialData.lessons.find((l) => l.event === ev.id)?.ground.length ?? 1;
  if ((site.gen ?? 1) >= 8) return difficultyDef(site.difficulty ?? fixedDifficulty(ev) ?? "easy").layers;
  return LEGACY_LAYERS[ev.id] ?? 1;
}

type GenEvent = EventDef & { layers: number; clustersMult?: number };

const LUCKY_RARITIES: ReadonlySet<string> = new Set(["rare", "epic", "legendary"]);

const LEGACY_MINI_CELLS: Record<string, number> = { message_in_bottle: 12, cleanup_day: 16 };

function genEvent(ev: EventDef, gen: number, difficulty: DifficultyId | undefined, luck = 0): GenEvent {
  const oldCells = gen < 11 ? LEGACY_MINI_CELLS[ev.id] : undefined;
  if (oldCells !== undefined) ev = { ...ev, cells_override: oldCells };
  const frozen = gen < 10 ? eventsData.legacy_loot[ev.id] : undefined;
  if (frozen) ev = { ...ev, loot: frozen.map(([item, weight]) => ({ item, weight })) };
  if (gen < 9) ev = { ...ev, loot: ev.loot.map((l) => ({ ...l, stack: eventsData.legacy_loot_stacks[ev.id]?.[l.item] })) };
  if (gen < 8) return { ...ev, layers: LEGACY_LAYERS[ev.id] ?? 1 };
  const id = difficulty ?? fixedDifficulty(ev) ?? "easy";
  const d = difficultyDef(id);
  const scale = (n: number) => Math.max(1, Math.round(n * d.items_mult));
  return {
    ...ev,
    layers: d.layers,
    clustersMult: d.clusters_mult,
    cells_override: siteCells(ev, id),
    items_per_site: [scale(ev.items_per_site[0]), scale(ev.items_per_site[1])],
    loot: ev.loot.map((l) => {
      const rarity = getItem(l.item).rarity;
      return { ...l, weight: l.weight * (d.rarity_mult[rarity] ?? 1) * (LUCKY_RARITIES.has(rarity) ? 1 + luck : 1) };
    }),
  };
}

const LEGACY_GRID: Record<SiteSize, [number, number]> = { small: [5, 6], medium: [8, 10], large: [11, 14] };
const LEGACY_GRID_BY_EVENT: Record<string, [number, number]> = { message_in_bottle: [3, 3], cleanup_day: [4, 4] };

function legacyGrid(ev: EventDef): [number, number] {
  return LEGACY_GRID_BY_EVENT[ev.id] ?? LEGACY_GRID[ev.size];
}

export function expeditionTravelCost(): number {
  return eventsData.travel_cost;
}

export function expeditionStamina(eventId: string, baseStamina = statBase<number>("sortie_stamina"), bonus = 0): number {
  const ev = getEvent(eventId);
  if (ev.stamina !== undefined) return ev.stamina;
  return baseStamina + bonus;
}


const layoutCache = new Map<string, SiteLayout>();

export function groundDef(id: string): GroundDef {
  const g = eventsData.ground[id];
  if (!g) throw new Error(`Unknown ground: ${id}`);
  return g;
}

function neighbours(cell: number, w: number, h: number): number[] {
  const x = cell % w;
  const y = Math.floor(cell / w);
  const out: number[] = [];
  if (x > 0) out.push(cell - 1);
  if (x < w - 1) out.push(cell + 1);
  if (y > 0) out.push(cell - w);
  if (y < h - 1) out.push(cell + w);
  return out;
}

export const LAYOUT_GEN = 11;

function groundLayer(rng: Rng, ev: EventDef, w: number, h: number, layer: number): string[] {
  const out = new Array<string>(w * h).fill(BASE_GROUND);
  const rule = eventsData.ground_patches;
  const expected = ((w * h) / 100) * rule.per_100_cells * (1 + rule.extra_per_layer * (layer - 1));
  const patches = Math.floor(expected) + (rng.next() < expected % 1 ? 1 : 0);
  const kinds = Object.entries(ev.ground);
  for (let p = 0; p < patches; p++) {
    const [ground] = rng.weighted(kinds, ([, weight]) => weight);
    const size = rng.int(rule.size[0], rule.size[1]);
    const patch = [rng.int(0, w * h - 1)];
    while (patch.length < size) {
      const free = [...new Set(patch.flatMap((c) => neighbours(c, w, h)))].filter((c) => !patch.includes(c));
      if (free.length === 0) break;
      patch.push(rng.pick(free));
    }
    for (const c of patch) out[c] = ground;
  }
  return out;
}

function groundClusters(rng: Rng, ev: GenEvent, w: number, h: number, layer: number, active?: Uint8Array): string[] {
  const out = new Array<string>(w * h).fill(BASE_GROUND);
  const rule = eventsData.ground_clusters;
  const area = active ? countActive(active) : w * h;
  const expected = (area / 100) * rule.per_100_cells * (1 + rule.extra_per_layer * (layer - 1)) * (ev.clustersMult ?? 1);
  const count = Math.max(1, Math.floor(expected) + (rng.next() < expected % 1 ? 1 : 0));
  const kinds = Object.entries(ev.ground);
  if (kinds.length === 0) return out;
  const around = active ? (c: number) => neighbours(c, w, h).filter((n) => active[n] === 1) : (c: number) => neighbours(c, w, h);
  for (let p = 0; p < count; p++) {
    const [ground] = rng.weighted(kinds, ([, weight]) => weight);
    const size = rng.int(rule.size[0], rule.size[1]);
    const sand = out.flatMap((g, c) => (g === BASE_GROUND && (!active || active[c] === 1) ? [c] : []));
    if (sand.length === 0) break;
    const patch = new Set([rng.pick(sand)]);
    while (patch.size < size) {
      const free = [...new Set([...patch].flatMap((c) => around(c)))].filter((c) => !patch.has(c) && out[c] === BASE_GROUND);
      if (free.length === 0) break;
      const next = rng.weighted(free, (c) => around(c).filter((n) => patch.has(n)).length ** 2);
      patch.add(next);
    }
    for (const c of patch) out[c] = ground;
  }
  const smooth = out.slice();
  for (let c = 0; c < w * h; c++) {
    if (active && active[c] !== 1) continue;
    const near = around(c).map((n) => out[n]!);
    if (out[c] === BASE_GROUND) {
      for (const g of new Set(near)) if (g !== BASE_GROUND && near.filter((n) => n === g).length >= 3) smooth[c] = g;
    } else if (!near.includes(out[c]!)) smooth[c] = BASE_GROUND;
  }
  return smooth;
}

function countActive(active: Uint8Array): number {
  let n = 0;
  for (const v of active) n += v;
  return n;
}

function isConnected(active: Uint8Array, w: number, h: number): boolean {
  const start = active.indexOf(1);
  if (start < 0) return false;
  const seen = new Uint8Array(w * h);
  const stack = [start];
  seen[start] = 1;
  let reached = 0;
  while (stack.length) {
    const c = stack.pop()!;
    reached++;
    for (const n of neighbours(c, w, h)) {
      if (active[n] === 1 && !seen[n]) {
        seen[n] = 1;
        stack.push(n);
      }
    }
  }
  return reached === countActive(active);
}

function fieldShape(rng: Rng, w: number, h: number, withIslands = true): Uint8Array {
  const active = new Uint8Array(w * h).fill(1);
  const side = Math.min(w, h);
  if (side < SHAPE_MIN_SIDE || rng.next() < SHAPE_PLAIN) return active;
  let corners = rng.next() < SHAPE_CORNERS;
  let islands = rng.next() < SHAPE_ISLANDS && withIslands;
  if (!corners && !islands) {
    if (rng.next() < 0.5 || !withIslands) corners = true;
    else islands = true;
  }
  const minActive = Math.ceil(w * h * SHAPE_MIN_ACTIVE);
  const cut = (cells: number[]) => {
    for (const c of cells) active[c] = 0;
    if (countActive(active) >= minActive && isConnected(active, w, h)) return;
    for (const c of cells) active[c] = 1;
  };

  if (corners) {
    const maxCut = Math.max(1, Math.floor(side / CORNER_CUT_DIV));
    const first = rng.int(0, 3);
    for (let q = 0; q < 4; q++) {
      if (q !== first && rng.next() >= CORNER_EACH) continue;
      const kx = rng.int(1, maxCut);
      const ky = rng.int(Math.max(1, kx - 1), Math.min(maxCut, kx + 1));
      const cells: number[] = [];
      for (let dy = 0; dy < ky; dy++) {
        for (let dx = 0; dx < kx; dx++) {
          if (dx * ky + dy * kx >= kx * ky) continue;
          const x = q & 1 ? w - 1 - dx : dx;
          const y = q & 2 ? h - 1 - dy : dy;
          cells.push(y * w + x);
        }
      }
      cut(cells);
    }
  }

  if (islands) {
    const count = rng.int(1, Math.min(ISLAND_MAX, Math.max(1, Math.floor((w * h) / ISLAND_PER_CELLS))));
    const maxSize = Math.max(1, Math.min(ISLAND_SIZE_MAX, Math.floor(side / 2)));
    const clear = (c: number) => {
      const x = c % w;
      const y = Math.floor(c / w);
      if (x < 1 || y < 1 || x > w - 2 || y > h - 2) return false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (active[(y + dy) * w + x + dx] !== 1) return false;
      return true;
    };
    for (let i = 0; i < count; i++) {
      const starts: number[] = [];
      for (let c = 0; c < w * h; c++) if (clear(c)) starts.push(c);
      if (starts.length === 0) break;
      const size = rng.int(1, maxSize);
      const island = new Set([rng.pick(starts)]);
      while (island.size < size) {
        const free = [...new Set([...island].flatMap((c) => neighbours(c, w, h)))].filter((c) => !island.has(c) && clear(c));
        if (free.length === 0) break;
        island.add(rng.pick(free));
      }
      cut([...island]);
    }
  }
  return active;
}

const DECK_W: [number, number] = [2, 3];
const DECK_H: [number, number] = [1, 2];

function deckBlocks(rng: Rng, active: Uint8Array, w: number, h: number, count: number, minActive = Math.ceil(w * h * SHAPE_MIN_ACTIVE)): Uint8Array {
  const deck = new Uint8Array(w * h);
  for (let i = 0; i < count; i++) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const bw = rng.int(DECK_W[0], DECK_W[1]);
      const bh = rng.int(DECK_H[0], DECK_H[1]);
      if (bw + 2 > w || bh + 2 > h) continue;
      const x0 = rng.int(1, w - 1 - bw);
      const y0 = rng.int(1, h - 1 - bh);
      let ok = true;
      for (let y = y0 - 1; y <= y0 + bh && ok; y++) for (let x = x0 - 1; x <= x0 + bw; x++) if (active[y * w + x] !== 1) ok = false;
      if (!ok) continue;
      const cells: number[] = [];
      for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) cells.push(y * w + x);
      for (const c of cells) active[c] = 0;
      if (countActive(active) >= minActive && isConnected(active, w, h)) {
        for (const c of cells) deck[c] = 1;
        break;
      }
      for (const c of cells) active[c] = 1;
    }
  }
  return deck;
}


export interface FieldShape {
  w: number;
  h: number;
  active: Uint8Array;
}

export function compactShape(n: number): FieldShape {
  const w = Math.max(1, Math.round(Math.sqrt(n / ORGANIC.aspect)));
  const h = Math.ceil(n / w);
  const active = new Uint8Array(w * h);
  for (let c = 0; c < n; c++) active[c] = 1;
  return { w, h, active };
}

function latticeNoise(rng: Rng, w: number, h: number, period: number): (x: number, y: number) => number {
  const gw = Math.ceil(w / period) + 2;
  const gh = Math.ceil(h / period) + 2;
  const knots = Array.from({ length: gw * gh }, () => rng.next() * 2 - 1);
  const s = (t: number) => t * t * (3 - 2 * t);
  const k = (i: number, j: number) => knots[(j + 1) * gw + i + 1]!;
  return (x, y) => {
    const fx = x / period;
    const fy = y / period;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = s(fx - x0);
    const ty = s(fy - y0);
    const a = k(x0, y0) + (k(x0 + 1, y0) - k(x0, y0)) * tx;
    const b = k(x0, y0 + 1) + (k(x0 + 1, y0 + 1) - k(x0, y0 + 1)) * tx;
    return a + (b - a) * ty;
  };
}

function inBlock(active: Uint8Array, w: number, h: number, x: number, y: number): boolean {
  const on = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < w && yy < h && active[yy * w + xx] === 1;
  for (const [dx, dy] of [[0, 0], [-1, 0], [0, -1], [-1, -1]] as const) {
    if (on(x + dx, y + dy) && on(x + dx + 1, y + dy) && on(x + dx, y + dy + 1) && on(x + dx + 1, y + dy + 1)) return true;
  }
  return false;
}

function outside(active: Uint8Array, w: number, h: number): Uint8Array {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const c = stack.pop()!;
    if (seen[c] || active[c] === 1) continue;
    seen[c] = 1;
    for (const n of neighbours(c, w, h)) if (!seen[n] && active[n] !== 1) stack.push(n);
  }
  return seen;
}

export function shapeOk(active: Uint8Array, w: number, h: number): boolean {
  for (let c = 0; c < w * h; c++) if (active[c] === 1 && !inBlock(active, w, h, c % w, Math.floor(c / w))) return false;
  if (!isConnected(active, w, h)) return false;
  const out = outside(active, w, h);
  for (let c = 0; c < w * h; c++) if (active[c] !== 1 && !out[c]) return false;
  return true;
}

function largestPiece(active: Uint8Array, w: number, h: number): Uint8Array {
  const seen = new Uint8Array(w * h);
  let best: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (active[s] !== 1 || seen[s]) continue;
    const piece: number[] = [];
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      piece.push(c);
      for (const n of neighbours(c, w, h)) {
        if (active[n] === 1 && !seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (piece.length > best.length) best = piece;
  }
  const out = new Uint8Array(w * h);
  for (const c of best) out[c] = 1;
  return out;
}

function fitCount(rng: Rng, active: Uint8Array, w: number, h: number, n: number): boolean {
  const near = (c: number) => neighbours(c, w, h).filter((m) => active[m] === 1).length;
  let have = countActive(active);
  while (have !== n) {
    const grow = have < n;
    const cand: number[] = [];
    for (let c = 0; c < w * h; c++) {
      if (grow ? active[c] === 1 : active[c] !== 1) continue;
      const k = near(c);
      if (grow ? k >= 2 : k <= 3) cand.push(c);
    }
    const order = rng.shuffle(cand).sort((a, b) => (grow ? near(b) - near(a) : near(a) - near(b)));
    let done = false;
    for (const c of order) {
      active[c] = grow ? 1 : 0;
      if (shapeOk(active, w, h)) {
        done = true;
        break;
      }
      active[c] = grow ? 0 : 1;
    }
    if (!done) return false;
    have += grow ? 1 : -1;
  }
  return true;
}

function cropShape(active: Uint8Array, w: number, h: number): FieldShape {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let c = 0; c < w * h; c++) {
    if (active[c] !== 1) continue;
    const x = c % w;
    const y = Math.floor(c / w);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const out = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) out[y * cw + x] = active[(y0 + y) * w + x0 + x]!;
  return { w: cw, h: ch, active: out };
}

function organicShape(rng: Rng, n: number): FieldShape | null {
  const o = ORGANIC;
  const iw = Math.max(4, Math.round(Math.sqrt(n / o.share / o.aspect)));
  const ih = Math.max(4, Math.round(iw * o.aspect));
  const m = Math.ceil(Math.max(iw, ih) * o.room) + 1;
  const fw = iw + 2 * m;
  const fh = ih + 2 * m;
  const tilt = (rng.next() * 2 - 1) * o.tilt;
  const len = Math.sqrt(tilt * tilt + 1);
  const ax = tilt / len;
  const ay = 1 / len;
  const r = rng.next();
  const count = r < o.blobs[0] ? 1 : r < o.blobs[0] + o.blobs[1] ? 2 : 3;
  const span = count === 1 ? 0 : o.spread[count - 2]!;
  const blobs = Array.from({ length: count }, (_, i) => {
    const t = (count === 1 ? 0 : -span + (2 * span * i) / (count - 1)) + (rng.next() * 2 - 1) * 0.08;
    const side = (rng.next() * 2 - 1) * o.side;
    const big = count === 1 ? 1 : 0.55 + rng.next() * 0.3;
    return {
      cx: t * ax - side * ay,
      cy: t * ay + side * ax,
      ra: big * (0.75 + rng.next() * 0.25),
      rb: big * (o.round[0] + rng.next() * (o.round[1] - o.round[0])),
      wave: latticeNoise(rng, fw, fh, o.wavePeriod),
    };
  });
  const paint = (scale: number): Uint8Array => {
    const raw = new Uint8Array(fw * fh);
    for (let y = 1; y < fh - 1; y++) {
      for (let x = 1; x < fw - 1; x++) {
        const u = ((x - m + 0.5) / iw) * 2 - 1;
        const v = ((y - m + 0.5) / ih) * 2 - 1;
        for (const b of blobs) {
          const ou = u - b.cx;
          const ov = v - b.cy;
          const across = (ou * ay - ov * ax) / (b.rb * scale);
          const along = (ou * ax + ov * ay) / (b.ra * scale);
          const lim = 1 + o.wave * b.wave(x, y);
          if (across * across + along * along < lim * lim) {
            raw[y * fw + x] = 1;
            break;
          }
        }
      }
    }
    const opened = new Uint8Array(fw * fh);
    for (let y = 0; y < fh - 1; y++) {
      for (let x = 0; x < fw - 1; x++) {
        const c = y * fw + x;
        if (raw[c] && raw[c + 1] && raw[c + fw] && raw[c + fw + 1]) opened[c] = opened[c + 1] = opened[c + fw] = opened[c + fw + 1] = 1;
      }
    }
    const active = largestPiece(opened, fw, fh);
    const out = outside(active, fw, fh);
    for (let c = 0; c < fw * fh; c++) if (active[c] !== 1 && !out[c]) active[c] = 1;
    return active;
  };
  for (let scale = o.scales[0]; scale <= o.scales[1] + 1e-9; scale += o.scales[2]) {
    const active = paint(scale);
    if (countActive(active) < n) continue;
    if (!shapeOk(active, fw, fh) || !fitCount(rng, active, fw, fh, n)) return null;
    const shape = cropShape(active, fw, fh);
    const ratio = shape.h / shape.w;
    return ratio >= o.ratio[0] && ratio <= o.ratio[1] ? shape : null;
  }
  return null;
}

export function siteShape(eventId: string, seed: string, attempt = 0, n = siteCells(getEvent(eventId))): FieldShape {
  if (n < ORGANIC.minCells) return compactShape(n);
  for (let t = 0; t < ORGANIC.tries; t++) {
    const shape = organicShape(createRng(`${eventId}|${seed}|shape7|${attempt}|${t}`), n);
    if (shape) return shape;
  }
  return compactShape(n);
}

function findSpot(rng: Rng, itemId: string, w: number, h: number, itemAt: number[], active?: Uint8Array, gen = 1) {
  const shape = gen < 4 && itemId === "conch_shell" ? ["##", "#."]
    : gen < 4 && itemId === "fallen_star" ? [".#.", "###"] : getItem(itemId).shape;
  const options = uniqueRotations(shape).map((rot) => ({ rot, cells: shapeCells(shape, rot) }));
  const fits = (x: number, y: number, cells: { x: number; y: number }[]) =>
    cells.every((c) => x + c.x < w && y + c.y < h && itemAt[(y + c.y) * w + x + c.x] === -1 && (!active || active[(y + c.y) * w + x + c.x] === 1));

  for (let t = 0; t < PLACE_TRIES; t++) {
    const o = rng.pick(options);
    const x = rng.int(0, w - 1);
    const y = rng.int(0, h - 1);
    if (fits(x, y, o.cells)) return { x, y, ...o };
  }
  const all = options.flatMap((o) => Array.from({ length: w * h }, (_, i) => ({ x: i % w, y: Math.floor(i / w), ...o })));
  return rng.shuffle(all).find((s) => fits(s.x, s.y, s.cells)) ?? null;
}

function placeItems(rng: Rng, ev: GenEvent, w: number, h: number, active?: Uint8Array, gen = 1) {
  const count = rng.int(ev.items_per_site[0], ev.items_per_site[1]);
  const picks: { itemId: string; count: number }[] = (ev.guaranteed ?? []).map((itemId) => ({ itemId, count: 1 }));
  while (picks.length < count) {
    const entry = rng.weighted(ev.loot, (l) => l.weight);
    const [smin, smax] = gen >= 9 ? [1, 1] : entry.stack ?? [1, 1];
    picks.push({ itemId: entry.item, count: rng.int(smin, smax) });
  }

  const itemAt = new Array<number>(w * h).fill(-1);
  const items: SiteItem[] = [];
  for (const pick of picks) {
    const spot = findSpot(rng, pick.itemId, w, h, itemAt, active, gen);
    if (!spot) continue;
    const layer = rng.int(1, ev.layers);
    const idx = items.length;
    const occupied = spot.cells.map((c) => (spot.y + c.y) * w + spot.x + c.x);
    for (const c of occupied) itemAt[c] = idx;
    items.push({ cells: occupied, x: spot.x, y: spot.y, rot: spot.rot, layer, itemId: pick.itemId, count: pick.count });
  }
  return { items, itemAt, complete: items.length === picks.length };
}

export function generateLayout(eventId: string, seed: string, gen = 1, difficulty?: DifficultyId, luck = 0): SiteLayout {
  const key = `${eventId}|${seed}`;
  const lucky = gen >= 8 && luck > 0 ? luck : 0;
  const cacheKey = gen >= 8 ? `${key}|${gen}|${difficulty ?? ""}${lucky ? `|${lucky}` : ""}` : `${key}|${gen}`;
  const cached = layoutCache.get(cacheKey);
  if (cached) return cached;

  const base = getEvent(eventId);
  if (base.scripted) {
    const scripted = scriptedLayout(base);
    layoutCache.set(cacheKey, scripted);
    return scripted;
  }
  const ev = genEvent(base, gen, difficulty, lucky);
  const layers = ev.layers;
  if (gen >= 7) {
    const fresh = organicLayout(ev, key, seed, gen);
    layoutCache.set(cacheKey, fresh);
    return fresh;
  }
  const [w, h] = legacyGrid(ev);
  const cellsOf = (byLayer: string[][]): SiteCell[] => Array.from({ length: w * h }, (_, c) => ({ ground: byLayer.map((g) => g[c]!) }));

  let layout: SiteLayout;
  if (gen >= 3) {
    const plankWeight = gen >= 5 ? (ev.ground.planks ?? 0) : 0;
    const groundEv = gen >= 5 ? { ...ev, ground: Object.fromEntries(Object.entries(ev.ground).filter(([g]) => g !== "planks")) } : ev;
    let shaped: { active: Uint8Array; deck: Uint8Array | undefined; placed: ReturnType<typeof placeItems> } | null = null;
    for (let t = 0; t < SHAPE_TRIES && !shaped; t++) {
      const active = fieldShape(createRng(`${key}|shape|${t}`), w, h, gen < 6);
      const decked = plankWeight > 0 && Math.min(w, h) >= SHAPE_MIN_SIDE;
      const deck = decked ? deckBlocks(createRng(`${key}|deck|${t}`), active, w, h, plankWeight >= 3 ? 2 : 1) : undefined;
      const placed = placeItems(createRng(key), ev, w, h, active, gen);
      if (placed.complete || (countActive(active) === w * h)) shaped = { active, deck, placed };
    }
    if (!shaped) {
      const active = new Uint8Array(w * h).fill(1);
      shaped = { active, deck: undefined, placed: placeItems(createRng(key), ev, w, h, active, gen) };
    }
    const { active, deck, placed } = shaped;
    const groundRng = createRng(`${key}|ground`);
    const byLayer = Array.from({ length: layers }, (_, l) => groundClusters(groundRng, groundEv, w, h, l + 1, active));
    layout = { eventId, w, h, layers, cells: cellsOf(byLayer), items: placed.items, itemAt: placed.itemAt, active, ...(deck && deck.some((v) => v === 1) ? { deck } : {}) };
  } else {
    const rng = createRng(key);
    const groundRng = gen >= 2 ? createRng(`${key}|ground`) : rng;
    const byLayer = Array.from({ length: layers }, (_, l) => (gen >= 2 ? groundClusters : groundLayer)(groundRng, ev, w, h, l + 1));
    const cells = cellsOf(byLayer);
    const { items, itemAt } = placeItems(rng, ev, w, h);
    layout = { eventId, w, h, layers, cells, items, itemAt };
  }
  layoutCache.set(cacheKey, layout);
  return layout;
}

const SCRIPT_GROUND: Record<string, string> = { s: "sand", g: "shell_grit", c: "clay", l: "limestone" };

function scriptedLayout(ev: EventDef): SiteLayout {
  const lesson = tutorialData.lessons.find((l) => l.event === ev.id);
  if (!lesson) throw new Error(`Нет урока для обучающего события ${ev.id}`);
  const h = lesson.grid.length;
  const w = lesson.grid[0]!.length;
  const active = new Uint8Array(w * h);
  lesson.grid.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === "#") active[y * w + x] = 1; }));
  const cells = Array.from({ length: w * h }, (_, c) => ({
    ground: lesson.ground.map((rows) => SCRIPT_GROUND[rows[Math.floor(c / w)]![c % w]!] ?? BASE_GROUND),
  }));
  const itemAt = new Array<number>(w * h).fill(-1);
  const items: SiteItem[] = lesson.items.map((it, idx) => {
    const occupied = shapeCells(getItem(it.item).shape, it.rot).map((c) => (it.y + c.y) * w + it.x + c.x);
    for (const c of occupied) itemAt[c] = idx;
    return { cells: occupied, x: it.x, y: it.y, rot: it.rot, layer: it.layer, itemId: it.item, count: it.count };
  });
  return { eventId: ev.id, w, h, layers: lesson.ground.length, cells, items, itemAt, active };
}

function organicLayout(ev: GenEvent, key: string, seed: string, gen: number): SiteLayout {
  const plankWeight = ev.ground.planks ?? 0;
  const groundEv = { ...ev, ground: Object.fromEntries(Object.entries(ev.ground).filter(([g]) => g !== "planks")) };
  const n = siteCells(ev);
  let picked: { shape: FieldShape; deck: Uint8Array | undefined; placed: ReturnType<typeof placeItems> } | null = null;
  for (let t = 0; t <= SHAPE_TRIES && !picked; t++) {
    const shape = t < SHAPE_TRIES ? siteShape(ev.id, seed, t, n) : compactShape(n);
    const { w, h } = shape;
    const active = shape.active.slice();
    const deck = plankWeight > 0 && n >= ORGANIC.minCells ? deckBlocks(createRng(`${key}|deck|${t}`), active, w, h, plankWeight >= 3 ? 2 : 1, 0) : undefined;
    const placed = placeItems(createRng(key), ev, w, h, active, gen);
    if (placed.complete || t === SHAPE_TRIES) picked = { shape: { w, h, active }, deck, placed };
  }
  const { shape, deck, placed } = picked!;
  const { w, h, active } = shape;
  const groundRng = createRng(`${key}|ground`);
  const byLayer = Array.from({ length: ev.layers }, (_, l) => groundClusters(groundRng, groundEv, w, h, l + 1, active));
  const cells = Array.from({ length: w * h }, (_, c) => ({ ground: byLayer.map((g) => g[c]!) }));
  return { eventId: ev.id, w, h, layers: ev.layers, cells, items: placed.items, itemAt: placed.itemAt, active, ...(deck && deck.some((v) => v === 1) ? { deck } : {}) };
}

export interface NewSiteOptions {
  difficulty?: DifficultyId;
  spot?: number;
  lifetime?: number;
  luck?: number;
}

export function createSiteState(eventId: string, zoneId: string, seed: string, now: number, opts: NewSiteOptions = {}): SiteState {
  const ev = getEvent(eventId);
  const difficulty = opts.difficulty ?? fixedDifficulty(ev) ?? "easy";
  const luck = opts.luck !== undefined && opts.luck > 0 ? Math.round(opts.luck * 1e6) / 1e6 : 0;
  const { w, h } = generateLayout(eventId, seed, LAYOUT_GEN, difficulty, luck);
  return {
    id: `${zoneId}:${eventId}:${now}${opts.spot !== undefined ? `:${opts.spot}` : ""}`,
    eventId,
    zoneId,
    seed,
    createdAt: now,
    expiresAt: now + Math.round(ev.duration_hours * HOUR * (opts.lifetime ?? 1)),
    difficulty,
    ...(opts.spot !== undefined ? { spot: opts.spot } : {}),
    ...(luck > 0 ? { luck } : {}),
    hits: new Array<number>(w * h).fill(0),
    carried: {},
    shine: [],
    clean: {},
    visits: 0,
    gen: LAYOUT_GEN,
  };
}

export function isSiteActive(site: SiteState, now: number): boolean {
  return now < site.expiresAt;
}


export function isCellActive(layout: SiteLayout, cell: number): boolean {
  return Number.isInteger(cell) && cell >= 0 && cell < layout.w * layout.h && (layout.active === undefined || layout.active[cell] === 1);
}

export function hitsToLayer(layout: SiteLayout, cell: number, layer: number): number {
  return layout.cells[cell]!.ground.slice(0, layer).reduce((s, g) => s + groundDef(g).hardness, 0);
}

export interface TileState {
  cleared: number;
  ground: string | null;
  hardness: number;
  hitsInLayer: number;
  inactive?: true;
}

export function tileState(layout: SiteLayout, site: SiteState, cell: number): TileState {
  if (!isCellActive(layout, cell)) return { cleared: 0, ground: null, hardness: 0, hitsInLayer: 0, inactive: true };
  let rest = site.hits[cell] ?? 0;
  const ground = layout.cells[cell]!.ground;
  for (let l = 0; l < ground.length; l++) {
    const hardness = groundDef(ground[l]!).hardness;
    if (rest < hardness) return { cleared: l, ground: ground[l]!, hardness, hitsInLayer: rest };
    rest -= hardness;
  }
  return { cleared: ground.length, ground: null, hardness: 0, hitsInLayer: 0 };
}

export function layersCleared(layout: SiteLayout, site: SiteState, cell: number): number {
  return tileState(layout, site, cell).cleared;
}

export function layersLeft(layout: SiteLayout, site: SiteState, cell: number): number {
  return layout.layers - layersCleared(layout, site, cell);
}

export function remainingCount(site: SiteState, layout: SiteLayout, itemIndex: number): number {
  return layout.items[itemIndex]!.count - (site.carried[itemIndex] ?? 0);
}

export function uncoveredCells(layout: SiteLayout, site: SiteState, itemIndex: number): number[] {
  const it = layout.items[itemIndex]!;
  return it.cells.filter((c) => layersCleared(layout, site, c) >= it.layer);
}

export function isFullyUncovered(layout: SiteLayout, site: SiteState, itemIndex: number): boolean {
  const it = layout.items[itemIndex]!;
  return uncoveredCells(layout, site, itemIndex).length === it.cells.length && remainingCount(site, layout, itemIndex) > 0;
}

export const CLEAN_DONE = 100;

export function cleanThreshold(): number {
  return eventsData.clean.loose_threshold;
}

export function cleanProgress(site: SiteState, itemIndex: number): number {
  return Math.min(CLEAN_DONE, site.clean?.[itemIndex] ?? 0);
}

export function isClean(_layout: SiteLayout, site: SiteState, itemIndex: number): boolean {
  return cleanProgress(site, itemIndex) >= CLEAN_DONE;
}

export function dustGround(layout: SiteLayout, itemIndex: number, cell: number): string {
  const it = layout.items[itemIndex]!;
  return layout.cells[cell]!.ground[it.layer - 1]!;
}

export function dustGrounds(layout: SiteLayout, itemIndex: number): string[] {
  return [...new Set(layout.items[itemIndex]!.cells.map((c) => dustGround(layout, itemIndex, c)))];
}

export function isSiteExhausted(layout: SiteLayout, site: SiteState): boolean {
  for (let c = 0; c < layout.w * layout.h; c++) if (tileState(layout, site, c).ground !== null) return false;
  return true;
}

export function isDusty(layout: SiteLayout, site: SiteState, itemIndex: number): boolean {
  return isFullyUncovered(layout, site, itemIndex) && !isClean(layout, site, itemIndex);
}

export function isRevealed(layout: SiteLayout, site: SiteState, itemIndex: number): boolean {
  return isFullyUncovered(layout, site, itemIndex) && isClean(layout, site, itemIndex);
}

export function isPartlyDug(layout: SiteLayout, site: SiteState, itemIndex: number): boolean {
  const n = uncoveredCells(layout, site, itemIndex).length;
  return n > 0 && n < layout.items[itemIndex]!.cells.length;
}

export function itemInCell(layout: SiteLayout, cell: number): number | null {
  const idx = layout.itemAt[cell] ?? -1;
  return idx >= 0 ? idx : null;
}

export const HIT_COST = 1;

export type DigResult =
  | {
      ok: true;
      site: SiteState;
      cost: number;
      uncovered: number[];
      brokeLayer: boolean;
      strong?: true;
      free?: true;
    }
  | { ok: false; reason: "no_stamina" | "empty" | "item" | "inactive" };

export function digCell(
  layout: SiteLayout,
  site: SiteState,
  cell: number,
  stamina: number,
  lifted: readonly number[] = [],
  taps?: (ground: string) => number | undefined,
  roll: { strong?: boolean; free?: boolean } = {},
): DigResult {
  if (!isCellActive(layout, cell)) return { ok: false, reason: "inactive" };
  const before = tileState(layout, site, cell);
  if (before.ground === null) return { ok: false, reason: "empty" };
  const here = itemInCell(layout, cell);
  if (here !== null && !lifted.includes(here) && remainingCount(site, layout, here) > 0 && before.cleared >= layout.items[here]!.layer) {
    return { ok: false, reason: "item" };
  }
  if (stamina < HIT_COST) return { ok: false, reason: "no_stamina" };

  const need = taps?.(before.ground);
  const left = before.hardness - before.hitsInLayer;
  const base = need ? Math.min(left, Math.ceil(before.hardness / need)) : 1;
  const gain = roll.strong ? Math.min(left, base * 2) : base;
  const hits = site.hits.slice();
  hits[cell] = (hits[cell] ?? 0) + gain;
  const next = { ...site, hits };
  const cleared = layersCleared(layout, next, cell);
  const brokeLayer = cleared > before.cleared;
  const uncovered = here !== null && brokeLayer && cleared === layout.items[here]!.layer && isFullyUncovered(layout, next, here) ? [here] : [];
  return {
    ok: true,
    site: next,
    cost: roll.free ? 0 : HIT_COST,
    uncovered,
    brokeLayer,
    ...(gain > base ? { strong: true as const } : {}),
    ...(roll.free ? { free: true as const } : {}),
  };
}


export type CleanResult =
  | { ok: true; site: SiteState; progress: number; done: boolean }
  | { ok: false; reason: "not_dusty" | "no_progress" };

export function cleanItem(layout: SiteLayout, site: SiteState, item: number, progress: number, lifted: readonly number[] = []): CleanResult {
  if (!Number.isInteger(item) || item < 0 || item >= layout.items.length) return { ok: false, reason: "not_dusty" };
  if (lifted.includes(item) || !isDusty(layout, site, item)) return { ok: false, reason: "not_dusty" };
  if (!Number.isInteger(progress) || progress <= cleanProgress(site, item) || progress > CLEAN_DONE) return { ok: false, reason: "no_progress" };
  return { ok: true, site: { ...site, clean: { ...site.clean, [item]: progress } }, progress, done: progress >= CLEAN_DONE };
}


export function findsLeft(layout: SiteLayout, site: SiteState, found: readonly number[] = []): number {
  return layout.items.reduce((n, _, idx) => n + (remainingCount(site, layout, idx) > 0 && !found.includes(idx) ? 1 : 0), 0);
}

export function findsProgressPercent(layout: SiteLayout, site: SiteState, found: readonly number[] = []): number {
  const total = layout.items.length;
  if (total === 0) return isSiteExhausted(layout, site) ? 100 : 0;
  return Math.floor(((total - findsLeft(layout, site, found)) / total) * 100);
}

export function isSiteDepleted(layout: SiteLayout, site: SiteState): boolean {
  return layout.items.length > 0 ? findsLeft(layout, site) === 0 : isSiteExhausted(layout, site);
}

export function markCarried(site: SiteState, carried: Record<number, number>): SiteState {
  const next = { ...site.carried };
  for (const [idx, n] of Object.entries(carried)) next[Number(idx)] = (next[Number(idx)] ?? 0) + n;
  return { ...site, carried: next };
}


export function shineOf(layout: SiteLayout, site: SiteState, itemIndex: number): number | null {
  return (site.shine ?? []).find((c) => itemInCell(layout, c) === itemIndex) ?? null;
}

export function hintCandidates(layout: SiteLayout, site: SiteState): number[] {
  const out: number[] = [];
  layout.items.forEach((it, idx) => {
    if (remainingCount(site, layout, idx) <= 0) return;
    if (uncoveredCells(layout, site, idx).length > 0) return;
    if (shineOf(layout, site, idx) !== null) return;
    out.push(...it.cells.filter((c) => isCellActive(layout, c)));
  });
  return out;
}

export type HintResult = { ok: true; site: SiteState; cell: number } | { ok: false; reason: "no_hints" | "nothing" };

export function applyHint(layout: SiteLayout, site: SiteState, hints: number): HintResult {
  if (hints <= 0) return { ok: false, reason: "no_hints" };
  const candidates = hintCandidates(layout, site);
  if (candidates.length === 0) return { ok: false, reason: "nothing" };
  const shine = site.shine ?? [];
  const cell = createRng(`${site.seed}|hint|${shine.length}`).pick(candidates);
  return { ok: true, site: { ...site, shine: [...shine, cell] }, cell };
}

export function isShining(layout: SiteLayout, site: SiteState, cell: number): boolean {
  if (!(site.shine ?? []).includes(cell)) return false;
  const idx = itemInCell(layout, cell);
  return idx !== null && remainingCount(site, layout, idx) > 0 && uncoveredCells(layout, site, idx).length === 0;
}
