import { createRng, type Rng } from "@scrab/shared/rng";
import { CELL_PX } from "./groundField";

export const TEXTURE_TILE_PX: Record<string, number> = { sand: 150, shell_grit: 200, clay: 170, limestone: 170, planks: 190, dug_sand: 200, dug_earth: 200 };
const DEFAULT_TILE_PX = 170;
const QUILT = { patch: 360, overlap: 64, tries: 6 };

type Pixels = { data: Uint8ClampedArray; w: number; h: number };

function scaled(image: HTMLImageElement | HTMLCanvasElement, k: number): Pixels {
  const w = Math.max(1, Math.round(image.width * k));
  const h = Math.max(1, Math.round(image.height * k));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const data = new Uint8ClampedArray(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    data[i * 3] = rgba[i * 4]!;
    data[i * 3 + 1] = rgba[i * 4 + 1]!;
    data[i * 3 + 2] = rgba[i * 4 + 2]!;
  }
  return { data, w, h };
}

const prepared = new WeakMap<object, Map<number, { src: Pixels; vars: Pixels[] }>>();
function prepare(image: HTMLImageElement | HTMLCanvasElement, k: number) {
  let byK = prepared.get(image);
  if (!byK) prepared.set(image, (byK = new Map()));
  const key = Math.round(k * 10000);
  let hit = byK.get(key);
  if (!hit) {
    const src = scaled(image, k);
    hit = { src, vars: [] };
    byK.set(key, hit);
  }
  return hit;
}

function variants(src: Pixels): Pixels[] {
  const out: Pixels[] = [src];
  for (const [fx, fy] of [[true, false], [false, true], [true, true]] as const) {
    const data = new Uint8ClampedArray(src.data.length);
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        const from = ((fy ? src.h - 1 - y : y) * src.w + (fx ? src.w - 1 - x : x)) * 3;
        data.set(src.data.subarray(from, from + 3), (y * src.w + x) * 3);
      }
    }
    out.push({ data, w: src.w, h: src.h });
  }
  return out;
}

function minSeam(cost: Float32Array, n: number, m: number): Int32Array {
  const acc = new Float32Array(n * m);
  for (let b = 0; b < m; b++) acc[b] = cost[b]!;
  for (let a = 1; a < n; a++) {
    for (let b = 0; b < m; b++) {
      const best = Math.min(acc[(a - 1) * m + b]!, b > 0 ? acc[(a - 1) * m + b - 1]! : Infinity, b < m - 1 ? acc[(a - 1) * m + b + 1]! : Infinity);
      acc[a * m + b] = cost[a * m + b]! + best;
    }
  }
  const seam = new Int32Array(n);
  let b = 0;
  for (let c = 1; c < m; c++) if (acc[(n - 1) * m + c]! < acc[(n - 1) * m + b]!) b = c;
  seam[n - 1] = b;
  for (let a = n - 2; a >= 0; a--) {
    let best = b;
    for (const c of [b - 1, b, b + 1]) if (c >= 0 && c < m && acc[a * m + c]! < acc[a * m + best]!) best = c;
    seam[a] = best;
    b = best;
  }
  return seam;
}

function quilt(src: Pixels, vars: Pixels[], W: number, H: number, rng: Rng): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 3);
  const P = Math.min(QUILT.patch, Math.floor(src.w * 0.9), Math.floor(src.h * 0.9));
  const O = Math.min(QUILT.overlap, Math.floor(P / 3));
  const step = P - O;
  for (let py = 0; py < H; py += step) {
    for (let pxx = 0; pxx < W; pxx += step) {
      const rw = Math.min(P, W - pxx);
      const rh = Math.min(P, H - py);
      const left = pxx > 0 ? Math.min(O, rw) : 0;
      const top = py > 0 ? Math.min(O, rh) : 0;
      let best = { v: vars[0]!, ox: 0, oy: 0 };
      let bestErr = Infinity;
      const tries = left || top ? QUILT.tries : 1;
      for (let t = 0; t < tries; t++) {
        const v = vars[Math.floor(rng.next() * vars.length)]!;
        const ox = Math.floor(rng.next() * (v.w - P + 1));
        const oy = Math.floor(rng.next() * (v.h - P + 1));
        let err = 0;
        const vd = v.data;
        if (left > 0) {
          for (let y = 0; y < rh; y++) {
            let o = ((py + y) * W + pxx) * 3;
            let q = ((oy + y) * v.w + ox) * 3;
            for (let n = left * 3; n > 0; n--, o++, q++) {
              const d = out[o]! - vd[q]!;
              err += d * d;
            }
          }
        }
        if (top > 0) {
          const x0 = left;
          for (let y = 0; y < top; y++) {
            let o = ((py + y) * W + pxx + x0) * 3;
            let q = ((oy + y) * v.w + ox + x0) * 3;
            for (let n = (rw - x0) * 3; n > 0; n--, o++, q++) {
              const d = out[o]! - vd[q]!;
              err += d * d;
            }
          }
        }
        if (err < bestErr) {
          bestErr = err;
          best = { v, ox, oy };
        }
      }
      const { v, ox, oy } = best;
      const vd = v.data;
      const mask = new Uint8Array(rw * rh).fill(1);
      if (left > 0) {
        const cost = new Float32Array(rh * left);
        for (let y = 0; y < rh; y++) {
          for (let x = 0; x < left; x++) {
            const o = ((py + y) * W + pxx + x) * 3;
            const q = ((oy + y) * v.w + ox + x) * 3;
            const d0 = out[o]! - vd[q]!;
            const d1 = out[o + 1]! - vd[q + 1]!;
            const d2 = out[o + 2]! - vd[q + 2]!;
            cost[y * left + x] = d0 * d0 + d1 * d1 + d2 * d2;
          }
        }
        const seam = minSeam(cost, rh, left);
        for (let y = 0; y < rh; y++) for (let x = 0; x < seam[y]!; x++) mask[y * rw + x] = 0;
      }
      if (top > 0) {
        const cost = new Float32Array(rw * top);
        for (let x = 0; x < rw; x++) {
          for (let y = 0; y < top; y++) {
            const o = ((py + y) * W + pxx + x) * 3;
            const q = ((oy + y) * v.w + ox + x) * 3;
            const d0 = out[o]! - vd[q]!;
            const d1 = out[o + 1]! - vd[q + 1]!;
            const d2 = out[o + 2]! - vd[q + 2]!;
            cost[x * top + y] = d0 * d0 + d1 * d1 + d2 * d2;
          }
        }
        const seam = minSeam(cost, rw, top);
        for (let x = 0; x < rw; x++) for (let y = 0; y < seam[x]!; y++) mask[y * rw + x] = 0;
      }
      for (let y = 0; y < rh; y++) {
        let o = ((py + y) * W + pxx) * 3;
        let q = ((oy + y) * v.w + ox) * 3;
        for (let x = 0; x < rw; x++, o += 3, q += 3) {
          if (!mask[y * rw + x]) continue;
          out[o] = vd[q]!;
          out[o + 1] = vd[q + 1]!;
          out[o + 2] = vd[q + 2]!;
        }
      }
    }
  }
  return out;
}

const done = new Map<string, Uint8ClampedArray>();

export function textureMaterial(image: HTMLImageElement | HTMLCanvasElement | undefined, ground: string, w: number, h: number, seed: string, scale: number): Uint8ClampedArray | null {
  if (!image || typeof document === "undefined") return null;
  const W = w * scale;
  const H = h * scale;
  const rng = createRng(`flat-texture|${ground}|${seed}`);
  const k = (CELL_PX * scale) / (TEXTURE_TILE_PX[ground] ?? DEFAULT_TILE_PX);
  const key = `${ground}|${W}x${H}|${seed}|${k.toFixed(4)}`;
  const cached = done.get(key);
  if (cached) return cached;
  const prep = prepare(image, k);
  const src = prep.src;
  if (src.w >= W && src.h >= H) {
    const out = new Uint8ClampedArray(W * H * 3);
    const ox = Math.floor(rng.next() * (src.w - W + 1));
    const oy = Math.floor(rng.next() * (src.h - H + 1));
    for (let y = 0; y < H; y++) out.set(src.data.subarray(((oy + y) * src.w + ox) * 3, ((oy + y) * src.w + ox + W) * 3), y * W * 3);
    return out;
  }
  if (prep.vars.length === 0) prep.vars = variants(src);
  const made = quilt(src, prep.vars, W, H, rng);
  if (done.size >= 10) done.delete(done.keys().next().value!);
  done.set(key, made);
  return made;
}
