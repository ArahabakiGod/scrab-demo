import * as Phaser from "phaser";
import type { Art } from "./art";
import { flatImage } from "./flatArt";

export interface Coast {
  pts: { x: number; y: number; nx: number; ny: number; room?: number; land?: number }[];
  closed: boolean;
  lake?: boolean;
}

export type ToWorld = (x: number, y: number) => { x: number; y: number };

export interface SurfLook {
  period: number;
  runup: number;
  runupJitter: number;
  retreat: number;
  up: number;
  down: number;
  surfWidth: number;
  surfAlpha: number;
  oblique: number;
  angle: number;
  arrivalNoise: number;
  noiseLength: number;
  wet: number;
  sheet: number;
  sheetFront: number;
  breakerFrom: number;
  breakerLead: number;
  breakerWidth: number;
  breakerAlpha: number;
  breakerCover: number;
  breakerLength: number;
  breakerWisp: number;
  step: number;
}

export interface GlintLook {
  count: number;
  size: [number, number];
  life: [number, number];
  alpha: number;
  drift: number;
}

const WET_TINT = { rgb: [190, 176, 160] as const, soft: [0.12, 0.3] as const };
const SHEET = { strip: 0.22, lift: 0.12, fade: [0.45, 0.12] as const };
const STRIP = { height: 96, overlap: 0.2 };
const END_STEPS = 3;
const FRINGE = 0.06;
const REST_FOAM = 0.3;
const SEA_OVERLAP = 1.2;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function hash(i: number, seed: number): number {
  let h = Math.imul(i ^ seed, 0x27d4eb2d) ^ Math.imul(seed, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

function noise(x: number, seed: number, period = 0): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  const a = period > 0 ? ((i % period) + period) % period : i;
  const b = period > 0 ? (((i + 1) % period) + period) % period : i + 1;
  return hash(a, seed) * (1 - u) + hash(b, seed) * u;
}

interface Station {
  x: number;
  y: number;
  nx: number;
  ny: number;
  s: number;
  phi: number;
  room: number;
  land: number;
}

interface RibbonPoint {
  q: Station;
  u: number;
}

function resample(c: Coast, step: number): { st: Station[]; length: number } {
  const p = c.pts;
  const n = p.length;
  const segs = c.closed ? n : n - 1;
  const cum = [0];
  for (let i = 0; i < segs; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % n]!;
    cum.push(cum[i]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const length = cum[segs]!;
  const st: Station[] = [];
  if (length <= 0) return { st, length };
  let j = 0;
  const count = c.closed ? Math.max(3, Math.round(length / step)) : Math.max(2, Math.round(length / step) + 1);
  const ds = c.closed ? length / count : length / (count - 1);
  for (let k = 0; k < count; k++) {
    const s = Math.min(length, k * ds);
    while (j < segs - 1 && cum[j + 1]! < s) j++;
    const a = p[j]!;
    const b = p[(j + 1) % n]!;
    const t = cum[j + 1]! > cum[j]! ? (s - cum[j]!) / (cum[j + 1]! - cum[j]!) : 0;
    const room = Math.min(a.room ?? Infinity, b.room ?? Infinity);
    const land = Math.min(a.land ?? Infinity, b.land ?? Infinity);
    st.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx: a.nx + (b.nx - a.nx) * t, ny: a.ny + (b.ny - a.ny) * t, s, phi: 0, room, land });
  }
  const R = 2;
  const nx = st.map((_, i) => {
    let sx = 0;
    let sy = 0;
    for (let d = -R; d <= R; d++) {
      const q = c.closed ? st[(i + d + st.length) % st.length]! : st[Math.min(st.length - 1, Math.max(0, i + d))]!;
      sx += q.nx;
      sy += q.ny;
    }
    const l = Math.hypot(sx, sy) || 1;
    return [sx / l, sy / l] as const;
  });
  st.forEach((q, i) => {
    q.nx = nx[i]![0];
    q.ny = nx[i]![1];
  });
  return { st, length };
}

function stationAt(st: Station[], length: number, closed: boolean, s: number): Station {
  const n = st.length;
  const ds = closed ? length / n : length / Math.max(1, n - 1);
  let x = s / ds;
  if (closed) x = ((x % n) + n) % n;
  else x = Math.min(n - 1, Math.max(0, x));
  const i = Math.min(n - 1, Math.floor(x));
  const j = closed ? (i + 1) % n : Math.min(n - 1, i + 1);
  const t = x - i;
  const a = st[i]!;
  const b = st[j]!;
  const nxv = a.nx + (b.nx - a.nx) * t;
  const nyv = a.ny + (b.ny - a.ny) * t;
  const l = Math.hypot(nxv, nyv) || 1;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx: nxv / l, ny: nyv / l, s, phi: a.phi + (b.phi - a.phi) * t, room: Math.min(a.room, b.room), land: Math.min(a.land, b.land) };
}

function loopStations(st: Station[], closed: boolean, length: number): Station[] {
  return closed ? [...st, { ...st[0]!, s: length }] : st;
}

function repeatPoints(st: Station[], closed: boolean, length: number, rep: number, shift: number): RibbonPoint[] {
  const all = loopStations(st, closed, length);
  const out: RibbonPoint[] = [];
  all.forEach((q, i) => {
    const u = (q.s + shift) / rep;
    if (i > 0) {
      const prev = (all[i - 1]!.s + shift) / rep;
      for (let m = Math.floor(prev) + 1; m <= u; m++) {
        const at = stationAt(st, length, closed, m * rep - shift);
        out.push({ q: at, u: 1 }, { q: at, u: 0 });
      }
    }
    out.push({ q, u: u - Math.floor(u) });
  });
  return out;
}

class Ribbon {
  readonly rope: Phaser.GameObjects.Rope;
  readonly st: Station[];
  readonly ends: number[];
  constructor(scene: Phaser.Scene, key: string, pts: RibbonPoint[], depth: number, fadeFrom: number, fadeTo: number) {
    this.st = pts.map((p) => p.q);
    this.rope = scene.add.rope(0, 0, key, undefined, pts.map(() => ({ x: 0, y: 0 })), true).setDepth(depth);
    const fr = this.rope.frame;
    const uv = this.rope.uv;
    pts.forEach((p, i) => {
      const u = fr.u0 + (fr.u1 - fr.u0) * p.u;
      uv[i * 4] = u;
      uv[i * 4 + 1] = fr.v0;
      uv[i * 4 + 2] = u;
      uv[i * 4 + 3] = fr.v1;
    });
    this.ends = pts.map((p) => (fadeTo > fadeFrom ? smooth(fadeFrom, fadeFrom + END_STEPS, p.q.s) * smooth(fadeTo, fadeTo - END_STEPS, p.q.s) : 1));
  }

  put(j: number, toWorld: ToWorld, dTop: number, dBottom: number, aTop: number, aBottom: number) {
    const q = this.st[j]!;
    const top = toWorld(q.x + q.nx * dTop, q.y + q.ny * dTop);
    const bot = toWorld(q.x + q.nx * dBottom, q.y + q.ny * dBottom);
    const v = this.rope.vertices;
    v[j * 4] = top.x;
    v[j * 4 + 1] = top.y;
    v[j * 4 + 2] = bot.x;
    v[j * 4 + 3] = bot.y;
    const e = this.ends[j]!;
    this.rope.alphas[j * 2] = aTop * e;
    this.rope.alphas[j * 2 + 1] = aBottom * e;
  }

  done(visible: boolean) {
    this.rope.dirty = false;
    this.rope.setVisible(visible);
  }

  destroy() {
    this.rope.destroy();
  }
}

function wetTexture(scene: Phaser.Scene): string {
  const key = "surf-wet";
  if (scene.textures.exists(key)) return key;
  const W = 8;
  const H = 64;
  const tex = scene.textures.createCanvas(key, W, H)!;
  const ctx = tex.context;
  const [r, g, b] = WET_TINT.rgb;
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const a = smooth(0, WET_TINT.soft[0], v) * smooth(0, WET_TINT.soft[1], 1 - v);
    ctx.fillStyle = `rgba(${r},${g},${b},${a.toFixed(3)})`;
    ctx.fillRect(0, y, W, 1);
  }
  tex.refresh();
  return key;
}

function stripTexture(scene: Phaser.Scene, art: Art, prefix: string): { key: string; w: number; h: number } | null {
  const key = `surf-strip-${prefix}`;
  if (scene.textures.exists(key)) {
    const src = scene.textures.get(key).getSourceImage();
    return { key, w: src.width, h: src.height };
  }
  const parts: { img: CanvasImageSource; w: number }[] = [];
  for (let i = 1; i <= 8; i++) {
    const name = `${prefix}_${i}`;
    if (!art.has(name)) continue;
    const img = scene.textures.get(art.key(name)).getSourceImage() as HTMLImageElement;
    if (img.width > 0) parts.push({ img, w: (img.width * STRIP.height) / img.height });
  }
  if (parts.length === 0) return null;
  const xs: number[] = [];
  let x = 0;
  for (const p of parts) {
    xs.push(x);
    x += p.w * (1 - STRIP.overlap);
  }
  const W = Math.round(x);
  const tex = scene.textures.createCanvas(key, W, STRIP.height);
  if (!tex) return null;
  parts.forEach((p, i) => {
    tex.context.drawImage(p.img, xs[i]!, 0, p.w, STRIP.height);
    if (xs[i]! + p.w > W) tex.context.drawImage(p.img, xs[i]! - W, 0, p.w, STRIP.height);
  });
  tex.refresh();
  return { key, w: W, h: STRIP.height };
}

export function waterSheetTexture(scene: Phaser.Scene, key: string, tone: (r: number, g: number, b: number) => [number, number, number]): string | null {
  if (scene.textures.exists(key)) return key;
  const img = flatImage("ambient_water");
  if (!img || img.width === 0) return null;
  const W = 512;
  const H = 48;
  const tex = scene.textures.createCanvas(key, W, H);
  if (!tex) return null;
  const ctx = tex.context;
  ctx.drawImage(img, 0, 0, img.width, img.height * SHEET.strip, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H);
  const px = data.data;
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const a = smooth(0, SHEET.fade[0], v) * smooth(0, SHEET.fade[1], 1 - v);
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const [r, g, b] = tone(px[o]!, px[o + 1]!, px[o + 2]!);
      px[o] = r + (255 - r) * SHEET.lift;
      px[o + 1] = g + (255 - g) * SHEET.lift;
      px[o + 2] = b + (255 - b) * SHEET.lift;
      px[o + 3] = 255 * a;
    }
  }
  ctx.putImageData(data, 0, 0);
  tex.refresh();
  return key;
}

export class Surf {
  private st: Station[];
  private length: number;
  private closed: boolean;
  private swash: Ribbon[] = [];
  private sheets: Ribbon[] = [];
  private wet: Ribbon[] = [];
  private breaker: Ribbon | null = null;
  private seed: number;

  constructor(
    scene: Phaser.Scene,
    art: Art,
    coast: Coast,
    private toWorld: ToWorld,
    depth: number,
    private look: SurfLook,
    seed: number,
    sheetKey: string | null = null,
  ) {
    this.seed = seed >>> 0;
    this.closed = coast.closed;
    const { st, length } = resample(coast, look.step);
    this.st = st;
    this.length = length;
    if (st.length < 2) return;
    let mx = 0;
    let my = 0;
    for (const q of st) {
      mx += q.nx;
      my += q.ny;
    }
    const ml = Math.hypot(mx, my) || 1;
    const ca = Math.cos(look.angle);
    const sa = Math.sin(look.angle);
    const wx = (-mx / ml) * ca - (-my / ml) * sa;
    const wy = (-mx / ml) * sa + (-my / ml) * ca;
    for (const q of st) {
      const travel = coast.closed ? 0 : ((q.x * wx + q.y * wy) / 100) * look.oblique;
      q.phi = travel + look.arrivalNoise * (2 * this.noiseAt(q.s, look.noiseLength, this.seed ^ 0x51ed) - 1);
    }

    const [f0, f1] = coast.closed ? [0, 0] : [0, length];
    const surf = stripTexture(scene, art, "amb_surf");
    if (surf) {
      const rep = (look.surfWidth * surf.w) / surf.h;
      for (let p = 0; p < 2; p++) this.swash.push(new Ribbon(scene, surf.key, repeatPoints(st, coast.closed, length, rep, p * rep * 0.5), depth + 0.02 + p * 0.001, f0, f1));
    }
    const whole = loopStations(st, coast.closed, length).map((q) => ({ q, u: length > 0 ? q.s / length : 0 }));
    if (sheetKey && look.sheet > 0) {
      for (let p = 0; p < 2; p++) this.sheets.push(new Ribbon(scene, sheetKey, whole, depth + 0.015 + p * 0.0005, f0, f1));
    }
    if (look.wet > 0) {
      const key = wetTexture(scene);
      for (let p = 0; p < 2; p++) {
        const r = new Ribbon(scene, key, whole, depth + 0.004 + p * 0.0005, f0, f1);
        r.rope.setBlendMode(Phaser.BlendModes.MULTIPLY);
        this.wet.push(r);
      }
    }
    const breakers = look.breakerAlpha > 0 ? stripTexture(scene, art, "amb_breaker") : null;
    if (breakers) {
      const rep = (look.breakerWidth * breakers.w) / breakers.h;
      this.breaker = new Ribbon(scene, breakers.key, repeatPoints(st, coast.closed, length, rep, rep * 0.3), depth + 0.01, f0, f1);
    }
  }

  private noiseAt(s: number, len: number, seed: number) {
    if (!this.closed) return noise(s / len, seed);
    const n = Math.max(1, Math.round(this.length / len));
    return noise((s / this.length) * n, seed, n);
  }

  private runupAt(q: Station, k: number) {
    const L = this.look;
    const n = this.noiseAt(q.s, L.noiseLength * 0.7, (this.seed ^ 0x2c1b) + k * 7919);
    return Math.min(q.land, L.runup * (1 + L.runupJitter * (2 * n - 1)));
  }

  private swashAt(q: Station, tau: number, p: number) {
    const L = this.look;
    const k = Math.floor((tau - p) / 2) * 2 + p;
    const a = tau - k;
    const R = this.runupAt(q, k);
    let front: number;
    let alpha: number;
    let wetTo: number;
    let wet: number;
    if (a < L.up) {
      const x = a / L.up;
      front = -L.retreat + (R + L.retreat) * (1 - (1 - x) * (1 - x));
      alpha = smooth(0, 0.18, x);
      wetTo = front;
      wet = 1;
    } else {
      const x = Math.min(1, (a - L.up) / L.down);
      front = R - (R + L.retreat) * Math.pow(x, 1.6);
      alpha = (1 - REST_FOAM) * Math.pow(1 - x, 1.25) + REST_FOAM * (1 - smooth(0.8, 1, x));
      wetTo = R;
      wet = Math.pow(Math.max(0, 1 - (a - L.up) / (2 - L.up)), 1.4);
    }
    return { front, alpha, wetTo, wet, k };
  }

  update(t: number) {
    const L = this.look;
    const T = t / L.period;
    const W = L.surfWidth;
    for (let p = 0; p < 2; p++) {
      const r = this.swash[p];
      if (r) {
        let any = false;
        r.st.forEach((q, j) => {
          const s = this.swashAt(q, T - q.phi, p);
          const a = s.alpha * L.surfAlpha;
          r.put(j, this.toWorld, Math.max(-s.front + W, SEA_OVERLAP), -s.front - W * FRINGE, a, a);
          if (a > 0.002) any = true;
        });
        r.done(any);
      }
      const sh = this.sheets[p];
      if (sh) {
        let any = false;
        sh.st.forEach((q, j) => {
          const s = this.swashAt(q, T - q.phi, p);
          const top = SEA_OVERLAP + 1;
          const bottom = Math.min(-s.front + W * 0.22, top - 0.3);
          sh.put(j, this.toWorld, top, bottom, s.alpha * L.sheet, s.alpha * L.sheet * L.sheetFront);
          if (s.alpha > 0.002) any = true;
        });
        sh.done(any);
      }
      const w = this.wet[p];
      if (w) {
        let any = false;
        w.st.forEach((q, j) => {
          const s = this.swashAt(q, T - q.phi, p);
          const a = s.wet * L.wet;
          const to = Math.max(0, s.wetTo) + 0.6;
          w.put(j, this.toWorld, 0.2, -to, a, a);
          if (a > 0.002) any = true;
        });
        w.done(any);
      }
    }
    const r = this.breaker;
    if (r) {
      let any = false;
      r.st.forEach((q, j) => {
        const tau = T - q.phi;
        const k = Math.floor(tau) + 1;
        const x = (k - tau) / L.breakerLead;
        let a = 0;
        let d = 0;
        if (x <= 1) {
          d = L.breakerFrom * Math.pow(x, 1.4);
          const cover = smooth(1 - L.breakerCover - 0.12, 1 - L.breakerCover + 0.12, this.noiseAt(q.s, L.breakerLength, (this.seed ^ 0x7a3d) + k * 104729));
          a = L.breakerAlpha * smooth(1, 0.55, x) * smooth(0, 0.2, x) * cover * (1 - smooth(q.room * 0.7, q.room, d));
        }
        const width = L.breakerWidth * (0.75 + 0.25 * (1 - Math.min(1, x)));
        r.put(j, this.toWorld, d + width, d - width * FRINGE, a * L.breakerWisp, a);
        if (a > 0.002) any = true;
      });
      r.done(any);
    }
  }

  get stations(): readonly { x: number; y: number; nx: number; ny: number }[] {
    return this.st;
  }

  destroy() {
    for (const r of [...this.swash, ...this.sheets, ...this.wet]) r.destroy();
    this.breaker?.destroy();
    this.swash = [];
    this.sheets = [];
    this.wet = [];
    this.breaker = null;
  }
}

interface GlintSprite {
  setPosition(x: number, y: number): unknown;
  setRotation(r: number): unknown;
  setAlpha(a: number): unknown;
  setScale(sx: number, sy: number): unknown;
  destroy(): void;
}

export interface GlintSpot {
  x: number;
  y: number;
  angle: number;
  dx: number;
  dy: number;
}

export class Glints {
  private items: { img: GlintSprite; spot: GlintSpot; born: number; life: number; flip: boolean }[] = [];
  private names: string[] = [];

  constructor(
    private spots: GlintSpot[],
    private toWorld: ToWorld,
    private look: GlintLook,
    art: Art,
    make: (name: string, size: number) => GlintSprite | null,
  ) {
    for (let i = 1; i <= 8; i++) if (art.has(`amb_glint_${i}`)) this.names.push(`amb_glint_${i}`);
    if (this.names.length === 0 || spots.length === 0) return;
    for (let i = 0; i < look.count; i++) {
      const size = look.size[0] + Math.random() * (look.size[1] - look.size[0]);
      const img = make(this.names[i % this.names.length]!, size);
      if (!img) continue;
      const life = look.life[0] + Math.random() * (look.life[1] - look.life[0]);
      this.items.push({ img, spot: this.pick(), born: -Math.random() * life, life, flip: Math.random() < 0.5 });
      img.setAlpha(0);
    }
  }

  private pick(): GlintSpot {
    return this.spots[Math.floor(Math.random() * this.spots.length)]!;
  }

  update(t: number) {
    for (const g of this.items) {
      if (g.born > t) g.born = t;
      let q = (t - g.born) / g.life;
      if (q >= 1) {
        g.born = t;
        g.life = this.look.life[0] + Math.random() * (this.look.life[1] - this.look.life[0]);
        g.spot = this.pick();
        g.flip = Math.random() < 0.5;
        q = 0;
      }
      const age = t - g.born;
      const s = g.spot;
      const p = this.toWorld(s.x + s.dx * this.look.drift * age, s.y + s.dy * this.look.drift * age);
      const a = Math.pow(Math.sin(Math.PI * q), 1.6) * this.look.alpha;
      g.img.setPosition(p.x, p.y);
      g.img.setRotation(s.angle + (g.flip ? Math.PI : 0));
      g.img.setScale(0.75 + 0.4 * q, 0.85 + 0.15 * Math.sin(Math.PI * q));
      g.img.setAlpha(a);
    }
  }

  destroy() {
    for (const g of this.items) g.img.destroy();
    this.items = [];
  }
}
