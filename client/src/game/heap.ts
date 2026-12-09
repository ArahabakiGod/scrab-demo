import { createRng } from "@scrab/shared/rng";
import { CELL_PX, groundSwatch, mix32, vnoise } from "./groundField";

export interface HeapStyle {
  shrink: number;
  base: number;
  amp: number;
  lobePeriod: number;
  finePeriod: number;
  fineMix: number;
  lumps: [number, number];
  lumpR: [number, number];
  spread: number;
  dome: number;
  bump: number;
  bumpPeriod: number;
  texture: number;
  relief: number;
  erodeEdge: number;
  tones: readonly number[];
  rimLight: number;
  rimDark: number;
  shadow: number;
  padExtra?: number;
  gaps?: [number, number];
  gapR?: [number, number];
  minCover?: number;
}

export const HEAP: HeapStyle = {
  shrink: 7,
  base: 8,
  amp: 4,
  lobePeriod: 11,
  finePeriod: 2.6,
  fineMix: 0.4,
  lumps: [1, 3],
  lumpR: [1.4, 2.6],
  spread: 8,
  dome: 11,
  bump: 0.4,
  bumpPeriod: 5,
  texture: 0.55,
  relief: 4.5,
  erodeEdge: 0.75,
  tones: [0.62, 0.82, 1, 1.18],
  rimLight: 1.18,
  rimDark: 0.55,
  shadow: 0.32,
};
export const FLAT_HEAP: HeapStyle = {
  ...HEAP,
  shrink: 0,
  base: 1.8,
  amp: 2.4,
  spread: 1.6,
  lobePeriod: 8,
  lumps: [0, 0],
  dome: 5,
  bump: 0.3,
  padExtra: 3,
  gaps: [0, 1],
  gapR: [1.8, 3],
  minCover: 0.86,
};
const KIND_WARP = 5;
const SHADOW_RGB = [48, 30, 18] as const;
export const heapPad = (st: HeapStyle = HEAP) => Math.ceil(st.base + st.amp - st.shrink + (st.padExtra ?? 0)) + 3;

export interface HeapCell {
  x: number;
  y: number;
  ground: string;
}

export interface HeapSilhouette {
  mask: Uint8Array;
  w: number;
  h: number;
}

export interface Heap {
  ox: number;
  oy: number;
  w: number;
  h: number;
  mask: Uint8Array;
  height: Float32Array;
  color: Uint8Array;
  kind: Uint8Array;
  kinds: string[];
  rank: Float32Array;
}

const hashStr = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

function chamfer(d: Float32Array, w: number, h: number) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      d[i] = Math.min(d[i]!, (x > 0 ? d[i - 1]! : 1e4) + 1, (y > 0 ? d[i - w]! : 1e4) + 1, (x > 0 && y > 0 ? d[i - w - 1]! : 1e4) + 1.4, (x < w - 1 && y > 0 ? d[i - w + 1]! : 1e4) + 1.4);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      d[i] = Math.min(d[i]!, (x < w - 1 ? d[i + 1]! : 1e4) + 1, (y < h - 1 ? d[i + w]! : 1e4) + 1, (x < w - 1 && y < h - 1 ? d[i + w + 1]! : 1e4) + 1.4, (x > 0 && y < h - 1 ? d[i + w - 1]! : 1e4) + 1.4);
    }
  }
}

const rectDist = (px: number, py: number, x0: number, y0: number, x1: number, y1: number) =>
  Math.hypot(Math.max(x0 - px, 0, px - x1), Math.max(y0 - py, 0, py - y1));

export function buildHeap(cells: readonly HeapCell[], seed: string, colorOf: (ground: string) => string, st: HeapStyle = HEAP, sil?: HeapSilhouette): Heap {
  const have = new Set(cells.map((c) => `${c.x},${c.y}`));
  const rects = cells.map((c) => {
    const l = have.has(`${c.x - 1},${c.y}`) ? 0 : st.shrink;
    const r = have.has(`${c.x + 1},${c.y}`) ? 0 : st.shrink;
    const t = have.has(`${c.x},${c.y - 1}`) ? 0 : st.shrink;
    const b = have.has(`${c.x},${c.y + 1}`) ? 0 : st.shrink;
    return { x0: c.x * CELL_PX + l, y0: c.y * CELL_PX + t, x1: (c.x + 1) * CELL_PX - r, y1: (c.y + 1) * CELL_PX - b, ground: c.ground };
  });
  const minX = Math.min(...cells.map((c) => c.x));
  const minY = Math.min(...cells.map((c) => c.y));
  const maxX = Math.max(...cells.map((c) => c.x));
  const maxY = Math.max(...cells.map((c) => c.y));
  const ox = minX * CELL_PX - heapPad(st);
  const oy = minY * CELL_PX - heapPad(st);
  const w = (maxX - minX + 1) * CELL_PX + 2 * heapPad(st);
  const h = (maxY - minY + 1) * CELL_PX + 2 * heapPad(st);
  const s1 = hashStr(`${seed}|lobe`);
  const s2 = hashStr(`${seed}|fine`);
  const s3 = hashStr(`${seed}|bump`);
  const s4 = hashStr(`${seed}|kind`);
  const s5 = hashStr(`${seed}|spread`);
  const rng = createRng(`${seed}|lumps`);

  let silDist: Float32Array | null = null;
  let silDepth: Float32Array | null = null;
  if (sil) {
    silDist = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const bx = ox + x - minX * CELL_PX;
        const by = oy + y - minY * CELL_PX;
        silDist[y * w + x] = bx >= 0 && by >= 0 && bx < sil.w && by < sil.h && sil.mask[by * sil.w + bx] === 1 ? 0 : 1e4;
      }
    }
    chamfer(silDist, w, h);
    silDepth = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) silDepth[i] = silDist[i] === 0 ? 1e4 : 0;
    chamfer(silDepth, w, h);
  }

  const mask = new Uint8Array(w * h);
  const dist = new Float32Array(w * h);
  const rad = new Float32Array(w * h);
  const nearest = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = ox + x + 0.5;
      const gy = oy + y + 0.5;
      let best = Infinity;
      let which = 0;
      let real = Infinity;
      const wx = (vnoise(gx / 9, gy / 9, s4) - 0.5) * 2 * KIND_WARP;
      const wy = (vnoise(gx / 9 + 17, gy / 9, s4 ^ 0x77) - 0.5) * 2 * KIND_WARP;
      for (let i = 0; i < rects.length; i++) {
        const r = rects[i]!;
        const d0 = rectDist(gx, gy, r.x0, r.y0, r.x1, r.y1);
        real = Math.min(real, d0);
        const d = rectDist(gx + wx, gy + wy, r.x0, r.y0, r.x1, r.y1) + (vnoise(gx / 3, gy / 3, s4 + i) - 0.5) * 3;
        if (d < best) {
          best = d;
          which = i;
        }
      }
      const n = vnoise(gx / st.lobePeriod, gy / st.lobePeriod, s1) * (1 - st.fineMix) + vnoise(gx / st.finePeriod, gy / st.finePeriod, s2) * st.fineMix;
      const radius = st.base + (n - 0.5) * 2 * st.amp + (vnoise(gx / 13, gy / 13, s5) - 0.5) * 2 * st.spread;
      const i = y * w + x;
      if (silDist) real = silDist[i] === 0 ? -silDepth![i]! : silDist[i]!;
      dist[i] = real;
      nearest[i] = which;
      rad[i] = radius;
      if (!silDist && real <= radius) mask[i] = 1;
    }
  }
  if (silDist) {
    let silArea = 0;
    for (let i = 0; i < w * h; i++) if (silDist[i] === 0) silArea++;
    const minCover = st.minCover ?? 0.8;
    const covered = () => {
      let n = 0;
      for (let i = 0; i < w * h; i++) if (silDist![i] === 0 && mask[i]) n++;
      return silArea === 0 ? 1 : n / silArea;
    };
    for (let shift = 0, tries = 0; tries < 8; tries++, shift += 0.6) {
      for (let i = 0; i < w * h; i++) mask[i] = dist[i]! <= rad[i]! + shift ? 1 : 0;
      if (covered() >= Math.min(0.97, minCover + 0.1)) break;
    }
    const [gapMin, gapMax] = st.gaps ?? [0, 0];
    const gapCount = gapMin + Math.floor(rng.next() * (gapMax - gapMin + 1));
    const [gr0, gr1] = st.gapR ?? [2, 3];
    for (let k = 0; k < gapCount; k++) {
      const cand: number[] = [];
      for (let i = 0; i < w * h; i++) if (silDist[i] === 0 && silDepth![i]! >= 2.5 && mask[i]) cand.push(i);
      if (cand.length === 0) break;
      const at0 = cand[Math.floor(rng.next() * cand.length)]!;
      const gcx = at0 % w;
      const gcy = Math.floor(at0 / w);
      const gR = gr0 + rng.next() * (gr1 - gr0);
      const saved = mask.slice();
      for (let y = Math.max(0, Math.floor(gcy - gR - 1)); y < Math.min(h, Math.ceil(gcy + gR + 1)); y++) {
        for (let x = Math.max(0, Math.floor(gcx - gR - 1)); x < Math.min(w, Math.ceil(gcx + gR + 1)); x++) {
          const nr = gR * (0.75 + 0.5 * vnoise((ox + x) / 3, (oy + y) / 3, s3 ^ k));
          if (Math.hypot(x - gcx, y - gcy) <= nr) mask[y * w + x] = 0;
        }
      }
      if (covered() < minCover) mask.set(saved);
    }
  }
  const [lumpMin, lumpMax] = st.lumps;
  const lumps = lumpMin + Math.floor(rng.next() * (lumpMax - lumpMin + 1));
  for (let k = 0; k < lumps; k++) {
    const r = rects[Math.floor(rng.next() * rects.length)]!;
    const a = rng.next() * Math.PI * 2;
    const cx = (r.x0 + r.x1) / 2 + Math.cos(a) * ((r.x1 - r.x0) / 2 + st.base + 1);
    const cy = (r.y0 + r.y1) / 2 + Math.sin(a) * ((r.y1 - r.y0) / 2 + st.base + 1);
    const lr = st.lumpR[0] + rng.next() * (st.lumpR[1] - st.lumpR[0]);
    for (let y = Math.max(0, Math.floor(cy - oy - lr - 1)); y < Math.min(h, Math.ceil(cy - oy + lr + 1)); y++) {
      for (let x = Math.max(0, Math.floor(cx - ox - lr - 1)); x < Math.min(w, Math.ceil(cx - ox + lr + 1)); x++) {
        if (Math.hypot(ox + x + 0.5 - cx, oy + y + 0.5 - cy) <= lr) mask[y * w + x] = 1;
      }
    }
  }
  const at = (m: Uint8Array, x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? m[y * w + x]! : 0);
  const tidy = new Uint8Array(mask);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n4 = at(mask, x - 1, y) + at(mask, x + 1, y) + at(mask, x, y - 1) + at(mask, x, y + 1);
      if (mask[y * w + x] === 1 && n4 <= 1) tidy[y * w + x] = 0;
      if (mask[y * w + x] === 0 && n4 >= 3) tidy[y * w + x] = 1;
    }
  }
  mask.set(tidy);

  const inner = new Float32Array(w * h);
  const BIG = 1e4;
  for (let i = 0; i < w * h; i++) inner[i] = mask[i] ? BIG : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      inner[i] = Math.min(inner[i]!, (x > 0 ? inner[i - 1]! : 0) + 1, (y > 0 ? inner[i - w]! : 0) + 1, (x > 0 && y > 0 ? inner[i - w - 1]! : 0) + 1.4, (x < w - 1 && y > 0 ? inner[i - w + 1]! : 0) + 1.4);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (!mask[i]) continue;
      inner[i] = Math.min(inner[i]!, (x < w - 1 ? inner[i + 1]! : 0) + 1, (y < h - 1 ? inner[i + w]! : 0) + 1, (x < w - 1 && y < h - 1 ? inner[i + w + 1]! : 0) + 1.4, (x > 0 && y < h - 1 ? inner[i + w - 1]! : 0) + 1.4);
    }
  }
  const height = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      const e = Math.min(1, inner[i]! / st.dome);
      const dome = Math.sqrt(1 - (1 - e) * (1 - e));
      const bump = (vnoise((ox + x) / st.bumpPeriod, (oy + y) / st.bumpPeriod, s3) - 0.5) * 2 * st.bump * Math.min(1, inner[i]! / 2);
      height[i] = Math.max(0, Math.min(1, dome + bump));
    }
  }

  const kinds = [...new Set(rects.map((r) => r.ground))];
  const swatches = kinds.map((g) => groundSwatch(g, w, h, `${seed}|heap|${g}`, colorOf(g)));
  const color = new Uint8Array(w * h * 3);
  const kind = new Uint8Array(w * h);
  const sum = kinds.map(() => [0, 0, 0, 0]);
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    const k = kinds.indexOf(rects[nearest[i]!]!.ground);
    kind[i] = k;
    const acc = sum[k]!;
    for (let c = 0; c < 3; c++) acc[c] = acc[c]! + swatches[k]![i * 3 + c]!;
    acc[3] = acc[3]! + 1;
  }
  for (let i = 0; i < w * h; i++) {
    if (!mask[i]) continue;
    const k = kind[i]!;
    for (let c = 0; c < 3; c++) {
      const mean = sum[k]![c]! / sum[k]![3]!;
      color[i * 3 + c] = mean + (swatches[k]![i * 3 + c]! - mean) * st.texture;
    }
  }

  const order: { i: number; key: number }[] = [];
  let maxInner = 1;
  for (let i = 0; i < w * h; i++) if (mask[i]) maxInner = Math.max(maxInner, inner[i]!);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (mask[i]) order.push({ i, key: st.erodeEdge * (1 - inner[i]! / maxInner) + (1 - st.erodeEdge) * (mix32(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ s3) / 4294967296) });
    }
  }
  order.sort((a, b) => a.key - b.key);
  const rank = new Float32Array(w * h).fill(2);
  order.forEach((o, n) => (rank[o.i] = (n + 0.5) / order.length));

  return { ox, oy, w, h, mask, height, color, kind, kinds, rank };
}

export function renderHeap(
  heap: Heap,
  cover: number,
  opts: {
    skip?: (ground: string) => boolean;
    tint?: { color: readonly number[]; k: number };
    allow?: Uint8Array;
    shadow?: boolean;
  } = {},
  st: HeapStyle = HEAP,
): Uint8ClampedArray {
  const { w, h, rank, height, color, kind, kinds } = heap;
  const out = new Uint8ClampedArray(w * h * 4);
  const skipKind = kinds.map((g) => opts.skip?.(g) ?? false);
  const live = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    const i = y * w + x;
    return heap.mask[i] === 1 && rank[i]! < cover && !skipKind[kind[i]!] && (!opts.allow || opts.allow[i] === 1);
  };
  const hAt = (x: number, y: number) => (live(x, y) ? height[y * w + x]! : 0);
  const tones = st.tones;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!live(x, y)) {
        if (st.shadow > 0 && opts.shadow !== false && (live(x - 1, y - 1) || live(x - 1, y) || live(x, y - 1))) {
          out.set([SHADOW_RGB[0], SHADOW_RGB[1], SHADOW_RGB[2], Math.round(255 * st.shadow)], i * 4);
        }
        continue;
      }
      const slope = hAt(x - 1, y) + hAt(x, y - 1) - hAt(x + 1, y) - hAt(x, y + 1);
      const lit = 0.5 + (height[i]! - 0.5) * 0.3 + slope * st.relief * 0.25;
      const level = Math.max(0, Math.min(tones.length - 1, Math.floor(lit * tones.length)));
      let k = tones[level]!;
      const open = (dx: number, dy: number) => !live(x + dx, y + dy);
      if (open(1, 0) || open(0, 1)) k *= st.rimDark;
      else if (open(-1, 0) || open(0, -1)) k *= st.rimLight;
      for (let c = 0; c < 3; c++) {
        let v = color[i * 3 + c]! * k;
        if (opts.tint) v = v * (1 - opts.tint.k) + opts.tint.color[c]! * opts.tint.k;
        out[i * 4 + c] = v;
      }
      out[i * 4 + 3] = 255;
    }
  }
  return out;
}

