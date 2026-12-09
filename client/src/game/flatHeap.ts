import { flatMaterial, INK } from "./flatGround";
import { HEAP, type Heap, type HeapStyle } from "./heap";

type RGB = readonly [number, number, number];

const SHADOW_RGB: RGB = [48, 30, 18];
const RIM = 0.75;
const RIM_DARK = 0.8;
const RIM_LIGHT = 1.06;
const OUTLINE = { width: 0.55, color: INK, alpha: 0.72 };
const EDGE_AA = 0.5;
const SHADOW_OFFSET = 1.5;
const LIGHT = { gain: 1.4, min: 0.74, max: 1.1 };

export const TEXTURED = { outline: { width: 0.75, alpha: 0.92 }, light: 1, rimDark: 1, rimLight: 1 };

export const LUMP_MIX = { enabled: true, dark: 85, grow: 0.06, smooth: 0.014, shadow: { shift: 0.008, k: 0.8 }, seam: { width: 0.75, alpha: 0.95 } };

function boxBlur(f: Float32Array, W: number, H: number, R: number): Float32Array {
  const tmp = new Float32Array(W * H);
  const out = new Float32Array(W * H);
  const k = 1 / (2 * R + 1);
  for (let Y = 0; Y < H; Y++) {
    let acc = 0;
    const row = Y * W;
    for (let X = -R; X <= R; X++) acc += f[row + Math.min(W - 1, Math.max(0, X))]!;
    for (let X = 0; X < W; X++) {
      tmp[row + X] = acc * k;
      acc += f[row + Math.min(W - 1, X + R + 1)]! - f[row + Math.max(0, X - R)]!;
    }
  }
  for (let X = 0; X < W; X++) {
    let acc = 0;
    for (let Y = -R; Y <= R; Y++) acc += tmp[Math.min(H - 1, Math.max(0, Y)) * W + X]!;
    for (let Y = 0; Y < H; Y++) {
      out[Y * W + X] = acc * k;
      acc += tmp[Math.min(H - 1, Y + R + 1) * W + X]! - tmp[Math.max(0, Y - R) * W + X]!;
    }
  }
  return out;
}

function distInside(mask: Uint8Array, W: number, H: number): Float32Array {
  const d = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) d[i] = mask[i] ? 1e9 : 0;
  const at = (X: number, Y: number) => (X < 0 || Y < 0 || X >= W || Y >= H ? 0 : d[Y * W + X]!);
  const D = Math.SQRT2;
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      const P = Y * W + X;
      if (!d[P]) continue;
      d[P] = Math.min(d[P]!, at(X - 1, Y) + 1, at(X, Y - 1) + 1, at(X - 1, Y - 1) + D, at(X + 1, Y - 1) + D);
    }
  }
  for (let Y = H - 1; Y >= 0; Y--) {
    for (let X = W - 1; X >= 0; X--) {
      const P = Y * W + X;
      if (!d[P]) continue;
      d[P] = Math.min(d[P]!, at(X + 1, Y) + 1, at(X, Y + 1) + 1, at(X + 1, Y + 1) + D, at(X - 1, Y + 1) + D);
    }
  }
  return d;
}

function lumps(rgb: Uint8ClampedArray, W: number, H: number, grow: number): { label: Int32Array; cx: number[]; cy: number[] } {
  const n = W * H;
  const label = new Int32Array(n).fill(-1);
  const light = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 3) light[i] = 0.3 * rgb[j]! + 0.59 * rgb[j + 1]! + 0.11 * rgb[j + 2]! > LUMP_MIX.dark ? 1 : 0;
  const cx: number[] = [];
  const cy: number[] = [];
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!light[i] || label[i] !== -1) continue;
    const id = cx.length;
    let sx = 0, sy = 0, cnt = 0;
    label[i] = id;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % W;
      const y = (p - x) / W;
      sx += x;
      sy += y;
      cnt++;
      if (x > 0 && light[p - 1] && label[p - 1] === -1) { label[p - 1] = id; stack.push(p - 1); }
      if (x < W - 1 && light[p + 1] && label[p + 1] === -1) { label[p + 1] = id; stack.push(p + 1); }
      if (y > 0 && light[p - W] && label[p - W] === -1) { label[p - W] = id; stack.push(p - W); }
      if (y < H - 1 && light[p + W] && label[p + W] === -1) { label[p + W] = id; stack.push(p + W); }
    }
    cx.push(sx / cnt);
    cy.push(sy / cnt);
  }
  let front: number[] = [];
  for (let i = 0; i < n; i++) if (label[i] !== -1) front.push(i);
  for (let r = 0; r < grow && front.length; r++) {
    const next: number[] = [];
    for (const p of front) {
      const x = p % W;
      const id = label[p]!;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q < 0 || q >= n || label[q] !== -1) continue;
        label[q] = id;
        next.push(q);
      }
    }
    front = next;
  }
  return { label, cx, cy };
}

const tiledCache = new WeakMap<object, Map<string, Uint8ClampedArray>>();
export function tiledMaterial(img: CanvasImageSource & { width: number; height: number }, W: number, H: number, tilePx: number, seed: string): Uint8ClampedArray {
  const T = Math.max(8, Math.round(tilePx));
  const key = `${seed}|${W}x${H}|${T}`;
  let byImg = tiledCache.get(img);
  if (!byImg) tiledCache.set(img, (byImg = new Map()));
  const hit = byImg.get(key);
  if (hit) return hit;
  if (byImg.size > 12) byImg.clear();
  const c = document.createElement("canvas");
  c.width = T;
  c.height = T;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, T, T);
  const src = g.getImageData(0, 0, T, T).data;
  let hsh = 0;
  for (let i = 0; i < seed.length; i++) hsh = (hsh * 31 + seed.charCodeAt(i)) >>> 0;
  const ox = hsh % T;
  const oy = (hsh >>> 8) % T;
  const out = new Uint8ClampedArray(W * H * 3);
  const fold = (v: number) => v % T;
  for (let Y = 0; Y < H; Y++) {
    const sy = fold(Y + oy);
    for (let X = 0; X < W; X++) {
      const sx = fold(X + ox);
      const s = (sy * T + sx) * 4;
      const o = (Y * W + X) * 3;
      out[o] = src[s]!;
      out[o + 1] = src[s + 1]!;
      out[o + 2] = src[s + 2]!;
    }
  }
  byImg.set(key, out);
  return out;
}

function blur3(f: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) {
            sum += f[yy * w + xx]!;
            n++;
          }
        }
      }
      out[y * w + x] = sum / n;
    }
  }
  return out;
}

const SIDE_K = 0.84;
const SIDE_FALL = 0.1;
const SLOPE_FULL = 4;

const matCache = new Map<string, Uint8ClampedArray>();
function cachedMaterial(ground: string, w: number, h: number, seed: string, color: string, scale: number): Uint8ClampedArray {
  const key = `${ground}|${w}x${h}|${seed}|${scale}`;
  let m = matCache.get(key);
  if (!m) {
    if (matCache.size > 40) matCache.clear();
    m = flatMaterial(ground, w, h, seed, color, scale);
    matCache.set(key, m);
  }
  return m;
}

export function renderFlatHeap(
  heap: Heap,
  cover: number,
  scale: number,
  seed: string,
  colorOf: (ground: string) => string,
  opts: {
    skip?: (ground: string) => boolean;
    allow?: Uint8Array;
    shadow?: boolean;
    tint?: { color: readonly number[]; k: number };
    lift?: number;
    material?: (ground: string, W: number, H: number) => Uint8ClampedArray | undefined;
    priority?: (ground: string) => number;
    tilePx?: number;
  } = {},
  st: HeapStyle = HEAP,
): Uint8ClampedArray {
  const { w, h, rank, height, kind, kinds } = heap;
  const W = w * scale;
  const H = h * scale;
  const out = new Uint8ClampedArray(W * H * 4);
  const skipKind = kinds.map((g) => opts.skip?.(g) ?? false);
  const live = new Float32Array(w * h);
  const hgt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (heap.mask[i] === 1 && rank[i]! < cover && !skipKind[kind[i]!] && (!opts.allow || opts.allow[i] === 1)) {
      live[i] = 1;
      hgt[i] = height[i]!;
    }
  }
  const soft = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) sum += live[yy * w + xx]! * (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
        }
      }
      soft[y * w + x] = sum / 16;
    }
  }
  const sample = (f: Float32Array, x: number, y: number) => {
    const fx = x - 0.5;
    const fy = y - 0.5;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const at = (xx: number, yy: number) => (xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : f[yy * w + xx]!);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return a + (b - a) * ty;
  };
  const shadowField = blur3(blur3(soft, w, h), w, h);
  const tint = (v: number, c: number) => (opts.tint ? v * (1 - opts.tint.k) + opts.tint.color[c]! * opts.tint.k : v);
  const drawn = kinds.map((g, ki) => (skipKind[ki] ? undefined : opts.material?.(g, W, H)));
  const mats = kinds.map((g, ki) => (skipKind[ki] ? null : drawn[ki] ?? cachedMaterial(g, w, h, `${seed}|heap`, colorOf(g), scale)));
  const textured = drawn.some(Boolean);
  const gain = LIGHT.gain * (textured ? TEXTURED.light : 1);
  const rimDark = textured ? TEXTURED.rimDark : RIM_DARK;
  const rimLight = textured ? TEXTURED.rimLight : RIM_LIGHT;
  const outline = textured ? { ...OUTLINE, ...TEXTURED.outline } : OUTLINE;
  const kindField = kinds.map((_, ki) => {
    const f = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) f[i] = heap.mask[i] === 1 && kind[i] === ki ? 1 : 0;
    return blur3(blur3(blur3(f, w, h), w, h), w, h);
  });
  const kindAt = (x: number, y: number) => {
    let best = 0;
    let bestV = -1;
    for (let ki = 0; ki < kindField.length; ki++) {
      const v = sample(kindField[ki]!, x, y);
      if (v > bestV) {
        bestV = v;
        best = ki;
      }
    }
    return best;
  };
  let mixKind: Uint8Array | null = null;
  let mixShade: Float32Array | null = null;
  let mixRank: Uint8Array | null = null;
  let mixCover: Float32Array[] = [];
  let mixBlur = 1;
  if (kinds.length > 1 && textured && LUMP_MIX.enabled) {
    const tile = opts.tilePx ?? Math.max(W, H);
    const grow = Math.max(1, Math.round(LUMP_MIX.grow * tile));
    const order = kinds.map((_, ki) => ki).filter((ki) => drawn[ki]).sort((a, b) => (opts.priority?.(kinds[b]!) ?? b) - (opts.priority?.(kinds[a]!) ?? a));
    const segs = order.map((ki) => {
      const seg = lumps(drawn[ki]!, W, H, grow);
      const own = seg.cx.map((cx, id) => kindAt((cx + 0.5) / scale, (seg.cy[id]! + 0.5) / scale) === ki);
      return { ki, seg, own };
    });
    mixKind = new Uint8Array(W * H);
    const rank = (mixRank = new Uint8Array(W * H));
    const base = segs.length - 1;
    for (let P = 0; P < W * H; P++) {
      let pick = base;
      for (let r = 0; r < base; r++) {
        const { seg, own } = segs[r]!;
        const id = seg.label[P]!;
        if (id >= 0 && own[id]) {
          pick = r;
          break;
        }
      }
      rank[P] = pick;
    }
    const R = Math.max(1, Math.round(LUMP_MIX.smooth * tile));
    mixCover = [];
    for (let r = 0; r < base; r++) {
      const f = new Float32Array(W * H);
      for (let P = 0; P < W * H; P++) f[P] = rank[P]! <= r ? 1 : 0;
      mixCover.push(LUMP_MIX.smooth > 0 ? boxBlur(boxBlur(f, W, H, R), W, H, R) : f);
    }
    mixBlur = R;
    for (let P = 0; P < W * H; P++) {
      let pick = base;
      for (let r = 0; r < base; r++) {
        if (mixCover[r]![P]! >= 0.5) {
          pick = r;
          break;
        }
      }
      rank[P] = pick;
      mixKind[P] = segs[pick]!.ki;
    }
    const sh = Math.max(1, Math.round(LUMP_MIX.shadow.shift * tile));
    mixShade = new Float32Array(W * H);
    for (let Y = sh; Y < H; Y++) {
      for (let X = sh; X < W; X++) {
        const P = Y * W + X;
        let v = 0;
        for (let r = 0; r < rank[P]!; r++) v = Math.max(v, mixCover[r]![P - sh * W - sh]!);
        mixShade[P] = Math.max(0, Math.min(1, (v - 0.25) / 0.5));
      }
    }
  }
  const lift = opts.lift ?? 0;
  const inside = new Uint8Array(W * H);
  const occupied = new Uint8Array(W * H);
  const topRGB = lift > 0 ? new Uint8ClampedArray(W * H * 3) : null!;
  const liftPx = lift > 0 ? new Int16Array(W * H) : null!;
  for (let Y = 0; Y < H; Y++) {
    const y = (Y + 0.5) / scale;
    for (let X = 0; X < W; X++) {
      const x = (X + 0.5) / scale;
      const P = Y * W + X;
      const o = P * 4;
      const sv = sample(soft, x, y);
      if (sv < 0.5 && sv >= 0.5 - EDGE_AA / scale && lift === 0 && outline.alpha > 0) {
        for (let c = 0; c < 3; c++) out[o + c] = tint(outline.color[c]!, c);
        out[o + 3] = Math.round(255 * outline.alpha * ((sv - (0.5 - EDGE_AA / scale)) / (EDGE_AA / scale)));
        continue;
      }
      if (sv < 0.5) {
        if (st.shadow > 0 && opts.shadow !== false) {
          const a = Math.min(1, sample(shadowField, x - SHADOW_OFFSET, y - SHADOW_OFFSET) * 1.6);
          if (a > 0.02) {
            out[o] = SHADOW_RGB[0];
            out[o + 1] = SHADOW_RGB[1];
            out[o + 2] = SHADOW_RGB[2];
            out[o + 3] = Math.round(255 * st.shadow * a);
          }
        }
        continue;
      }
      const ki = kinds.length === 1 ? 0 : mixKind ? mixKind[P]! : kindAt(x, y);
      const mat = mats[ki];
      if (!mat) continue;
      inside[P] = 1;
      const hc = sample(hgt, x, y);
      const slope = sample(hgt, x + 1, y) + sample(hgt, x, y + 1) - sample(hgt, x - 1, y) - sample(hgt, x, y - 1);
      const lit = 0.5 + (hc - 0.5) * 0.3 + slope * st.relief * 0.25;
      let k = Math.max(LIGHT.min, Math.min(LIGHT.max, 1 + (lit - 0.5) * gain));
      if (sample(soft, x + RIM, y) < 0.5 || sample(soft, x, y + RIM) < 0.5) k *= rimDark;
      else if (sample(soft, x - RIM, y) < 0.5 || sample(soft, x, y - RIM) < 0.5) k *= rimLight;
      if (mixShade?.[P]) k *= 1 - (1 - LUMP_MIX.shadow.k) * mixShade[P]!;
      if (lift > 0) {
        for (let c = 0; c < 3; c++) topRGB[P * 3 + c] = tint(Math.min(255, mat[P * 3 + c]! * k), c);
        liftPx[P] = Math.round(Math.max(0, hc) * lift * scale);
      } else {
        for (let c = 0; c < 3; c++) out[o + c] = tint(Math.min(255, mat[P * 3 + c]! * k), c);
        out[o + 3] = 255;
      }
    }
  }
  if (lift > 0) {
    for (let Y = 0; Y < H; Y++) {
      for (let X = 0; X < W; X++) {
        const P = Y * W + X;
        if (!inside[P]) continue;
        const L = liftPx[P]!;
        const topY = Y - L;
        const drop = L - (Y + 1 < H && inside[P + W] ? liftPx[P + W]! : 0);
        const steep = Math.max(0, Math.min(1, (drop - 1) / SLOPE_FULL));
        for (let sY = Math.max(0, topY); sY <= Y; sY++) {
          const o = (sY * W + X) * 4;
          const face = sY === topY ? 1 : 1 - (1 - SIDE_K) * steep - SIDE_FALL * steep * ((sY - topY) / Math.max(1, L));
          for (let c = 0; c < 3; c++) out[o + c] = Math.min(255, topRGB[P * 3 + c]! * face);
          out[o + 3] = 255;
          occupied[sY * W + X] = 1;
        }
      }
    }
  } else {
    occupied.set(inside);
  }
  const line = new Float32Array(W * H);
  if (outline.alpha > 0) {
    const dist = distInside(occupied, W, H);
    const width = outline.width * scale;
    for (let P = 0; P < W * H; P++) if (occupied[P]) line[P] = outline.alpha * Math.max(0, Math.min(1, width + 0.5 - dist[P]!));
  }
  if (mixRank && LUMP_MIX.seam.alpha > 0 && LUMP_MIX.seam.width > 0) {
    const width = LUMP_MIX.seam.width * scale;
    const a = LUMP_MIX.seam.alpha;
    mixCover.forEach((cover, r) => {
      const mask = new Uint8Array(W * H);
      for (let P = 0; P < W * H; P++) mask[P] = occupied[P] && mixRank![P]! <= r ? 1 : 0;
      const dist = distInside(mask, W, H);
      for (let P = 0; P < W * H; P++) {
        if (!occupied[P]) continue;
        const v = mask[P] ? Math.max(0, Math.min(1, width + 0.5 - dist[P]!)) : Math.max(0, Math.min(1, 0.5 - (0.5 - cover[P]!) * 2 * mixBlur));
        if (v * a > line[P]!) line[P] = v * a;
      }
    });
  }
  for (let P = 0; P < W * H; P++) {
    const v = line[P]!;
    if (v <= 0) continue;
    for (let c = 0; c < 3; c++) out[P * 4 + c] = out[P * 4 + c]! * (1 - v) + tint(outline.color[c]!, c) * v;
  }
  return out;
}
