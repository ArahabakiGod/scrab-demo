import { createRng, hashSeed, type Rng } from "@scrab/shared/rng";
import { nearestHole } from "./digAmbient";
import { flatPixels } from "./flatArt";
import { groundInv, groundMat } from "./groundView";
import { vnoise } from "./groundField";

type RGB = readonly [number, number, number];
export type Side = "top" | "bottom" | "left" | "right";

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface WaterStyle {
  deep: RGB;
  shallow: RGB;
  deepAt: number;
  surf: { period: number; runup: number; breakers: number };
  glints: number;
}

const STYLES = {
  surf: { deep: [38, 150, 160], shallow: [120, 210, 196], deepAt: 26, surf: { period: 6.5, runup: 7, breakers: 0.85 }, glints: 3 },
  calm: { deep: [44, 124, 140], shallow: [112, 188, 176], deepAt: 30, surf: { period: 8.5, runup: 4, breakers: 0.45 }, glints: 4 },
  deep: { deep: [24, 92, 140], shallow: [92, 168, 190], deepAt: 22, surf: { period: 5.5, runup: 8.5, breakers: 1 }, glints: 2.5 },
  pool: { deep: [50, 150, 158], shallow: [132, 208, 196], deepAt: 6, surf: { period: 6, runup: 0, breakers: 0 }, glints: 1.5 },
} satisfies Record<string, WaterStyle>;
export type WaterStyleId = keyof typeof STYLES;

export interface ZoneWater {
  style: WaterStyleId;
  sea?: { wave: number; reach: number };
  pools?: { count: [number, number]; size: [number, number] };
  rimRocks?: number;
  critters: string[];
}
export const ZONE_WATER: Record<string, ZoneWater> = {
  surf_line: { style: "surf", sea: { wave: 6, reach: 0.78 }, critters: ["sandpiper", "fish", "bottle"] },
  tide_pools: { style: "pool", pools: { count: [3, 5], size: [50, 70] }, critters: [] },
  old_pier: { style: "calm", sea: { wave: 3, reach: 0.86 }, critters: ["pier", "fish", "buoy"] },
  far_cape: { style: "deep", sea: { wave: 9, reach: 0.84 }, critters: ["fish", "searock", "seal", "buoy"] },
  picnic_meadow: { style: "pool", pools: { count: [1, 1], size: [70, 90] }, critters: ["lily"] },
};

export const POOL_SPRITES = ["amb_pool_1", "amb_pool_2", "amb_pool_3", "amb_pool_4", "amb_pool_5", "amb_pool_6"];

const MARGIN = 10;
export const SEA_GAP = 12;
const SOFT = 4;
export const SEA_EDGE = 2.4;
const MASK = { side: 72, pad: 10 };

export interface WaterContext {
  W: number;
  H: number;
  free: Box;
  hole: Box;
  keepOut: Box[];
  seaSide: Side;
}

export interface PoolPlan {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
}

export interface ShorePoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
  gx: number;
  gy: number;
}

export interface WaterField {
  W: number;
  H: number;
  style: WaterStyle;
  zone: ZoneWater;
  seed: number;
  at: (x: number, y: number) => number;
  side: Side | null;
  pools: PoolPlan[];
  free: Box;
  shoreline: (step: number) => ShorePoint[];
  shore: (rng: Rng, n: number, gap: number) => ShorePoint[];
  spots: (rng: Rng, n: number, depth: number, gap: number) => { x: number; y: number; depth: number }[];
  isWater: (x: number, y: number, margin?: number) => boolean;
  beach: (x: number, y: number) => number;
  fill: boolean;
  toScreen: (u: number, v: number) => [number, number];
  toGround: (x: number, y: number) => [number, number];
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

const inBox = (b: Box, x: number, y: number, pad = 0) => x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad;

interface PoolMask {
  w: number;
  h: number;
  iw: number;
  ih: number;
  sd: Float32Array;
}
const masks = new Map<string, PoolMask | null>();
function poolMask(name: string): PoolMask | null {
  const cached = masks.get(name);
  if (cached !== undefined) return cached;
  const px = flatPixels(name);
  if (!px) return null;
  const k = Math.max(px.w, px.h) / MASK.side;
  const iw = Math.max(1, Math.round(px.w / k));
  const ih = Math.max(1, Math.round(px.h / k));
  const w = iw + MASK.pad * 2;
  const h = ih + MASK.pad * 2;
  const inside = new Uint8Array(w * h);
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      const sx = Math.min(px.w - 1, Math.floor((x + 0.5) * k));
      const sy = Math.min(px.h - 1, Math.floor((y + 0.5) * k));
      if (px.data[(sy * px.w + sx) * 4 + 3]! > 90) inside[(y + MASK.pad) * w + x + MASK.pad] = 1;
    }
  }
  const toOut = nearestHole(w, h, (x, y) => inside[y * w + x] === 0).dist;
  const toIn = nearestHole(w, h, (x, y) => inside[y * w + x] === 1).dist;
  const sd = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) sd[i] = inside[i] ? toOut[i]! - 0.5 : -(toIn[i]! - 0.5);
  const m = { w, h, iw, ih, sd };
  masks.set(name, m);
  return m;
}

export function buildWater(zoneId: string, seed: string, ctx: WaterContext, distAt: (x: number, y: number) => number): WaterField | null {
  const zone = ZONE_WATER[zoneId];
  if (!zone) return null;
  const style: WaterStyle = STYLES[zone.style];
  const { W, H } = ctx;
  const hs = hashSeed(`water|${seed}`);
  const rng = createRng(hs);
  const bodies: ((x: number, y: number) => number)[] = [];
  const pools: PoolPlan[] = [];
  let side: Side | null = null;
  const G = groundMat();
  const Gi = groundInv(G);
  const ox = (ctx.hole.x0 + ctx.hole.x1) / 2;
  const oy = (ctx.hole.y0 + ctx.hole.y1) / 2;
  const toG = (x: number, y: number): [number, number] => [Gi[0] * (x - ox) + Gi[1] * (y - oy), Gi[2] * (x - ox) + Gi[3] * (y - oy)];
  const toS = (u: number, v: number): [number, number] => [ox + G[0] * u + G[1] * v, oy + G[2] * u + G[3] * v];

  if (zone.sea) {
    const s = ctx.seaSide;
    side = s;
    const amp = zone.sea.wave;
    const reach = zone.sea.reach;
    const wave = (u: number) => amp * (vnoise(u / 26, 3.1, hs) * 2 - 1) + amp * 0.35 * (vnoise(u / 9, 11.7, hs) * 2 - 1);
    const corners = [toG(ctx.hole.x0, ctx.hole.y0), toG(ctx.hole.x1, ctx.hole.y0), toG(ctx.hole.x0, ctx.hole.y1), toG(ctx.hole.x1, ctx.hole.y1)];
    const us = corners.map(p => p[0]);
    const vs = corners.map(p => p[1]);
    const gap = SEA_GAP * (2 - reach);
    const u0 = s === "left" ? Math.min(...us) - gap : Math.max(...us) + gap;
    const v0 = s === "top" ? Math.min(...vs) - gap : Math.max(...vs) + gap;
    bodies.push((x, y) => {
      const [u, v] = toG(x, y);
      return s === "top" ? v0 - v + wave(u) : s === "bottom" ? v - v0 + wave(u) : s === "left" ? u0 - u + wave(v) : u - u0 + wave(v);
    });
  }

  if (zone.pools) {
    const names = POOL_SPRITES.filter((n) => poolMask(n));
    const n = rng.int(zone.pools.count[0], zone.pools.count[1]);
    for (let tries = 0; names.length > 0 && tries < 600 && pools.length < n; tries++) {
      const name = rng.pick(names);
      const mask = poolMask(name)!;
      const shrink = tries < 300 ? 1 : tries < 450 ? 0.75 : 0.55;
      const w = (zone.pools.size[0] + rng.next() * (zone.pools.size[1] - zone.pools.size[0])) * shrink;
      const h = (w * mask.ih) / mask.iw;
      const r = Math.hypot(w, h) * 0.4;
      const x = ctx.free.x0 + w / 2 + rng.next() * Math.max(1, ctx.free.x1 - ctx.free.x0 - w);
      const y = ctx.free.y0 + h / 2 + rng.next() * Math.max(1, ctx.free.y1 - ctx.free.y0 - h);
      if (distAt(x, y) < MARGIN + r || ctx.keepOut.some((b) => inBox(b, x, y, r))) continue;
      if (pools.some((p) => Math.hypot(p.x - x, p.y - y) < (Math.hypot(p.w, p.h) + Math.hypot(w, h)) * 0.4 + 4)) continue;
      pools.push({ name, x, y, w, h, angle: rng.next() * Math.PI * 2 });
    }
    for (const p of pools) {
      const mask = poolMask(p.name)!;
      const cpp = p.w / mask.iw;
      const ca = Math.cos(p.angle);
      const sa = Math.sin(p.angle);
      bodies.push((x, y) => {
        const gx = Gi[0] * (x - p.x) + Gi[1] * (y - p.y);
        const gy = Gi[2] * (x - p.x) + Gi[3] * (y - p.y);
        const u = (gx * ca + gy * sa) / cpp;
        const v = (-gx * sa + gy * ca) / cpp;
        const mx = u + mask.iw / 2 + MASK.pad - 0.5;
        const my = v + mask.ih / 2 + MASK.pad - 0.5;
        if (mx < 0 || my < 0 || mx > mask.w - 1.001 || my > mask.h - 1.001) return -MASK.pad * cpp;
        const i = Math.floor(mx);
        const j = Math.floor(my);
        const tx = mx - i;
        const ty = my - j;
        const a = mask.sd[j * mask.w + i]! * (1 - tx) + mask.sd[j * mask.w + i + 1]! * tx;
        const b = mask.sd[(j + 1) * mask.w + i]! * (1 - tx) + mask.sd[(j + 1) * mask.w + i + 1]! * tx;
        return (a * (1 - ty) + b * ty) * cpp;
      });
    }
  }
  if (bodies.length === 0) return null;

  const GW = W + 1;
  const grid = new Float32Array(GW * (H + 1));
  let any = false;
  for (let j = 0; j <= H; j++) {
    for (let i = 0; i <= W; i++) {
      let b = -Infinity;
      for (const f of bodies) b = Math.max(b, f(i, j));
      let v = side ? smin(b, distAt(Math.min(W - 1, i), Math.min(H - 1, j)) - MARGIN, SOFT) : b;
      for (const k of ctx.keepOut) if (inBox(k, i, j, 6)) v = Math.min(v, -Math.max(0, Math.min(i - k.x0, k.x1 - i, j - k.y0, k.y1 - j)) - 0.3);
      grid[j * GW + i] = v;
      if (v > 0) any = true;
    }
  }
  if (!any) return null;

  const at = (x: number, y: number) => {
    const fx = Math.min(W - 1e-6, Math.max(0, x));
    const fy = Math.min(H - 1e-6, Math.max(0, y));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const p = j * GW + i;
    const a = grid[p]! + (grid[p + 1]! - grid[p]!) * tx;
    const c = grid[p + GW]! + (grid[p + GW + 1]! - grid[p + GW]!) * tx;
    return a + (c - a) * ty;
  };
  const grad = (x: number, y: number) => {
    const sx = at(x + 1, y) - at(x - 1, y);
    const sy = at(x, y + 1) - at(x, y - 1);
    const l = Math.hypot(sx, sy) || 1;
    const nx = sx / l;
    const ny = sy / l;
    const gx0 = G[0] * nx + G[2] * ny;
    const gy0 = G[1] * nx + G[3] * ny;
    const gl = Math.hypot(gx0, gy0) || 1;
    return { nx, ny, gx: gx0 / gl, gy: gy0 / gl };
  };
  const field: WaterField = {
    W, H, style, zone, seed: hs, at, side, pools, free: ctx.free, fill: side !== null, toScreen: toS, toGround: toG,
    isWater: (x, y, margin = 0) => at(x, y) > margin,
    beach: (x, y) => {
      let d = distAt(Math.min(W - 1, Math.max(0, x)), Math.min(H - 1, Math.max(0, y)));
      for (const k of ctx.keepOut) d = Math.min(d, Math.hypot(Math.max(k.x0 - x, 0, x - k.x1), Math.max(k.y0 - y, 0, y - k.y1)));
      return d;
    },
    shoreline: (step) => {
      const out: ShorePoint[] = [];
      if (!side) return out;
      const horizontal = side === "top" || side === "bottom";
      const corners = [toG(0, 0), toG(W, 0), toG(0, H), toG(W, H)];
      const us = corners.map((c) => c[0]);
      const vs = corners.map((c) => c[1]);
      const lo = horizontal ? Math.min(...us) : Math.min(...vs);
      const hi = horizontal ? Math.max(...us) : Math.max(...vs);
      const dLo = horizontal ? Math.min(...vs) : Math.min(...us);
      const dHi = horizontal ? Math.max(...vs) : Math.max(...us);
      const from = side === "top" || side === "left" ? dLo : dHi;
      const to = side === "top" || side === "left" ? dHi : dLo;
      const pt = (along: number, t: number) => (horizontal ? toS(along, t) : toS(t, along));
      for (let u = lo; u <= hi; u += step) {
        const a0 = pt(u, from);
        if (at(a0[0], a0[1]) <= 0) continue;
        let a = from;
        let b = to;
        for (let k = 0; k < 40; k++) {
          const m = (a + b) / 2;
          const q = pt(u, m);
          if (at(q[0], q[1]) > 0) a = m;
          else b = m;
        }
        const p = pt(u, (a + b) / 2);
        if (p[0] < -40 || p[1] < -40 || p[0] > W + 40 || p[1] > H + 40) continue;
        out.push({ x: p[0], y: p[1], ...grad(p[0], p[1]) });
      }
      return out;
    },
    shore: (r, n, gap) => {
      const out: ShorePoint[] = [];
      for (let t = 0; t < n * 80 && out.length < n; t++) {
        const x = ctx.free.x0 + r.next() * (ctx.free.x1 - ctx.free.x0);
        const y = ctx.free.y0 + r.next() * (ctx.free.y1 - ctx.free.y0);
        const v = at(x, y);
        if (v > -1.1 || v < -2.8) continue;
        if (out.some((p) => Math.hypot(p.x - x, p.y - y) < gap)) continue;
        out.push({ x, y, ...grad(x, y) });
      }
      return out;
    },
    spots: (r, n, depth, gap) => {
      const out: { x: number; y: number; depth: number }[] = [];
      for (let t = 0; t < n * 80 && out.length < n; t++) {
        const x = ctx.free.x0 + r.next() * (ctx.free.x1 - ctx.free.x0);
        const y = ctx.free.y0 + r.next() * (ctx.free.y1 - ctx.free.y0);
        const v = at(x, y);
        if (v < depth) continue;
        if (out.some((p) => Math.hypot(p.x - x, p.y - y) < gap)) continue;
        out.push({ x, y, depth: v });
      }
      return out;
    },
  };
  return field;
}

export function waterColor(f: WaterField, wv: number, mat: RGB, k: number): { rgb: RGB; a: number } | null {
  if (!f.fill || wv <= 0) return null;
  const s = f.style;
  const deepT = smoothstep(0, s.deepAt, wv);
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const toned = mat[c]! * 0.55 + (s.shallow[c]! * (1 - deepT) + s.deep[c]! * deepT) * 0.55;
    out[c] = toned * (0.82 + 0.18 * k);
  }
  const t = Math.min(1, wv / SEA_EDGE);
  return { rgb: out, a: SEA_EDGE > 0 ? 0.35 + 0.65 * t * t * (3 - 2 * t) : 1 };
}
