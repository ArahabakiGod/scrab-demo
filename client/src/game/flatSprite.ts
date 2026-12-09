import type { FlatPixels } from "./flatArt";

interface Mip {
  w: number;
  h: number;
  data: Float32Array;
}

export interface Sprite {
  w: number;
  h: number;
  mips: Mip[];
  cx: number;
  cy: number;
  bottom: number;
  axis: number;
  len: number;
  wid: number;
  hull: [number, number][];
}

const prepared = new WeakMap<FlatPixels, Sprite>();

export function prepareSprite(px: FlatPixels): Sprite {
  const hit = prepared.get(px);
  if (hit) return hit;
  const { w, h, data } = px;
  const base = new Float32Array(w * h * 4);
  let sa = 0;
  let sx = 0;
  let sy = 0;
  let bottom = 0;
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3]! / 255;
    base[i * 4] = (data[i * 4]! / 255) * a;
    base[i * 4 + 1] = (data[i * 4 + 1]! / 255) * a;
    base[i * 4 + 2] = (data[i * 4 + 2]! / 255) * a;
    base[i * 4 + 3] = a;
    if (a > 0.5) {
      const x = i % w;
      const y = (i - x) / w;
      sa += a;
      sx += (x + 0.5) * a;
      sy += (y + 0.5) * a;
      bottom = Math.max(bottom, y + 1);
    }
  }
  const cx = sa ? sx / sa : w / 2;
  const cy = sa ? sy / sa : h / 2;
  let mxx = 0;
  let myy = 0;
  let mxy = 0;
  for (let i = 0; i < w * h; i++) {
    const a = base[i * 4 + 3]!;
    if (a <= 0.5) continue;
    const x = (i % w) + 0.5 - cx;
    const y = Math.floor(i / w) + 0.5 - cy;
    mxx += x * x * a;
    myy += y * y * a;
    mxy += x * y * a;
  }
  const axis = 0.5 * Math.atan2(2 * mxy, mxx - myy);
  const hull: [number, number][] = [];
  const dirs = 16;
  const dirCos = new Float32Array(dirs).map((_, k) => Math.cos((k / dirs) * Math.PI * 2));
  const dirSin = new Float32Array(dirs).map((_, k) => Math.sin((k / dirs) * Math.PI * 2));
  const best = new Float32Array(dirs).fill(-Infinity);
  const bestPt: [number, number][] = Array.from({ length: dirs }, () => [cx, cy]);
  let lo = Infinity;
  let hi = -Infinity;
  let plo = Infinity;
  let phi = -Infinity;
  const ca = Math.cos(axis);
  const sn = Math.sin(axis);
  for (let i = 0; i < w * h; i++) {
    if (base[i * 4 + 3]! <= 0.5) continue;
    const x = (i % w) + 0.5;
    const y = Math.floor(i / w) + 0.5;
    const dx = x - cx;
    const dy = y - cy;
    const u = dx * ca + dy * sn;
    const v = -dx * sn + dy * ca;
    lo = Math.min(lo, u);
    hi = Math.max(hi, u);
    plo = Math.min(plo, v);
    phi = Math.max(phi, v);
    for (let k = 0; k < dirs; k++) {
      const p = dx * dirCos[k]! + dy * dirSin[k]!;
      if (p > best[k]!) {
        best[k] = p;
        bestPt[k] = [x, y];
      }
    }
  }
  for (const p of bestPt) hull.push(p);
  const mips: Mip[] = [{ w, h, data: base }];
  for (;;) {
    const prev = mips[mips.length - 1]!;
    if (Math.min(prev.w, prev.h) < 8) break;
    const nw = Math.floor(prev.w / 2);
    const nh = Math.floor(prev.h / 2);
    const d = new Float32Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        for (let c = 0; c < 4; c++) {
          const i0 = ((2 * y) * prev.w + 2 * x) * 4 + c;
          const i1 = ((2 * y + 1) * prev.w + 2 * x) * 4 + c;
          d[(y * nw + x) * 4 + c] = (prev.data[i0]! + prev.data[i0 + 4]! + prev.data[i1]! + prev.data[i1 + 4]!) / 4;
        }
      }
    }
    mips.push({ w: nw, h: nh, data: d });
  }
  const s: Sprite = { w, h, mips, cx, cy, bottom, axis, len: hi - lo, wid: phi - plo, hull };
  prepared.set(px, s);
  return s;
}

export type Mat = [number, number, number, number];

export function rotScale(angle: number, k: number, flip = false): Mat {
  const ca = Math.cos(angle) * k;
  const sa = Math.sin(angle) * k;
  const f = flip ? -1 : 1;
  return [ca * f, -sa, sa * f, ca];
}

export function mul(m: Mat, n: Mat): Mat {
  return [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3]];
}

export interface StampTarget {
  out: Uint8ClampedArray;
  WW: number;
  HH: number;
}

export interface StampOptions {
  tint?: readonly [number, number, number];
  alpha?: number;
  blur?: number;
}

export function stamp(t: StampTarget, s: Sprite, m: Mat, ax: number, ay: number, px: number, py: number, opt: StampOptions = {}) {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-9) return;
  const ia = m[3] / det;
  const ib = -m[1] / det;
  const ic = -m[2] / det;
  const id = m[0] / det;
  const step = Math.max(Math.hypot(ia, ic), Math.hypot(ib, id)) / 2;
  let level = Math.max(0, Math.floor(Math.log2(Math.max(1, step))) + (opt.blur ?? 0));
  level = Math.min(level, s.mips.length - 1);
  const mip = s.mips[level]!;
  const kx = mip.w / s.w;
  const ky = mip.h / s.h;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [u, v] of [[0, 0], [s.w, 0], [0, s.h], [s.w, s.h]] as const) {
    const X = px + m[0] * (u - ax) + m[1] * (v - ay);
    const Y = py + m[2] * (u - ax) + m[3] * (v - ay);
    x0 = Math.min(x0, X);
    y0 = Math.min(y0, Y);
    x1 = Math.max(x1, X);
    y1 = Math.max(y1, Y);
  }
  const { out, WW, HH } = t;
  const alpha = opt.alpha ?? 1;
  const tint = opt.tint;
  const md = mip.data;
  const mw = mip.w;
  const mh = mip.h;
  const sample = (u: number, v: number, acc: Float32Array) => {
    const fx = u * kx - 0.5;
    const fy = v * ky - 0.5;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    for (let j = 0; j < 2; j++) {
      const yy = iy + j;
      if (yy < 0 || yy >= mh) continue;
      const wy = j ? ty : 1 - ty;
      for (let i = 0; i < 2; i++) {
        const xx = ix + i;
        if (xx < 0 || xx >= mw) continue;
        const wgt = wy * (i ? tx : 1 - tx);
        const o = (yy * mw + xx) * 4;
        acc[0]! += md[o]! * wgt;
        acc[1]! += md[o + 1]! * wgt;
        acc[2]! += md[o + 2]! * wgt;
        acc[3]! += md[o + 3]! * wgt;
      }
    }
  };
  const acc = new Float32Array(4);
  for (let Y = Math.max(0, Math.floor(y0)); Y < Math.min(HH, Math.ceil(y1)); Y++) {
    for (let X = Math.max(0, Math.floor(x0)); X < Math.min(WW, Math.ceil(x1)); X++) {
      acc.fill(0);
      for (const oy of [0.25, 0.75]) {
        for (const ox of [0.25, 0.75]) {
          const dx = X + ox - px;
          const dy = Y + oy - py;
          sample(ax + ia * dx + ib * dy, ay + ic * dx + id * dy, acc);
        }
      }
      let a = (acc[3]! / 4) * alpha;
      if (a <= 0.002) continue;
      a = Math.min(1, a);
      let r: number;
      let g: number;
      let b: number;
      if (tint) {
        r = tint[0] * a;
        g = tint[1] * a;
        b = tint[2] * a;
      } else {
        r = (acc[0]! / 4) * alpha * 255;
        g = (acc[1]! / 4) * alpha * 255;
        b = (acc[2]! / 4) * alpha * 255;
      }
      const o = (Y * WW + X) * 4;
      const da = out[o + 3]! / 255;
      const na = a + da * (1 - a);
      if (na <= 0) continue;
      const keep = da * (1 - a);
      out[o] = (r + out[o]! * keep) / na;
      out[o + 1] = (g + out[o + 1]! * keep) / na;
      out[o + 2] = (b + out[o + 2]! * keep) / na;
      out[o + 3] = na * 255;
    }
  }
}
