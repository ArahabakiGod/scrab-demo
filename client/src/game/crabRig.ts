import type { CrabAppearance } from "@scrab/shared/appearance";
import { CRAB_FRAME } from "./crabFrame";
import { GOLD_TONES, isNative, paintMap, recolor, tonesOf, type PaintGroup } from "./crabPaint";
import type { ShadowSpec } from "./castShadow";
import { RINGS, STARS, renderCrabAccessories, type WornItem } from "./crabAppearance";
import { anims as rigAnims, parts as rigParts } from "../../tools/crab-rig/projects/crab_rig_34.json";

export const CRAB_MOTION = { leg: 9, fold: 7, claw: 2.5, eye: 1, pack: 1.2, gesture: 16, fps: 24 };
const SUPERSAMPLE = 1.25;
export const SPRITE = { w: 420, h: 270 };
const K = CRAB_FRAME.width / SPRITE.w;

export type CrabGesture = "plant" | "reach" | "dance" | "clap" | "shake" | "sink" | "hop";
export interface CrabClipPose { name: string; time: number; weight: number }
export interface CrabPose { phase: number; amount: number; gesture?: CrabGesture; progress?: number; clip?: CrabClipPose; mirror?: boolean }

type Prop = "x" | "y" | "rot" | "sx" | "sy";
interface Clip { dur: number; loop: boolean; interp: "cubic" | "linear" | "step"; tracks: Record<string, Partial<Record<Prop, { t: number; v: number }[]>>> }
const CLIPS = rigAnims as unknown as Record<string, Clip>;
export const clipLength = (name: string): number | null => CLIPS[name]?.dur ?? null;

interface RigPart { id: string; parent: string | null; x: number; y: number; rot: number; sx: number; sy: number; px: number; py: number; z: number; visible: boolean }
const PROJECT = { parts: rigParts as unknown as RigPart[] };
const IMAGE_URLS = import.meta.glob("../../tools/crab-rig/parts/34/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const urlOf = (id: string) => Object.entries(IMAGE_URLS).find(([path]) => path.endsWith(`/${id}.png`))?.[1];

function groupOf(id: string): PaintGroup | null {
  if (id === "shell") return "shell";
  if (id === "backpack") return "pack";
  if (id.startsWith("leg_")) return "legs";
  if (id.startsWith("claw_")) return "claws";
  return null;
}

type Mat = readonly [number, number, number, number, number, number];
const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];
const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const invert = (m: Mat): Mat => {
  const det = m[0] * m[3] - m[1] * m[2];
  const a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
};
const D2R = Math.PI / 180;
const localOf = (x: number, y: number, rot: number, sx: number, sy: number): Mat => {
  const c = Math.cos(rot * D2R), s = Math.sin(rot * D2R);
  return [c * sx, s * sx, -s * sy, c * sy, x, y];
};
const BASE: Mat = [K, 0, 0, K, 0, CRAB_FRAME.top];
const MIRROR: Mat = [-1, 0, 0, 1, CRAB_FRAME.width, 0];

function sample(keys: { t: number; v: number }[], t: number, clip: Clip, fallback: number): number {
  const n = keys.length;
  if (!n) return fallback;
  if (n === 1) return keys[0]!.v;
  const { dur, loop } = clip;
  if (loop) t = ((t % dur) + dur) % dur;
  let i = -1;
  for (let k = 0; k < n; k++) { if (keys[k]!.t <= t) i = k; else break; }
  const key = (idx: number) => {
    if (!loop) return keys[Math.min(n - 1, Math.max(0, idx))]!;
    const w = Math.floor(idx / n), m = ((idx % n) + n) % n;
    return { t: keys[m]!.t + w * dur, v: keys[m]!.v };
  };
  if (!loop) { if (i < 0) return keys[0]!.v; if (i === n - 1) return keys[n - 1]!.v; }
  const a = key(i), b = key(i + 1), dt = b.t - a.t, u = dt > 1e-9 ? (t - a.t) / dt : 0;
  if (clip.interp === "step") return a.v;
  if (clip.interp === "linear") return a.v + (b.v - a.v) * u;
  const p0 = key(i - 1), p3 = key(i + 2);
  const slope = (p: { t: number; v: number }, r: { t: number; v: number }) => (r.t - p.t > 1e-9 ? (r.v - p.v) / (r.t - p.t) : 0);
  const m1 = slope(p0, b), m2 = slope(a, p3), u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a.v + (u3 - 2 * u2 + u) * dt * m1 + (-2 * u3 + 3 * u2) * b.v + (u3 - u2) * dt * m2;
}

interface Delta { x: number; y: number; rot: number; sx: number; sy: number }
const delta = (): Delta => ({ x: 0, y: 0, rot: 0, sx: 1, sy: 1 });
const LEG_PHASE: Record<string, number> = { l1: 0, l2: Math.PI, l3: 0, r1: Math.PI, r2: 0, r3: Math.PI };
const LIFT_SIGN: Record<string, number> = { l: 1, r: -1 };
const SIDE: Record<string, number> = { l: -1, r: 1 };

type Source = HTMLCanvasElement;
interface Loaded { source: Source; w: number; h: number }
const loadImage = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(`Crab part: ${url}`));
  img.src = url;
});

function restScales(): Record<string, number> {
  const byId = new Map(PROJECT.parts.map((p) => [p.id, p]));
  const world = new Map<string, Mat>();
  const get = (id: string): Mat => {
    const cached = world.get(id);
    if (cached) return cached;
    const p = byId.get(id)!;
    const m = mul(p.parent && byId.has(p.parent) ? get(p.parent) : IDENTITY, localOf(p.x, p.y, p.rot, p.sx, p.sy));
    world.set(id, m);
    return m;
  };
  return Object.fromEntries(PROJECT.parts.map((p) => { const m = get(p.id); return [p.id, K * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))]; }));
}

function reduce(img: HTMLImageElement, scale: number): Source {
  const targetW = Math.max(2, Math.round(img.width * scale * SUPERSAMPLE));
  const shrink = (from: CanvasImageSource, w: number, h: number): Source => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(from, 0, 0, w, h);
    return c;
  };
  let current: Source | null = null, w = img.width, h = img.height;
  while (w / 2 > targetW) {
    w = Math.round(w / 2); h = Math.round(h / 2);
    current = shrink(current ?? img, w, h);
  }
  const finalW = Math.min(img.width, targetW);
  return shrink(current ?? img, finalW, Math.max(2, Math.round(img.height * finalW / img.width)));
}

let reducedPromise: Promise<Record<string, Loaded>> | null = null;
function reducedParts(): Promise<Record<string, Loaded>> {
  reducedPromise ??= (async () => {
    const scales = restScales();
    const entries = await Promise.all(PROJECT.parts.map(async (p) => {
      const url = urlOf(p.id);
      if (!url) throw new Error(`Crab part without art: ${p.id}`);
      const img = await loadImage(url);
      return [p.id, { source: reduce(img, scales[p.id]!), w: img.width, h: img.height }] as const;
    }));
    return Object.fromEntries(entries);
  })().catch((error) => { reducedPromise = null; throw error; });
  return reducedPromise;
}

const painted = new Map<string, Source>();
function paintedPart(id: string, loaded: Loaded, appearance: CrabAppearance): Source {
  const source = loaded.source, group = groupOf(id);
  if (!group) return source;
  const gold = group === "claws" && appearance.claws === "cos_golden_claws";
  const colorId = appearance.colors[group];
  if (!gold && isNative(group, colorId)) return source;
  const key = `${id}|${gold ? "gold" : colorId}`;
  let out = painted.get(key);
  if (!out) {
    out = recolor(source, paintMap(group, gold ? GOLD_TONES : tonesOf(colorId)));
    painted.set(key, out);
  }
  return out;
}

const frameCanvas = () => {
  const c = document.createElement("canvas");
  c.width = CRAB_FRAME.width; c.height = CRAB_FRAME.height;
  return c;
};
const REST_POSE: CrabPose = { phase: 0, amount: 0 };

export const CRAB_FOOT = { rx: 0.03, ry: 0.02 };
const LEG_TIPS = ["l1", "l2", "l3", "r1", "r2", "r3"].map((leg) => `leg_${leg}_lower`);

export class CrabRig {
  readonly output = frameCanvas();
  private ctx = this.output.getContext("2d")!;
  private order: RigPart[];
  private byId: Map<string, RigPart>;
  private rest: Map<string, Mat>;
  private lastWorld: Map<string, Mat>;

  private constructor(private images: Record<string, Source>, private sizes: Record<string, Loaded>, private accessories: WornItem[], private appearance: CrabAppearance) {
    this.order = PROJECT.parts.filter((p) => p.visible).sort((a, b) => a.z - b.z);
    this.byId = new Map(PROJECT.parts.map((p) => [p.id, p]));
    this.rest = this.worlds({});
    this.lastWorld = this.rest;
    this.draw(REST_POSE);
  }

  static async create(appearance: CrabAppearance): Promise<CrabRig> {
    const reduced = await reducedParts();
    const images: Record<string, Source> = {};
    for (const p of PROJECT.parts) images[p.id] = paintedPart(p.id, reduced[p.id]!, appearance);
    const accessories = await renderCrabAccessories(appearance, SPRITE.h / SPRITE.w);
    return new CrabRig(images, reduced, accessories, appearance);
  }

  private tips: [number, number][] | null = null;

  private legTips(): [number, number][] {
    if (this.tips) return this.tips;
    const out: [number, number][] = [];
    for (const id of LEG_TIPS) {
      const part = this.byId.get(id), size = this.sizes[id], img = this.images[id];
      if (!part || !size || !img) continue;
      const ctx = img.getContext("2d")!;
      const data = ctx.getImageData(0, 0, img.width, img.height).data;
      const kx = img.width / size.w, ky = img.height / size.h;
      let best = -1, bx = part.px, by = part.py;
      for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        if (data[(y * img.width + x) * 4 + 3]! < 80) continue;
        const d = Math.hypot(x / kx - part.px, y / ky - part.py);
        if (d > best) { best = d; bx = x / kx; by = y / ky; }
      }
      const pt = this.pointIn(this.rest, id, bx, by);
      if (pt) out.push([K * pt[0], CRAB_FRAME.top + K * pt[1]]);
    }
    return (this.tips = out);
  }

  shadowSpec(mirror: boolean): ShadowSpec {
    const tips = this.legTips();
    const n = Math.max(1, tips.length);
    const W = CRAB_FRAME.width, H = CRAB_FRAME.height;
    const u = (x: number) => (mirror ? W - x : x) / W;
    const feet = tips.map(([x, y]) => [u(x), y / H, CRAB_FOOT.rx, CRAB_FOOT.ry] as [number, number, number, number]);
    const px = tips.reduce((a, t) => a + t[0], 0) / n, py = tips.reduce((a, t) => a + t[1], 0) / n;
    return { view: "stand", pivot: [u(px), py / H], foot: feet[0], feet };
  }

  private worlds(deltas: Record<string, Delta>): Map<string, Mat> {
    const world = new Map<string, Mat>();
    const get = (id: string): Mat => {
      const cached = world.get(id);
      if (cached) return cached;
      const p = this.byId.get(id)!;
      const d = deltas[id];
      const m = mul(p.parent && this.byId.has(p.parent) ? get(p.parent) : IDENTITY,
        d ? localOf(p.x + d.x, p.y + d.y, p.rot + d.rot, p.sx * d.sx, p.sy * d.sy) : localOf(p.x, p.y, p.rot, p.sx, p.sy));
      world.set(id, m);
      return m;
    };
    for (const p of PROJECT.parts) get(p.id);
    return world;
  }

  private local(part: string, dx: number, dy: number): { x: number; y: number } {
    const p = this.byId.get(part)!;
    const parent = p.parent ? this.rest.get(p.parent) : undefined;
    if (!parent) return { x: dx, y: dy };
    const m = invert(parent);
    return { x: m[0] * dx + m[2] * dy, y: m[1] * dx + m[3] * dy };
  }

  private deltas(pose: CrabPose, tuning: typeof CRAB_MOTION): Record<string, Delta> {
    const out: Record<string, Delta> = {};
    const at = (id: string) => (out[id] ??= delta());
    const p = pose.progress ?? 0, gesture = pose.gesture;
    const clip = pose.clip;
    const envelope = gesture ? Math.sin(Math.PI * p) ** 2 : 0;
    const a = pose.amount;
    if (a > .001) {
      for (const [leg, phase] of Object.entries(LEG_PHASE)) {
        const wave = Math.sin(pose.phase + phase), lift = Math.max(0, wave), sign = LIFT_SIGN[leg[0]!]!;
        at(`leg_${leg}_upper`).rot += sign * tuning.leg * lift * a;
        at(`leg_${leg}_lower`).rot += -sign * tuning.fold * lift * a;
      }
      for (const side of ["l", "r"]) {
        const phase = side === "l" ? 0 : Math.PI;
        at(`claw_${side}_arm`).rot += Math.sin(pose.phase - .5 + phase) * tuning.claw * a;
        at(`eye_${side}`).rot += Math.sin(pose.phase - .8) * tuning.eye * a;
      }
      at("backpack").rot += Math.sin(pose.phase - 1.2) * tuning.pack * a;
    }
    if (gesture) {
      for (const s of ["l", "r"]) {
        const side = SIDE[s]!, arm = at(`claw_${s}_arm`), eye = at(`eye_${s}`);
        if (gesture === "clap") {
          arm.rot += side * envelope * 9;
          const move = this.local(`claw_${s}_arm`, -side * envelope * (3 + 3 * Math.sin(p * Math.PI * 6)), 0);
          arm.x += move.x; arm.y += move.y;
        }
        if (gesture === "plant" || gesture === "reach") arm.rot -= side * envelope * tuning.gesture;
        if (gesture === "dance" || gesture === "hop") arm.rot -= side * envelope * 10;
        if (gesture === "sink") arm.rot += side * envelope * 7;
        const lift = gesture === "sink" ? envelope * 5 : gesture === "hop" ? -envelope * 3 : 0;
        if (lift) { const move = this.local(`eye_${s}`, 0, lift); eye.x += move.x; eye.y += move.y; }
        if (gesture === "shake") eye.rot += Math.sin(p * Math.PI * 6) * envelope * 4;
      }
    }
    const track = clip && CLIPS[clip.name];
    if (clip && track && clip.weight > 0) {
      for (const [id, tracks] of Object.entries(track.tracks)) {
        if (!this.byId.has(id)) continue;
        const d = at(id), w = clip.weight;
        d.x += w * sample(tracks.x ?? [], clip.time, track, 0);
        d.y += w * sample(tracks.y ?? [], clip.time, track, 0);
        d.rot += w * sample(tracks.rot ?? [], clip.time, track, 0);
        d.sx *= 1 + w * (sample(tracks.sx ?? [], clip.time, track, 1) - 1);
        d.sy *= 1 + w * (sample(tracks.sy ?? [], clip.time, track, 1) - 1);
      }
    }
    return out;
  }

  draw(pose: CrabPose, tuning = CRAB_MOTION): HTMLCanvasElement {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.output.width, this.output.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const world = this.worlds(this.deltas(pose, tuning));
    this.lastWorld = world;
    const mirror = !!pose.mirror;
    const base = mirror ? mul(MIRROR, BASE) : BASE;
    for (const p of this.order) {
      const img = this.images[p.id], size = this.sizes[p.id];
      if (!img || !size) continue;
      const m = mul(base, world.get(p.id)!);
      ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      ctx.drawImage(img, -p.px, -p.py, size.w, size.h);
    }
    this.drawExtras(world, mirror);
    return this.output;
  }

  partPoint(id: string, ix: number, iy: number): [number, number] | null {
    return this.pointIn(this.lastWorld, id, ix, iy);
  }

  pointAt(pose: CrabPose, id: string, ix: number, iy: number, tuning = CRAB_MOTION): [number, number] | null {
    return this.pointIn(this.worlds(this.deltas(pose, tuning)), id, ix, iy);
  }

  private pointIn(world: Map<string, Mat>, id: string, ix: number, iy: number): [number, number] | null {
    const m = world.get(id), p = this.byId.get(id);
    if (!m || !p) return null;
    const x = ix - p.px, y = iy - p.py;
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  private drawExtras(world: Map<string, Mat>, mirror: boolean) {
    const ctx = this.ctx;
    const follow = (id: string): Mat => {
      const moved = mul(BASE, mul(mul(world.get(id)!, invert(this.rest.get(id)!)), invert(BASE)));
      return mirror ? mul(MIRROR, moved) : moved;
    };
    const bodyHeight = CRAB_FRAME.width * SPRITE.h / SPRITE.w;
    if (this.appearance.shell === "cos_shell_paint_stars") {
      const m = follow("shell");
      ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      for (const [x, y, size] of STARS) {
        const px = Math.round(x * CRAB_FRAME.width), py = Math.round(CRAB_FRAME.top + y * bodyHeight);
        ctx.fillStyle = "#815da2"; ctx.fillRect(px - size - 2, py - 3, size * 2 + 4, 6); ctx.fillRect(px - 3, py - size - 2, 6, size * 2 + 4);
        ctx.fillStyle = "#fff0ad"; ctx.fillRect(px - size, py - 1, size * 2, 2); ctx.fillRect(px - 1, py - size, 2, size * 2);
      }
    }
    if (this.appearance.claws === "cos_claw_rings") {
      RINGS.forEach(([x, y, turn], i) => {
        const m = follow(i === 0 ? "claw_l_arm" : "claw_r_arm");
        ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.translate(x * CRAB_FRAME.width, CRAB_FRAME.top + y * bodyHeight); ctx.rotate(turn * D2R);
        if (mirror) ctx.scale(-1, 1);
        ctx.strokeStyle = "#77512c"; ctx.lineWidth = 10; ctx.strokeRect(-18, -6, 36, 12);
        ctx.strokeStyle = "#f8cd61"; ctx.lineWidth = 5; ctx.strokeRect(-18, -6, 36, 12);
        ctx.fillStyle = "#416f65"; ctx.fillRect(-6, -13, 12, 12); ctx.fillStyle = "#a4ecda"; ctx.fillRect(-3, -11, 5, 5);
      });
    }
    const m = follow("shell");
    for (const item of this.accessories) {
      ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      ctx.translate(item.cx, item.cy);
      ctx.rotate(item.turn * D2R);
      if (mirror) ctx.scale(-1, 1);
      ctx.drawImage(item.img, -item.w / 2, -item.h / 2, item.w, item.h);
    }
  }
}

export const createCrabRig = (appearance: CrabAppearance) => CrabRig.create(appearance);
