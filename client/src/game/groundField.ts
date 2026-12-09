import { createRng, type Rng } from "@scrab/shared/rng";

export const CELL_PX = 20;
type RGB = readonly [number, number, number];

const rgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

export function mix32(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function vnoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const sx = (1 - Math.cos((x - x0) * Math.PI)) / 2;
  const sy = (1 - Math.cos((y - y0) * Math.PI)) / 2;
  const node = (ix: number, iy: number) => mix32(Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ seed) / 4294967296;
  const top = node(x0, y0) * (1 - sx) + node(x0 + 1, y0) * sx;
  const bottom = node(x0, y0 + 1) * (1 - sx) + node(x0 + 1, y0 + 1) * sx;
  return top * (1 - sy) + bottom * sy;
}

class Layer {
  readonly data: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
    base: RGB,
  ) {
    this.data = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) this.data.set(base, i * 3);
  }

  put(x: number, y: number, c: RGB) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.data.set(c, (y * this.w + x) * 3);
  }

  hline(x: number, y: number, n: number, c: RGB) {
    for (let i = 0; i < n; i++) this.put(x + i, y, c);
  }
}

const spot = (rng: Rng, L: Layer): [number, number] => [rng.int(0, L.w - 1), rng.int(0, L.h - 1)];

function scatter(L: Layer, rng: Rng, n: number, c: RGB) {
  for (let k = 0; k < n; k++) L.put(...spot(rng, L), c);
}

function blobs(L: Layer, seed: number, period: number, hiAbove: number, loBelow: number, hi: RGB, lo: RGB) {
  for (let y = 0; y < L.h; y++) {
    for (let x = 0; x < L.w; x++) {
      const n = vnoise(x / period, y / period, seed);
      if (n > hiAbove) L.put(x, y, hi);
      else if (n < loBelow) L.put(x, y, lo);
    }
  }
}

export const SAND = {
  base: rgb("#fcdd9e"), hi: rgb("#fde6b0"), hi2: rgb("#fce2a7"), lo: rgb("#f7d08c"), lo2: rgb("#fad795"), speck: rgb("#ebb978"),
};

function dithered(L: Layer, seed: number, period: number, solidAt: number, edgeAt: number, above: boolean, c: RGB) {
  for (let y = 0; y < L.h; y++) {
    for (let x = 0; x < L.w; x++) {
      const n = vnoise(x / period, y / period, seed);
      const v = above ? n : 1 - n;
      if (v > solidAt) L.put(x, y, c);
      else if (v > edgeAt && (x + y) % 2 === 0) L.put(x, y, c);
    }
  }
}

export const DUNE_PERIOD = 30;
export const SAND_ANGLE = 0.45;

function sandLayer(w: number, h: number, rng: Rng, seed: number): Layer {
  const L = new Layer(w, h, SAND.base);
  const ca = Math.cos(SAND_ANGLE);
  const sa = Math.sin(SAND_ANGLE);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x * ca - y * sa + (vnoise(x / 14, y / 14, seed ^ 0x1111) - 0.5) * 10;
      const v = x * sa + y * ca + (vnoise(x / 14 + 31, y / 14, seed ^ 0x2222) - 0.5) * 10;
      if (vnoise(x / 40, y / 40, seed ^ 0x9999) > 0.55) {
        const phase = (v + (vnoise(u / 24, v / 24, seed ^ 0x7777) - 0.5) * 14) / DUNE_PERIOD;
        const f = phase - Math.floor(phase);
        const tone = f < 0.05 ? SAND.hi : f < 0.1 ? SAND.hi2 : f < 0.2 ? SAND.lo2 : null;
        if (tone) {
          L.put(x, y, tone);
          continue;
        }
      }
      const spot = 0.82 * vnoise(u / 24, v / 16, seed) + 0.18 * vnoise(u / 8, v / 7, seed ^ 0x5a5a);
      if (spot < 0.25) L.put(x, y, SAND.lo);
      else if (spot < 0.29) L.put(x, y, SAND.lo2);
      else if (spot > 0.75) L.put(x, y, SAND.hi);
      else if (spot > 0.71) L.put(x, y, SAND.hi2);
    }
  }
  scatter(L, rng, (w * h) / 420, SAND.speck);
  return L;
}

export const DUG = {
  base: rgb("#d6a66b"), hi: rgb("#e6bf88"), lo: rgb("#c28f57"), wet: rgb("#a97b47"),
  clod: rgb("#b0804c"), clodLo: rgb("#8e6336"), crumb: rgb("#ecca96"),
};

function dugLayer(w: number, h: number, rng: Rng, seed: number): Layer {
  const L = new Layer(w, h, DUG.base);
  dithered(L, seed, 5, 0.7, 0.58, false, DUG.lo);
  dithered(L, seed ^ 0x2b77, 7, 0.82, 0.72, false, DUG.wet);
  dithered(L, seed ^ 0x9d1f, 6, 0.78, 0.66, true, DUG.hi);
  const area = w * h;
  scatter(L, rng, area / 28, DUG.crumb);
  scatter(L, rng, area / 60, DUG.clodLo);
  for (let k = 0; k < area / 110; k++) {
    const [x, y] = spot(rng, L);
    L.put(x, y, DUG.crumb);
    L.put(x + 1, y, DUG.clod);
    L.put(x, y + 1, DUG.clod);
    L.put(x + 1, y + 1, DUG.clodLo);
  }
  return L;
}

export const GRIT = {
  base: rgb("#f1c4a0"), hi: rgb("#f8d9bc"), lo: rgb("#e2a384"), grain: rgb("#c4806a"),
  white: rgb("#fff6ea"), pink: rgb("#f08a98"), pinkLo: rgb("#c4566a"), sea: rgb("#bfe9e4"), seaLo: rgb("#7fbfc0"),
};

function gritLayer(w: number, h: number, rng: Rng, seed: number): Layer {
  const L = new Layer(w, h, GRIT.base);
  blobs(L, seed, 5, 0.66, 0.32, GRIT.hi, GRIT.lo);
  const area = w * h;
  scatter(L, rng, area / 60, GRIT.grain);
  for (let k = 0; k < area / 40; k++) {
    const [x, y] = spot(rng, L);
    const ln = rng.int(2, 3);
    const roll = rng.next();
    const [top, mid, low] = roll < 0.4 ? [GRIT.white, GRIT.white, GRIT.hi] : roll < 0.85 ? [GRIT.white, GRIT.pink, GRIT.pinkLo] : [GRIT.white, GRIT.sea, GRIT.seaLo];
    L.hline(x, y, ln, top);
    L.hline(x, y + 1, ln, mid);
    if (rng.next() < 0.6) L.hline(x + 1, y + 2, ln - 1, low);
  }
  return L;
}

export const CLAY = { base: rgb("#c8774b"), hi: rgb("#dc8f5c"), lo: rgb("#ad6139"), deep: rgb("#8f4c2d"), pebble: rgb("#e6b58c") };

export const CLAY_CLOD_R: [number, number] = [4, 8];
export const CLAY_COVER = 1.9;
export const CLAY_RELIEF = 4;
export const CLAY_VALLEY = 0.25;
export const CLAY_FLAT = 0.5;
export const CLAY_TONES = [0.64, 0.84, 1, 1.12] as const;
export const CLAY_PEBBLE_EVERY = 250;

function clayLayer(w: number, h: number, rng: Rng, _seed: number): Layer {
  const L = new Layer(w, h, CLAY.base);
  const height = new Float32Array(w * h);
  const [rMin, rMax] = CLAY_CLOD_R;
  const avgR = (rMin + rMax) / 2;
  const count = Math.round(((w * h) / (Math.PI * avgR * avgR)) * CLAY_COVER);
  for (let k = 0; k < count; k++) {
    const cx = rng.next() * w;
    const cy = rng.next() * h;
    const r = rMin + rng.next() * (rMax - rMin);
    const top = 0.55 + rng.next() * 0.45;
    const sx = 0.8 + rng.next() * 0.5;
    const sy = 0.8 + rng.next() * 0.5;
    for (let y = Math.max(0, Math.floor(cy - r * sy)); y <= Math.min(h - 1, Math.ceil(cy + r * sy)); y++) {
      for (let x = Math.max(0, Math.floor(cx - r * sx)); x <= Math.min(w - 1, Math.ceil(cx + r * sx)); x++) {
        const d2 = ((x - cx) / (r * sx)) ** 2 + ((y - cy) / (r * sy)) ** 2;
        if (d2 >= 1) continue;
        const v = top * Math.sqrt(1 - d2);
        if (v > height[y * w + x]!) height[y * w + x] = v;
      }
    }
  }
  const at = (x: number, y: number) => height[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const slope = at(x - 1, y) + at(x, y - 1) - at(x + 1, y) - at(x, y + 1);
      const lit = CLAY_FLAT + (at(x, y) - 0.5) * CLAY_VALLEY + slope * CLAY_RELIEF * 0.25;
      const k = CLAY_TONES[Math.max(0, Math.min(CLAY_TONES.length - 1, Math.floor(lit * CLAY_TONES.length)))]!;
      L.put(x, y, [Math.min(255, Math.round(CLAY.base[0] * k)), Math.min(255, Math.round(CLAY.base[1] * k)), Math.min(255, Math.round(CLAY.base[2] * k))]);
    }
  }
  scatter(L, rng, (w * h) / CLAY_PEBBLE_EVERY, CLAY.pebble);
  return L;
}

export const LIME = { base: rgb("#d9d2c1"), hi: rgb("#ece7d9"), lo: rgb("#c3baa5"), crack: rgb("#9d947e"), pit: rgb("#aaa18b"), fossil: rgb("#b3a98f") };
const FOSSIL = [[1, 0], [2, 0], [3, 0], [0, 1], [2, 1], [4, 1], [0, 2], [1, 2], [3, 2], [4, 2], [1, 3], [2, 3], [3, 3]] as const;

function limestoneLayer(w: number, h: number, rng: Rng, seed: number): Layer {
  const L = new Layer(w, h, LIME.base);
  blobs(L, seed, 6.5, 0.64, 0.3, LIME.hi, LIME.lo);
  const area = w * h;
  for (let k = 0; k < area / 260; k++) {
    let [x, y] = spot(rng, L);
    for (let s = rng.int(8, 12); s > 0; s--) {
      L.put(x, y, LIME.crack);
      L.put(x, y + 1, LIME.hi);
      x += rng.pick([-1, 0, 1, 1]);
      y += rng.pick([0, 1, 1]);
    }
  }
  for (let k = 0; k < area / 100; k++) {
    const [x, y] = spot(rng, L);
    L.put(x, y, LIME.pit);
    L.put(x + 1, y, LIME.pit);
  }
  for (let k = 0; k < area / 1500; k++) {
    const [x, y] = spot(rng, L);
    for (const [dx, dy] of FOSSIL) L.put(x + dx, y + dy, LIME.fossil);
  }
  return L;
}

export const PLANK = { a: rgb("#b58a5e"), b: rgb("#a97c52"), c: rgb("#bf9566"), seam: rgb("#6f482b"), grain: rgb("#94683f"), hi: rgb("#cfa878"), nail: rgb("#4b2f1c"), nailHi: rgb("#d7b684") };
export const BOARD_H = 5;

function planksLayer(w: number, h: number, rng: Rng): Layer {
  const L = new Layer(w, h, PLANK.a);
  for (let y0 = 0; y0 < h; y0 += BOARD_H) {
    const tone = rng.pick([PLANK.a, PLANK.b, PLANK.c]);
    for (let y = y0 + 1; y < y0 + BOARD_H; y++) L.hline(0, y, w, tone);
    L.hline(0, y0, w, PLANK.seam);
    L.hline(0, y0 + 1, w, tone !== PLANK.c ? PLANK.hi : PLANK.a);
    for (let k = 0; k < w / 9; k++) L.hline(rng.int(0, w - 1), y0 + rng.int(2, BOARD_H - 1), rng.int(4, 8), PLANK.grain);
    for (let x = rng.int(0, 20); x < w; x += rng.int(14, 30)) {
      for (let y = y0; y < y0 + BOARD_H; y++) L.put(x, y, PLANK.seam);
      for (const nx of [x + 2, x - 3]) {
        L.put(nx, y0 + 2, PLANK.nail);
        L.put(nx, y0 + 1, PLANK.nailHi);
      }
    }
  }
  return L;
}

function makeLayer(ground: string, w: number, h: number, seed: number, color: () => string): Layer {
  const rng = createRng(seed);
  switch (ground) {
    case "sand": return sandLayer(w, h, rng, seed);
    case "dug": return dugLayer(w, h, rng, seed);
    case "shell_grit": return gritLayer(w, h, rng, seed);
    case "clay": return clayLayer(w, h, rng, seed);
    case "limestone": return limestoneLayer(w, h, rng, seed);
    case "planks": return planksLayer(w, h, rng);
    default: return plainLayer(w, h, rng, color());
  }
}

export function groundSwatch(ground: string, w: number, h: number, seed: string, color: string): Uint8Array {
  return makeLayer(ground, w, h, (hashString(seed) ^ hashString(ground)) >>> 0, () => color).data;
}

function plainLayer(w: number, h: number, rng: Rng, color: string): Layer {
  const base = rgb(color);
  const L = new Layer(w, h, base);
  const dark: RGB = [Math.round(base[0] * 0.88), Math.round(base[1] * 0.88), Math.round(base[2] * 0.88)];
  scatter(L, rng, (w * h) / 40, dark);
  return L;
}
