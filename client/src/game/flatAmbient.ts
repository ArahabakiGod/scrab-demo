import { createRng, type Rng } from "@scrab/shared/rng";
import { flatPixels } from "./flatArt";
import { mul, prepareSprite, rotScale, stamp, type Mat, type Sprite } from "./flatSprite";
import { SHADOW_RGB, lieOffset, skew } from "./castShadow";
import type { ShadowLook } from "./look";
import {
  AMBIENT_K, AMBIENT_TINT, AMBIENT_TINT_COLOR, HEAP_MAX, HEAP_MIN, HEAP_PERIOD, nearestHole, PRINT, TRAILS,
  VIGNETTE, VIGNETTE_FROM, VIGNETTE_TO, type Hole,
} from "./digAmbient";
import { fieldEdgeBump, flatMaterial, GROUND_OUTLINE } from "./flatGround";
import type { RockSpec } from "./rocks";
import { vnoise } from "./groundField";
import { buildWater, waterColor, type Box, type Side, type WaterField } from "./flatWater";

export type FlatBorder = "berm" | "loose" | "stakes";
export const FLAT_BORDER: FlatBorder = "loose";
export const FLAT_AMBIENT_SCALE = 3;
const WET_HALO = 3.5;
const WET_ALPHA = 0.42;
const WET_RGB = [140, 108, 70] as const;
const SEA_WET = 2.2;
const SEA_WET_ALPHA = 0.2;

export const LOOSE = { near: 3.2, upright: 0.45 };
export const SCATTER = { count: 6, tries: 14, res: 2 };
const ZONE_SCATTER: Record<string, number> = { old_pier: 1.5 };
const THROWABLE: LooseKind[] = ["pebble"];
type LooseKind = "pebble" | "limestone" | "shell" | "clam" | "cowrie" | "whelk" | "seastar" | "driftwood" | "plank" | "brick" | "seaweed" | "grass" | "drygrass";
const LOOSE_BY_ZONE: Record<string, Partial<Record<LooseKind, number>>> = {
  surf_line: { pebble: 40, clam: 14, limestone: 6, seastar: 2 },
  picnic_meadow: { pebble: 50, grass: 18, clam: 6 },
  tide_pools: { pebble: 34, limestone: 30, clam: 10, seastar: 3 },
  dunes: { pebble: 40, limestone: 24, drygrass: 14 },
  old_pier: { plank: 26, pebble: 30, clam: 8 },
  far_cape: { limestone: 45, pebble: 40 },
  default: { pebble: 50, limestone: 20, clam: 8 },
};
const LOOSE_SPRITES: Record<LooseKind, string[]> = {
  pebble: ["amb_pebble_grey", "amb_pebble_warm", "amb_pebble_sand", "amb_pebble_blue", "amb_pebble_striped", "amb_pebble_pink"],
  limestone: ["amb_rock_lime_1", "amb_rock_lime_2", "amb_rock_lime_3", "amb_rock_lime_4"],
  shell: ["amb_shell_scallop", "amb_shell_fan_pink"],
  clam: ["amb_shell_clam"],
  cowrie: ["amb_shell_cowrie"],
  whelk: ["amb_shell_whelk"],
  seastar: ["amb_shell_seastar"],
  driftwood: ["amb_driftwood_1", "amb_driftwood_2", "amb_driftwood_3"],
  plank: ["amb_plank_1", "amb_plank_blue", "amb_plank_grey"],
  brick: ["amb_brick_1", "amb_brick_2"],
  seaweed: ["amb_seaweed_olive", "amb_seaweed_green"],
  grass: ["amb_grass", "amb_grass_daisy", "amb_grass_pink"],
  drygrass: ["amb_grass_dead"],
};
const LOOSE_SIZE: Record<LooseKind, [number, number]> = {
  pebble: [6.5, 9], cowrie: [6, 7.4], shell: [7, 9], clam: [7, 9], whelk: [7.8, 9.6], seastar: [7.8, 9.4], limestone: [9, 11.5], brick: [8.4, 10],
  seaweed: [10.5, 13], driftwood: [12, 14.5], plank: [12, 14.5], grass: [10, 12.5], drygrass: [10, 12.5],
};
const LOOSE_TURN: Record<LooseKind, { turn: number; flip: boolean }> = {
  pebble: { turn: 0.35, flip: false }, limestone: { turn: 0.3, flip: false }, shell: { turn: 0.5, flip: false }, clam: { turn: 0.5, flip: false }, cowrie: { turn: 0.6, flip: false },
  whelk: { turn: 0.6, flip: false }, seastar: { turn: 0.6, flip: false }, brick: { turn: 0.4, flip: false },
  driftwood: { turn: Math.PI, flip: true }, plank: { turn: Math.PI, flip: true }, seaweed: { turn: Math.PI, flip: true },
  grass: { turn: 0.12, flip: true }, drygrass: { turn: 0.12, flip: true },
};
export const LOOSE_LOOK = {
  scale: 1,
  upright: { height: 0.8, sink: 0.1 },
};
const SHADOW_FORM: Record<LooseKind, { lie: number } | "stand" | null> = {
  pebble: { lie: 0.28 }, limestone: { lie: 0.4 }, brick: { lie: 0.38 }, whelk: { lie: 0.35 }, cowrie: { lie: 0.3 },
  driftwood: { lie: 0.17 }, shell: null, clam: null, seastar: null, seaweed: null, plank: null, grass: "stand", drygrass: "stand",
};

export interface ThingCaster {
  sp: Sprite | null;
  m: Mat;
  ax: number;
  ay: number;
  px: number;
  py: number;
  view: "stand" | "lie";
  h: number;
  r: number;
}

export interface ThingsLayer {
  image: Uint8ClampedArray;
  w: number;
  h: number;
  casters: ThingCaster[];
}

const CODED_SHADOW = 0.7;

export function paintThingShadows(layer: ThingsLayer, s: ShadowLook, tilt: number, scale: number): { data: Uint8ClampedArray; w: number; h: number } {
  const WW = Math.max(1, Math.ceil(layer.w * scale));
  const HH = Math.max(1, Math.ceil(layer.h * scale));
  const out = new Uint8ClampedArray(WW * HH * 4);
  const target = { out, WW, HH };
  const sk = skew(s, tilt);
  for (const c of layer.casters) {
    const px = c.px * scale;
    const py = c.py * scale;
    if (!c.sp) {
      softOval(target, px, py, c.r * scale, c.r * scale * 0.5, CODED_SHADOW);
      continue;
    }
    const m: Mat = [c.m[0] * scale, c.m[1] * scale, c.m[2] * scale, c.m[3] * scale];
    if (c.view === "stand") {
      stamp(target, c.sp, mul(sk, m), c.ax, c.ay, px, py, { tint: SHADOW_RGB });
      continue;
    }
    const o = lieOffset(s, tilt, c.h * scale);
    stamp(target, c.sp, m, c.ax, c.ay, px + o.x * 0.5, py + o.y * 0.5, { tint: SHADOW_RGB });
    stamp(target, c.sp, m, c.ax, c.ay, px + o.x, py + o.y, { tint: SHADOW_RGB });
  }
  return { data: out, w: WW, h: HH };
}

function softOval(t: { out: Uint8ClampedArray; WW: number; HH: number }, cx: number, cy: number, rx: number, ry: number, alpha: number) {
  if (rx <= 0 || ry <= 0) return;
  const { out, WW, HH } = t;
  for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(HH, Math.ceil(cy + ry)); y++) {
    for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(WW, Math.ceil(cx + rx)); x++) {
      const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
      if (d >= 1) continue;
      const a = alpha * (1 - d) * (1 - d);
      const o = (y * WW + x) * 4;
      const da = out[o + 3]! / 255;
      const na = a + da * (1 - a);
      out[o] = SHADOW_RGB[0];
      out[o + 1] = SHADOW_RGB[1];
      out[o + 2] = SHADOW_RGB[2];
      out[o + 3] = na * 255;
    }
  }
}

const LOOSE_RGB = {
  pebble: [[178, 170, 156], [156, 148, 136], [196, 190, 176], [138, 132, 124]] as RGB[],
  lime: [222, 214, 196] as RGB, limeLo: [184, 175, 156] as RGB, limeHi: [240, 235, 222] as RGB,
  shell: [[255, 240, 228], [246, 196, 196], [250, 220, 180]] as RGB[], shellRib: [214, 160, 150] as RGB,
  wood: [178, 156, 128] as RGB, woodLo: [140, 118, 92] as RGB, woodHi: [206, 188, 160] as RGB,
  plank: [170, 128, 86] as RGB, plankLo: [118, 82, 52] as RGB, nail: [70, 50, 34] as RGB,
  cowrie: [[238, 214, 176], [226, 190, 150], [246, 230, 206]] as RGB[], cowrieSpot: [168, 120, 84] as RGB, cowrieSlit: [120, 84, 60] as RGB,
  whelk: [[236, 206, 168], [222, 176, 140], [244, 226, 200]] as RGB[], whelkLine: [176, 128, 96] as RGB,
  brick: [186, 100, 72] as RGB, brickLo: [140, 70, 50] as RGB,
  weed: [[104, 130, 66], [80, 104, 52]] as RGB[],
};
const STAKES = { offset: 4, step: 13, radius: 1.25, rope: 0.32 };
const STAKE_RGB = { top: [205, 160, 108] as const, side: [150, 104, 62] as const, rope: [236, 222, 196] as const, ropeLo: [176, 150, 112] as const };

type RGB = readonly [number, number, number];

export interface AmbientEnv {
  free: Box;
  keepOut: Box[];
  seaSide: Side;
}

export function paintFlatSurroundings(
  W: number,
  H: number,
  scale: number,
  hole: Hole,
  seed: string,
  sandColor: string,
  mask?: Uint8Array,
  zone = "",
  border: FlatBorder = FLAT_BORDER,
  env?: AmbientEnv,
  scatter: { mult?: number; kinds?: Record<string, number> } = {},
): { ground: Uint8ClampedArray; things: ThingsLayer | null; water: WaterField | null; rocks: RockSpec[] } {
  const S = scale;
  const WW = W * S;
  const HH = H * S;
  const out = new Uint8ClampedArray(WW * HH * 4);
  const sand = flatMaterial("sand", W, H, `ambient|${seed}`, sandColor, S);
  const rng = createRng(`ambient-decor|${seed}`);
  const hs = (rng.next() * 1e9) >>> 0;
  const { dist, nearX, nearY } = nearestHole(W, H, (x, y) => {
    const hx = x - hole.x;
    const hy = y - hole.y;
    return hx >= 0 && hy >= 0 && hx < hole.w && hy < hole.h && (!mask || mask[hy * hole.w + hx] === 1);
  });
  const capped = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) capped[i] = Math.min(200, dist[i]!);
  const distAt = (x: number, y: number) => {
    const fx = Math.min(W - 1.001, Math.max(0, x - 0.5));
    const fy = Math.min(H - 1.001, Math.max(0, y - 0.5));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const i = y0 * W + x0;
    const a = capped[i]! + (capped[i + 1]! - capped[i]!) * tx;
    const b = capped[i + W]! + (capped[i + W + 1]! - capped[i + W]!) * tx;
    return a + (b - a) * ty - 0.5;
  };
  const water = env
    ? buildWater(zone, seed, { W, H, free: env.free, hole: { x0: hole.x, y0: hole.y, x1: hole.x + hole.w, y1: hole.y + hole.h }, keepOut: env.keepOut, seaSide: env.seaSide }, distAt)
    : null;
  const waterMat = water ? flatMaterial("water", W, H, `ambient-water|${seed}`, "#4ab5b0", S) : null;
  const waterClear = water ? (water.fill ? water.style.surf.runup * 1.35 + 3 : 4) : 0;
  const heapAt = (nx: number, ny: number) => HEAP_MIN + (HEAP_MAX - HEAP_MIN) * vnoise((nx + ny) / HEAP_PERIOD, (nx - ny) / HEAP_PERIOD, hs);
  const vignette = grid(W, H, (x, y) => vnoise(x / 18, y / 18, hs ^ 0x5151));
  const blocked = new Uint8Array(WW * HH);

  const stakes: [number, number][] = [];
  if (border === "stakes") {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const d = distAt(x + 0.5, y + 0.5);
        if (Math.abs(d - STAKES.offset) > 0.5) continue;
        if (stakes.some(([sx, sy]) => (sx - x) ** 2 + (sy - y) ** 2 < STAKES.step ** 2)) continue;
        stakes.push([x + 0.5, y + 0.5]);
      }
    }
  }

  for (let Y = 0; Y < HH; Y++) {
    const y = (Y + 0.5) / S;
    for (let X = 0; X < WW; X++) {
      const x = (X + 0.5) / S;
      const P = Y * WW + X;
      const d = distAt(x, y);
      const wob = (vignette(x, y) - 0.5) * 16;
      const f = Math.min(1, Math.max(0, (d + wob - VIGNETTE_FROM) / (VIGNETTE_TO - VIGNETTE_FROM)));
      let k = AMBIENT_K * (1 - VIGNETTE * f * f * (3 - 2 * f));
      let tint = AMBIENT_TINT;
      let lift = 0;
      let rgb: RGB | null = null;
      const np = Math.min(H - 1, Math.floor(y)) * W + Math.min(W - 1, Math.floor(x));
      const nx = nearX[np]!;
      const ny = nearY[np]!;
      const upLeft = y < ny || x < nx;

      if (d > 0 && border === "berm") {
        const h = heapAt(nx, ny);
        const lit = upLeft === (d > h * 0.5);
        if (d <= 1) k *= 0.7;
        else if (d < h) {
          k = lit ? 1 : 0.9;
          tint = 0.04;
          lift = lit ? 0.1 : 0;
          blocked[P] = 1;
        } else if (d < h + 0.8) {
          k *= 0.62;
          tint = 0.35;
          blocked[P] = 1;
        } else if (d < h + 2.5 && !upLeft) k *= 0.85;
      } else if (d > 0 && border === "loose") {
        // борт раскопа рисует само поле по своему неровному краю (FlatGround, FIELD_EDGE): здесь прямой линии нет
      } else if (d > 0 && border === "stakes") {
        if (d <= 1) k *= 0.72;
        else if (d < STAKES.offset - 0.6) {
          k = 0.98;
          tint = 0.08;
        }
        if (Math.abs(d - STAKES.offset) < STAKES.rope) {
          rgb = d < STAKES.offset ? STAKE_RGB.rope : STAKE_RGB.ropeLo;
          tint = 0;
          k = 1;
          blocked[P] = 1;
        }
      }

      const o = P * 4;
      const si = P * 3;
      for (let c = 0; c < 3; c++) {
        const base = rgb ? rgb[c]! : sand[si + c]!;
        const v = base * k * (1 - tint) + AMBIENT_TINT_COLOR[c]! * tint * k;
        out[o + c] = lift > 0 ? v + (255 - v) * lift : v;
      }
      out[o + 3] = 255;
      if (water) {
        const wv = water.at(x, y);
        const halo = water.fill ? SEA_WET : WET_HALO;
        if (wv > -halo && (water.fill || wv < 1.5)) {
          const t = Math.min(1, (wv + halo) / halo);
          const a = (water.fill ? SEA_WET_ALPHA : WET_ALPHA) * t * t * (3 - 2 * t);
          for (let c = 0; c < 3; c++) out[o + c] = out[o + c]! * (1 - a) + WET_RGB[c]! * a * k;
        }
        const wc = waterMat ? waterColor(water, wv, [waterMat[si]!, waterMat[si + 1]!, waterMat[si + 2]!], k) : null;
        if (wc) for (let c = 0; c < 3; c++) out[o + c] = out[o + c]! * (1 - wc.a) + wc.rgb[c]! * wc.a;
      }
    }
  }

  const over = new Uint8Array(0);
  for (const [sx, sy] of stakes) {
    disc(out, WW, HH, S, sx + 0.25, sy + 0.3, STAKES.radius, STAKE_RGB.side, over);
    disc(out, WW, HH, S, sx, sy, STAKES.radius * 0.8, STAKE_RGB.top, over);
  }

  let layer: ThingsLayer | null = null;
  const rocks: RockSpec[] = [];
  if (border === "loose") {
    const bump = fieldEdgeBump(seed);
    const edgeDist = (x: number, y: number) => distAt(x, y) - bump(x - hole.x, y - hole.y);
    const outer = outerMask(W, H, dist);
    const area = env?.free ?? { x0: 0, y0: 0, x1: W, y1: H };
    const keepOut = env?.keepOut ?? [];
    const mix = scatter.kinds ?? LOOSE_BY_ZONE[zone] ?? LOOSE_BY_ZONE.default!;
    const kinds = (Object.entries(mix) as [LooseKind, number][]).filter(([k]) => k in LOOSE_SPRITES);
    const total = kinds.length ? Math.max(0, Math.round(SCATTER.count * (scatter.mult ?? 1) * (ZONE_SCATTER[zone] ?? 1))) : 0;
    const things: Thing[] = [];
    for (let n = 0; n < total; n++) {
      let best: Thing | null = null;
      let bestGap = -1;
      for (let k = 0; k < SCATTER.tries; k++) {
        const x = area.x0 + rng.next() * (area.x1 - area.x0);
        const y = area.y0 + rng.next() * (area.y1 - area.y0);
        if (x < 0 || y < 0 || x >= W || y >= H || !outer[Math.floor(y) * W + Math.floor(x)] || edgeDist(x, y) < LOOSE.near || (water && water.at(x, y) > -waterClear)) continue;
        if (keepOut.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1)) continue;
        const t = planThing(rng.weighted(kinds, ([, wgt]) => wgt)[0], x, y, LOOSE.upright, rng);
        if (!footprint(t).every(([fx, fy]) => edgeDist(fx, fy) >= LOOSE.near * 0.6 && (!water || water.at(fx, fy) < -waterClear) && !keepOut.some((b) => fx > b.x0 && fx < b.x1 && fy > b.y0 && fy < b.y1))) continue;
        const gap = things.reduce((m, o) => Math.min(m, Math.hypot(o.x - x, o.y - y)), Infinity);
        if (gap > bestGap) {
          bestGap = gap;
          best = t;
        }
      }
      if (best) things.push(best);
    }
    if (water?.zone.rimRocks) for (const p of water.shore(rng, water.zone.rimRocks, 11)) things.push(planThing("limestone", p.x, p.y, LOOSE.upright, rng));
    things.sort((a, b) => a.y - b.y);
    const S2 = S * SCATTER.res;
    const W2 = W * S2;
    const H2 = H * S2;
    const baked: Thing[] = [];
    for (const t of things) {
      if (THROWABLE.includes(t.kind) && flatPixels(t.sprite)) rocks.push({ sprite: t.sprite, x: t.x, y: t.y, size: t.size, turn: t.turn });
      else baked.push(t);
    }
    layer = paintThings({ out: new Uint8ClampedArray(W2 * H2 * 4), WW: W2, HH: H2, S: S2, mask: new Uint8Array(W2 * H2) }, baked, rng);
  }

  const free = (x: number, y: number) => distAt(x, y) > (border === "loose" ? LOOSE.near + 1 : border === "stakes" ? STAKES.offset + 3 : HEAP_MAX + 4) && (!water || water.at(x, y) < -waterClear);
  for (let t = 0; t < TRAILS; t++) {
    let x = rng.int(0, W - 1);
    let y = rng.int(0, H - 1);
    let a = rng.next() * Math.PI * 2;
    for (let s = 0; s < 50; s++) {
      a += (rng.next() - 0.5) * 0.3;
      x += Math.cos(a) * 3;
      y += Math.sin(a) * 3;
      const px = -Math.sin(a) * 1.5;
      const py = Math.cos(a) * 1.5;
      if (!free(x, y)) continue;
      disc(out, WW, HH, S, x + px, y + py, 0.5, PRINT, blocked);
      disc(out, WW, HH, S, x - px, y - py, 0.5, PRINT, blocked);
    }
  }
  return { ground: out, things: layer, water, rocks };
}

function outerMask(W: number, H: number, dist: Float32Array): Uint8Array {
  const out = new Uint8Array(W * H);
  const stack: number[] = [];
  for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const i = stack.pop()!;
    if (out[i] || !(dist[i]! > 0)) continue;
    out[i] = 1;
    const x = i % W;
    const y = (i - x) / W;
    if (x > 0) stack.push(i - 1);
    if (x < W - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - W);
    if (y < H - 1) stack.push(i + W);
  }
  return out;
}

interface Paint {
  out: Uint8ClampedArray;
  WW: number;
  HH: number;
  S: number;
  mask?: Uint8Array;
  coded?: boolean;
  casters?: ThingCaster[];
}

function paintThings(p: Paint, things: Thing[], rng: Rng, before?: () => void): ThingsLayer {
  p.casters = [];
  before?.();
  for (const t of things) drawThing(p, t, rng);
  if (p.coded) inkOutline(p);
  return { image: p.out, w: p.WW, h: p.HH, casters: p.casters };
}

function poly(p: Paint, pts: [number, number][], c: RGB, alpha = 1) {
  const { out, WW, HH, S } = p;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  for (let Y = Math.max(0, Math.floor(minY * S)); Y <= Math.min(HH - 1, Math.ceil(maxY * S)); Y++) {
    const y = (Y + 0.5) / S;
    for (let X = Math.max(0, Math.floor(minX * S)); X <= Math.min(WW - 1, Math.ceil(maxX * S)); X++) {
      const x = (X + 0.5) / S;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i]!;
        const [xj, yj] = pts[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      if (!inside) continue;
      const o = (Y * WW + X) * 4;
      if (alpha === 1 && p.mask) p.mask[Y * WW + X] = 1;
      if (out[o + 3] === 0) {
        out[o] = c[0];
        out[o + 1] = c[1];
        out[o + 2] = c[2];
        out[o + 3] = Math.round(255 * alpha);
        continue;
      }
      for (let k = 0; k < 3; k++) out[o + k] = out[o + k]! * (1 - alpha) + c[k]! * alpha;
      if (alpha === 1) out[o + 3] = 255;
    }
  }
}

const THING_OUTLINE_WIDTH = 0.5;
function inkOutline(p: Paint) {
  const { out, WW, HH, S, mask } = p;
  const ol = GROUND_OUTLINE;
  if (!mask || ol.alpha <= 0) return;
  const R = THING_OUTLINE_WIDTH * S;
  const reach = Math.ceil(R + 0.5);
  const ink = new Float32Array(WW * HH);
  const isMask = (X: number, Y: number) => X >= 0 && Y >= 0 && X < WW && Y < HH && mask[Y * WW + X] === 1;
  for (let Y = 0; Y < HH; Y++) {
    for (let X = 0; X < WW; X++) {
      if (!mask[Y * WW + X] || (isMask(X - 1, Y) && isMask(X + 1, Y) && isMask(X, Y - 1) && isMask(X, Y + 1))) continue;
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const tx = X + dx;
          const ty = Y + dy;
          if (tx < 0 || ty < 0 || tx >= WW || ty >= HH || mask[ty * WW + tx]) continue;
          const d = Math.hypot(dx, dy);
          if (d > R + 0.5) continue;
          const a = ol.alpha * Math.max(0, 1 - Math.max(0, d - 0.5) / (R + 0.001));
          if (a > ink[ty * WW + tx]!) ink[ty * WW + tx] = a;
        }
      }
    }
  }
  for (let i = 0; i < WW * HH; i++) {
    const a = ink[i]!;
    if (a <= 0) continue;
    const o = i * 4;
    if (out[o + 3] === 0) {
      out[o] = ol.color[0];
      out[o + 1] = ol.color[1];
      out[o + 2] = ol.color[2];
      out[o + 3] = Math.round(255 * a);
    } else {
      for (let c = 0; c < 3; c++) out[o + c] = out[o + c]! * (1 - a) + ol.color[c]! * a;
    }
  }
}

function oval(cx: number, cy: number, rx: number, ry: number, angle = 0, n = 18): [number, number][] {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    const x = Math.cos(t) * rx;
    const y = Math.sin(t) * ry;
    return [cx + x * ca - y * sa, cy + x * sa + y * ca] as [number, number];
  });
}

function bar(cx: number, cy: number, len: number, th: number, angle: number): [number, number][] {
  const pts: [number, number][] = [];
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  for (const end of [1, -1]) {
    for (let i = 0; i <= 6; i++) {
      const t = -Math.PI / 2 + (i / 6) * Math.PI;
      const x = end * (len / 2 + Math.cos(t) * th * 0.5);
      const y = end * Math.sin(t) * th * 0.5;
      pts.push([cx + x * ca - y * sa, cy + x * sa + y * ca]);
    }
  }
  return pts;
}

const shift = (pts: [number, number][], dx: number, dy: number) => pts.map(([x, y]) => [x + dx, y + dy] as [number, number]);
const shade = (c: RGB, k: number): RGB => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];

interface Thing {
  kind: LooseKind;
  sprite: string;
  x: number;
  y: number;
  size: number;
  turn: number;
  flip: boolean;
  r: number;
  angle: number;
  upright: boolean;
  up: number;
  tilt: number;
}

const CODE_KIND: Record<LooseKind, LooseKind> = {
  pebble: "pebble", limestone: "limestone", shell: "shell", clam: "shell", cowrie: "cowrie", whelk: "whelk", seastar: "shell", driftwood: "driftwood",
  plank: "plank", brick: "brick", seaweed: "seaweed", grass: "seaweed", drygrass: "seaweed",
};
const EXTENT: Partial<Record<LooseKind, number>> = { pebble: 1.4, limestone: 1.35, shell: 1.15, driftwood: 1.95, plank: 2, cowrie: 1, whelk: 1.35, brick: 1.05, seaweed: 1.7 };

function planThing(kind: LooseKind, x: number, y: number, uprightChance: number, rng: Rng): Thing {
  const [s0, s1] = LOOSE_SIZE[kind];
  const size = (s0 + rng.next() * (s1 - s0)) * LOOSE_LOOK.scale;
  const look = LOOSE_TURN[kind];
  const turn = (rng.next() * 2 - 1) * look.turn;
  const flip = look.flip && rng.next() < 0.5;
  const sprite = rng.pick(LOOSE_SPRITES[kind]);
  const angle = rng.next() * Math.PI;
  const upright = (kind === "plank" || kind === "driftwood") && rng.next() < uprightChance;
  const up = size * LOOSE_LOOK.upright.height * (1 - LOOSE_LOOK.upright.sink);
  const r = size / (2 * (EXTENT[CODE_KIND[kind]] ?? 1.3));
  return { kind, sprite, x, y, size, turn, flip, r, angle, upright, up, tilt: (rng.next() - 0.5) * 0.4 };
}

function thingSprite(t: Thing): Sprite | undefined {
  for (const name of [t.sprite, ...LOOSE_SPRITES[t.kind]]) {
    const px = flatPixels(name);
    if (px) return prepareSprite(px);
  }
  return undefined;
}

interface Placed {
  sp: Sprite;
  m: Mat;
  ax: number;
  ay: number;
  px: number;
  py: number;
}

const standing = (kind: LooseKind) => kind === "grass" || kind === "drygrass";

function placeThing(t: Thing, sp: Sprite, S: number): Placed {
  const k = (t.size * S) / Math.max(sp.w, sp.h);
  if (t.upright) {
    const hk = k * LOOSE_LOOK.upright.height;
    const upDir = -Math.PI / 2 + t.tilt;
    const m = rotScale(upDir - sp.axis + (t.flip ? Math.PI : 0), hk);
    const half = (sp.len * hk) / 2 - sp.len * hk * LOOSE_LOOK.upright.sink;
    return { sp, m, ax: sp.cx, ay: sp.cy, px: t.x * S + Math.cos(upDir) * half, py: t.y * S + Math.sin(upDir) * half };
  }
  const m = rotScale(t.turn, k, t.flip);
  if (standing(t.kind)) return { sp, m, ax: sp.cx, ay: sp.bottom - sp.h * 0.08, px: t.x * S, py: t.y * S };
  return { sp, m, ax: sp.cx, ay: sp.cy, px: t.x * S, py: t.y * S };
}

function footprint(t: Thing, onlyBase = false): [number, number][] {
  const sp = thingSprite(t);
  if (sp && (!t.upright || !onlyBase)) {
    const { m, ax, ay, px, py } = placeThing(t, sp, 1);
    return [[t.x, t.y], ...sp.hull.map(([u, v]) => [px + m[0] * (u - ax) + m[1] * (v - ay), py + m[2] * (u - ax) + m[3] * (v - ay)] as [number, number])];
  }
  const R = t.upright ? (sp ? (sp.wid / Math.max(sp.w, sp.h)) * t.size * 0.5 : t.r * 0.6) : t.r * (EXTENT[CODE_KIND[t.kind]] ?? 1.3);
  const pts: [number, number][] = [[t.x, t.y]];
  for (let k = 0; k < 8; k++) pts.push([t.x + Math.cos((k / 8) * Math.PI * 2) * R, t.y + Math.sin((k / 8) * Math.PI * 2) * R]);
  if (t.upright && !onlyBase) pts.push([t.x + Math.sin(t.tilt) * t.up, t.y - Math.cos(t.tilt) * t.up]);
  return pts;
}

function drawThing(p: Paint, t: Thing, rng: Rng) {
  const sp = thingSprite(t);
  const form = SHADOW_FORM[t.kind];
  if (!sp) {
    if (form && !t.upright) p.casters?.push({ sp: null, m: [1, 0, 0, 1], ax: 0, ay: 0, px: t.x * p.S, py: t.y * p.S, view: "lie", h: 0, r: t.r * p.S * 1.1 });
    p.coded = true;
    if (t.upright) uprightThing(p, t);
    else looseThing(p, CODE_KIND[t.kind], t.x, t.y, rng, t.r, t.angle);
    return;
  }
  const { S } = p;
  const pl = placeThing(t, sp, S);
  if (t.upright) {
    const u = LOOSE_LOOK.upright;
    stamp(p, sp, pl.m, pl.ax, pl.ay, pl.px, pl.py);
    const th = (sp.wid / Math.max(sp.w, sp.h)) * t.size * u.height;
    poly(p, oval(t.x + th * 0.05, t.y, th * 0.6, th * 0.24), BASE_SAND, 0.9);
    const det = pl.m[0] * pl.m[3] - pl.m[1] * pl.m[2];
    const bx = t.x * S - pl.px;
    const by = t.y * S - pl.py;
    const au = pl.ax + (pl.m[3] * bx - pl.m[1] * by) / det;
    const av = pl.ay + (-pl.m[2] * bx + pl.m[0] * by) / det;
    p.casters?.push({ sp, m: pl.m, ax: au, ay: av, px: t.x * S, py: t.y * S, view: "stand", h: 0, r: 0 });
    return;
  }
  stamp(p, sp, pl.m, pl.ax, pl.ay, pl.px, pl.py);
  if (form === "stand") p.casters?.push({ sp, m: pl.m, ax: pl.ax, ay: pl.ay, px: pl.px, py: pl.py, view: "stand", h: 0, r: 0 });
  else if (form) p.casters?.push({ sp, m: pl.m, ax: pl.ax, ay: pl.ay, px: pl.px, py: pl.py, view: "lie", h: form.lie * t.size * S, r: 0 });
}

const BASE_SAND: RGB = [232, 204, 150];

function uprightThing(p: Paint, t: Thing) {
  const { x, y, up, tilt } = t;
  const plank = t.kind === "plank";
  const th = t.r * (plank ? 1 : 0.8);
  const main = plank ? LOOSE_RGB.plank : LOOSE_RGB.wood;
  const tx = x + Math.sin(tilt) * up;
  const ty = y - Math.cos(tilt) * up;
  p.casters?.push({ sp: null, m: [1, 0, 0, 1], ax: 0, ay: 0, px: x * p.S, py: y * p.S, view: "stand", h: 0, r: th * p.S * 0.9 });
  poly(p, [[x - th / 2, y], [x + th / 2, y], [tx + th / 2, ty], [tx - th / 2, ty]], main);
  poly(p, [[x + th * 0.15, y], [x + th / 2, y], [tx + th / 2, ty], [tx + th * 0.15, ty]], shade(main, 0.78));
  poly(p, oval(tx, ty, th / 2, th * 0.28), plank ? shade(main, 1.25) : LOOSE_RGB.woodHi);
  if (plank) poly(p, oval(x + (tx - x) * 0.7 - th * 0.12, y + (ty - y) * 0.7, th * 0.13, th * 0.13), LOOSE_RGB.nail);
  poly(p, oval(x + th * 0.05, y, th * 0.85, th * 0.32), BASE_SAND, 0.9);
}

function looseThing(p: Paint, kind: LooseKind, x: number, y: number, rng: Rng, r: number, angle: number) {
  switch (kind) {
    case "pebble": {
      const c = rng.pick(LOOSE_RGB.pebble);
      const body = oval(x, y, r * (1 + rng.next() * 0.4), r * 0.8, angle * 0.4);
      poly(p, body, c);
      poly(p, oval(x - r * 0.25, y - r * 0.25, r * 0.55, r * 0.3, angle * 0.4), shade(c, 1.14));
      break;
    }
    case "limestone": {
      const n = 5 + rng.int(0, 2);
      const body = Array.from({ length: n }, (_, i) => {
        const t = (i / n) * Math.PI * 2 + angle;
        const rr = r * (0.75 + rng.next() * 0.45);
        return [x + Math.cos(t) * rr * 1.15, y + Math.sin(t) * rr * 0.85] as [number, number];
      });
      poly(p, body, LOOSE_RGB.limeLo);
      poly(p, body.map(([bx, by]) => [x + (bx - x) * 0.72 - r * 0.12, y + (by - y) * 0.72 - r * 0.2] as [number, number]), LOOSE_RGB.lime);
      poly(p, oval(x - r * 0.35, y - r * 0.4, r * 0.35, r * 0.18, angle), LOOSE_RGB.limeHi);
      break;
    }
    case "shell": {
      const c = rng.pick(LOOSE_RGB.shell);
      const rr = r * 0.95;
      const turn = rng.next() * Math.PI * 2;
      const rot = (pts: [number, number][]) => pts.map(([px, py]) => {
        const dx = px - x;
        const dy = py - y;
        return [x + dx * Math.cos(turn) - dy * Math.sin(turn), y + dx * Math.sin(turn) + dy * Math.cos(turn)] as [number, number];
      });
      const fan: [number, number][] = [[x, y + rr * 0.9]];
      for (let i = 0; i <= 10; i++) {
        const t = Math.PI + (i / 10) * Math.PI;
        fan.push([x + Math.cos(t) * rr * 1.1, y + Math.sin(t) * rr * 0.95 + rr * 0.15]);
      }
      poly(p, rot(fan), c);
      for (const t of [-0.55, -0.18, 0.18, 0.55]) poly(p, rot(bar(x + Math.sin(t) * rr * 0.45, y - rr * 0.15 + rr * 0.3 * Math.abs(t), rr * 1.1, rr * 0.14, Math.PI / 2 + t)), LOOSE_RGB.shellRib);
      poly(p, rot(bar(x, y + rr * 0.85, rr * 0.7, rr * 0.3, 0)), shade(c, 0.9));
      break;
    }
    case "driftwood": {
      const body = bar(x, y, r * 3.2, r * 0.75, angle);
      poly(p, body, LOOSE_RGB.wood);
      poly(p, bar(x - Math.sin(angle) * r * 0.12, y - Math.cos(angle) * r * 0.12, r * 2.6, r * 0.22, angle), LOOSE_RGB.woodHi);
      poly(p, oval(x + Math.cos(angle) * r * 0.6, y + Math.sin(angle) * r * 0.6, r * 0.18, r * 0.14, angle), LOOSE_RGB.woodLo);
      break;
    }
    case "plank": {
      const len = r * 3.4;
      const th = r * 1.15;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const corner = (u: number, v: number) => [x + u * ca - v * sa, y + u * sa + v * ca] as [number, number];
      const body = [corner(-len / 2, -th / 2), corner(len / 2, -th / 2 + th * 0.2), corner(len / 2 - th * 0.3, th / 2), corner(-len / 2, th / 2)];
      poly(p, body, LOOSE_RGB.plank);
      poly(p, bar(x + sa * th * 0.1, y - ca * th * 0.1, len * 0.8, th * 0.12, angle), LOOSE_RGB.plankLo);
      const [nx, ny] = corner(-len * 0.35, 0);
      poly(p, oval(nx, ny, th * 0.12, th * 0.12), LOOSE_RGB.nail);
      break;
    }
    case "cowrie": {
      const c = rng.pick(LOOSE_RGB.cowrie);
      const a = rng.next() * Math.PI;
      const body = oval(x, y, r * 1.05, r * 0.72, a);
      poly(p, body, c);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let k = 0; k < 4; k++) {
        const u = (rng.next() - 0.5) * r * 1.2;
        const v = -(0.15 + rng.next() * 0.3) * r;
        poly(p, oval(x + u * ca - v * sa, y + u * sa + v * ca, r * 0.1, r * 0.1), LOOSE_RGB.cowrieSpot);
      }
      poly(p, bar(x + sa * r * 0.18, y - ca * r * 0.18, r * 1.3, r * 0.12, a), LOOSE_RGB.cowrieSlit);
      poly(p, oval(x - sa * r * 0.35 - ca * r * 0.3, y + ca * r * 0.35 - sa * r * 0.3, r * 0.35, r * 0.13, a), shade(c, 1.12));
      break;
    }
    case "whelk": {
      const c = rng.pick(LOOSE_RGB.whelk);
      const a = rng.next() * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const at = (u: number, v: number) => [x + u * ca - v * sa, y + u * sa + v * ca] as [number, number];
      const L = r * 1.5;
      const body: [number, number][] = [at(-L, 0)];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        body.push(at(-L + t * L * 1.6, -(0.15 + t * 0.55) * r));
      }
      for (let i = 0; i <= 8; i++) body.push(at(L * 0.6 + Math.cos(Math.PI / 2 - (i / 8) * Math.PI) * r * 0.55, -Math.sin(Math.PI / 2 - (i / 8) * Math.PI) * r * 0.7));
      for (let i = 8; i >= 0; i--) {
        const t = i / 8;
        body.push(at(-L + t * L * 1.6, (0.15 + t * 0.55) * r));
      }
      poly(p, body, c);
      for (const t of [0.18, 0.38, 0.6]) poly(p, bar(...at(-L + t * L * 1.6, 0), (0.25 + t * 0.9) * r, r * 0.11, a + Math.PI / 2 - 0.35), LOOSE_RGB.whelkLine);
      poly(p, oval(...at(L * 0.75, r * 0.12), r * 0.42, r * 0.3, a), shade(c, 1.15));
      break;
    }
    case "brick": {
      const body = bar(x, y, r * 1.6, r * 1.1, angle);
      poly(p, body, LOOSE_RGB.brickLo);
      poly(p, shift(bar(x, y, r * 1.4, r * 0.8, angle), -r * 0.1, -r * 0.15), LOOSE_RGB.brick);
      break;
    }
    case "seaweed": {
      for (let k = 0; k < 3; k++) {
        const a = angle + (k - 1) * 0.5;
        poly(p, bar(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7, r * 1.8, r * 0.35, a), LOOSE_RGB.weed[k % 2]!);
      }
      break;
    }
  }
}


function grid(w: number, h: number, f: (x: number, y: number) => number): (x: number, y: number) => number {
  const gw = w + 1;
  const values = new Float32Array(gw * (h + 1));
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) values[y * gw + x] = f(x, y);
  return (x, y) => {
    const fx = Math.min(w - 1e-6, Math.max(0, x));
    const fy = Math.min(h - 1e-6, Math.max(0, y));
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const i = y0 * gw + x0;
    const a = values[i]! + (values[i + 1]! - values[i]!) * tx;
    const b = values[i + gw]! + (values[i + gw + 1]! - values[i + gw]!) * tx;
    return a + (b - a) * ty;
  };
}

function disc(out: Uint8ClampedArray, WW: number, HH: number, S: number, cx: number, cy: number, r: number, c: RGB, blocked: Uint8Array, alpha = 1) {
  ellipse(out, WW, HH, S, cx, cy, r, r, c, blocked, alpha);
}

function ellipse(out: Uint8ClampedArray, WW: number, HH: number, S: number, cx: number, cy: number, rx: number, ry: number, c: RGB, blocked: Uint8Array, alpha = 1) {
  for (let Y = Math.floor((cy - ry) * S); Y <= Math.ceil((cy + ry) * S); Y++) {
    for (let X = Math.floor((cx - rx) * S); X <= Math.ceil((cx + rx) * S); X++) {
      if (X < 0 || Y < 0 || X >= WW || Y >= HH) continue;
      const dx = ((X + 0.5) / S - cx) / rx;
      const dy = ((Y + 0.5) / S - cy) / ry;
      if (dx * dx + dy * dy > 1) continue;
      const P = Y * WW + X;
      if (blocked[P] && alpha === 1) continue;
      const o = P * 4;
      for (let k = 0; k < 3; k++) out[o + k] = out[o + k]! * (1 - alpha) + c[k]! * alpha;
    }
  }
}
