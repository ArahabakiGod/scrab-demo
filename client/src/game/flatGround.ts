import { createRng, type Rng } from "@scrab/shared/rng";
import {
  BOARD_H, CLAY, CLAY_CLOD_R, CLAY_COVER, CLAY_FLAT, CLAY_PEBBLE_EVERY, CLAY_RELIEF, CLAY_TONES, CLAY_VALLEY, DUG, DUNE_PERIOD,
  GRIT, LIME, PLANK, SAND, SAND_ANGLE, vnoise,
} from "./groundField";
import { flatImage } from "./flatArt";
import { textureMaterial } from "./flatTexture";
import { soilTheme } from "./soil";

export const FLAT_SCALE = 4;
export const FLAT_HEAP_RADIUS = 1.5;
const GRAIN_R = 0.55;

type RGB = readonly [number, number, number];

const POLY_SUBROWS = 4;

class Mat {
  readonly data: Uint8ClampedArray;
  constructor(readonly W: number, readonly H: number, readonly s: number, base: RGB) {
    this.data = new Uint8ClampedArray(W * H * 3);
    for (let i = 0; i < W * H; i++) this.data.set(base, i * 3);
  }

  put(X: number, Y: number, c: RGB) {
    if (X < 0 || Y < 0 || X >= this.W || Y >= this.H) return;
    this.data.set(c, (Y * this.W + X) * 3);
  }

  blend(X: number, Y: number, c: RGB, a: number) {
    if (X < 0 || Y < 0 || X >= this.W || Y >= this.H || a <= 0) return;
    const i = (Y * this.W + X) * 3;
    if (a >= 1) {
      this.data.set(c, i);
      return;
    }
    for (let k = 0; k < 3; k++) this.data[i + k] = this.data[i + k]! * (1 - a) + c[k]! * a;
  }

  each(f: (x: number, y: number) => RGB | null) {
    const { W, H, s } = this;
    for (let Y = 0; Y < H; Y++) {
      const y = (Y + 0.5) / s;
      for (let X = 0; X < W; X++) {
        const c = f((X + 0.5) / s, y);
        if (c) this.data.set(c, (Y * W + X) * 3);
      }
    }
  }

  ellipse(x: number, y: number, rx: number, ry: number, c: RGB, angle = 0) {
    const s = this.s;
    const R = Math.max(rx, ry) * s;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    for (let Y = Math.floor(y * s - R) - 1; Y <= Math.ceil(y * s + R) + 1; Y++) {
      for (let X = Math.floor(x * s - R) - 1; X <= Math.ceil(x * s + R) + 1; X++) {
        const dx = (X + 0.5) / s - x;
        const dy = (Y + 0.5) / s - y;
        const u = (dx * ca + dy * sa) / rx;
        const v = (-dx * sa + dy * ca) / ry;
        const d = (Math.sqrt(u * u + v * v) - 1) * Math.min(rx, ry) * s;
        if (d < 0.5) this.blend(X, Y, c, Math.min(1, 0.5 - d));
      }
    }
  }

  disc(x: number, y: number, r: number, c: RGB) {
    this.ellipse(x, y, r, r, c);
  }

  line(points: readonly [number, number][], width: number, c: RGB) {
    const r = width / 2;
    for (let k = 1; k < points.length; k++) {
      const [ax, ay] = points[k - 1]!;
      const [bx, by] = points[k]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (r * 0.5)));
      for (let t = 0; t <= steps; t++) this.disc(ax + ((bx - ax) * t) / steps, ay + ((by - ay) * t) / steps, r, c);
    }
  }

  poly(pts: readonly [number, number][], c: RGB) {
    const s = this.s;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of pts) {
      minX = Math.min(minX, x * s);
      maxX = Math.max(maxX, x * s);
      minY = Math.min(minY, y * s);
      maxY = Math.max(maxY, y * s);
    }
    const X0 = Math.max(0, Math.floor(minX));
    const X1 = Math.min(this.W - 1, Math.ceil(maxX));
    const Y0 = Math.max(0, Math.floor(minY));
    const Y1 = Math.min(this.H - 1, Math.ceil(maxY));
    if (X1 < X0 || Y1 < Y0) return;
    const bw = X1 - X0 + 1;
    const cover = new Float32Array(bw * (Y1 - Y0 + 1));
    const n = pts.length;
    const xs: number[] = [];
    for (let Y = Y0; Y <= Y1; Y++) {
      for (let sub = 0; sub < POLY_SUBROWS; sub++) {
        const sy = Y + (sub + 0.5) / POLY_SUBROWS;
        xs.length = 0;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          const yi = pts[i]![1] * s;
          const yj = pts[j]![1] * s;
          if (yi > sy !== yj > sy) {
            const xi = pts[i]![0] * s;
            const xj = pts[j]![0] * s;
            xs.push(xi + ((sy - yi) * (xj - xi)) / (yj - yi));
          }
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const xa = Math.max(X0, xs[k]!);
          const xb = Math.min(X1 + 1, xs[k + 1]!);
          for (let X = Math.floor(xa); X < xb; X++) {
            const overlap = Math.min(X + 1, xb) - Math.max(X, xa);
            if (overlap > 0) cover[(Y - Y0) * bw + (X - X0)]! += overlap / POLY_SUBROWS;
          }
        }
      }
    }
    for (let Y = Y0; Y <= Y1; Y++) for (let X = X0; X <= X1; X++) this.blend(X, Y, c, Math.min(1, cover[(Y - Y0) * bw + (X - X0)]!));
  }

  rect(x: number, y: number, w: number, h: number, c: RGB) {
    const s = this.s;
    for (let Y = Math.round(y * s); Y < Math.round((y + h) * s); Y++) {
      for (let X = Math.round(x * s); X < Math.round((x + w) * s); X++) this.put(X, Y, c);
    }
  }
}

const spot = (rng: Rng, w: number, h: number): [number, number] => [rng.next() * w, rng.next() * h];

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

function sandMat(m: Mat, w: number, h: number, rng: Rng, seed: number) {
  const ca = Math.cos(SAND_ANGLE);
  const sa = Math.sin(SAND_ANGLE);
  const uv = (x: number, y: number) => [
    x * ca - y * sa + (vnoise(x / 14, y / 14, seed ^ 0x1111) - 0.5) * 10,
    x * sa + y * ca + (vnoise(x / 14 + 31, y / 14, seed ^ 0x2222) - 0.5) * 10,
  ] as const;
  const dunes = grid(w, h, (x, y) => vnoise(x / 40, y / 40, seed ^ 0x9999));
  const phase = grid(w, h, (x, y) => {
    const [u, v] = uv(x, y);
    return (v + (vnoise(u / 24, v / 24, seed ^ 0x7777) - 0.5) * 14) / DUNE_PERIOD;
  });
  const spots = grid(w, h, (x, y) => {
    const [u, v] = uv(x, y);
    return 0.82 * vnoise(u / 24, v / 16, seed) + 0.18 * vnoise(u / 8, v / 7, seed ^ 0x5a5a);
  });
  m.each((x, y) => {
    if (dunes(x, y) > 0.55) {
      const p = phase(x, y);
      const f = p - Math.floor(p);
      const tone = f < 0.05 ? SAND.hi : f < 0.1 ? SAND.hi2 : f < 0.2 ? SAND.lo2 : null;
      if (tone) return tone;
    }
    const n = spots(x, y);
    return n < 0.25 ? SAND.lo : n < 0.29 ? SAND.lo2 : n > 0.75 ? SAND.hi : n > 0.71 ? SAND.hi2 : null;
  });
  for (let k = 0; k < (w * h) / 700; k++) m.disc(...spot(rng, w, h), GRAIN_R, SAND.speck);
}

function dugMat(m: Mat, w: number, h: number, rng: Rng, seed: number) {
  const wet = grid(w, h, (x, y) => vnoise(x / 7, y / 7, seed ^ 0x2b77));
  const hi = grid(w, h, (x, y) => vnoise(x / 6, y / 6, seed ^ 0x9d1f));
  const lo = grid(w, h, (x, y) => vnoise(x / 5, y / 5, seed));
  m.each((x, y) => (wet(x, y) < 0.23 ? DUG.wet : hi(x, y) > 0.72 ? DUG.hi : lo(x, y) < 0.36 ? DUG.lo : null));
  const area = w * h;
  for (let k = 0; k < area / 60; k++) m.disc(...spot(rng, w, h), GRAIN_R, DUG.crumb);
  for (let k = 0; k < area / 110; k++) {
    const [x, y] = spot(rng, w, h);
    const r = 0.9 + rng.next() * 0.5;
    m.disc(x + 0.35, y + 0.4, r, DUG.clodLo);
    m.disc(x, y, r, DUG.clod);
    m.disc(x - r * 0.3, y - r * 0.35, r * 0.45, DUG.crumb);
  }
}

function gritMat(m: Mat, w: number, h: number, rng: Rng, seed: number) {
  const tone = grid(w, h, (x, y) => vnoise(x / 5, y / 5, seed));
  m.each((x, y) => {
    const n = tone(x, y);
    return n > 0.66 ? GRIT.hi : n < 0.32 ? GRIT.lo : null;
  });
  const area = w * h;
  for (let k = 0; k < area / 90; k++) m.disc(...spot(rng, w, h), GRAIN_R * 0.9, GRIT.grain);
  for (let k = 0; k < area / GRIT_FRAGMENT_EVERY; k++) {
    const [x, y] = spot(rng, w, h);
    shellFragment(m, x, y, GRIT_FRAGMENT_R[0] + rng.next() * (GRIT_FRAGMENT_R[1] - GRIT_FRAGMENT_R[0]), rng);
  }
}

const GRIT_FRAGMENT_EVERY = 28;
const GRIT_FRAGMENT_R: [number, number] = [2.1, 3.3];
const FRAG = {
  shell: [[250, 238, 222], [255, 248, 238], [238, 204, 194], [234, 214, 188]] as RGB[],
  rib: [204, 162, 146] as RGB,
  edge: [168, 112, 92] as RGB,
  spot: [170, 122, 92] as RGB,
};

const turnPts = (pts: [number, number][], cx: number, cy: number, a: number) =>
  pts.map(([px, py]) => [cx + (px - cx) * Math.cos(a) - (py - cy) * Math.sin(a), cy + (px - cx) * Math.sin(a) + (py - cy) * Math.cos(a)] as [number, number]);

function breakLine(a: [number, number], b: [number, number], rng: Rng, r: number): [number, number][] {
  const n = 3 + rng.int(0, 2);
  const nx = -(b[1] - a[1]);
  const ny = b[0] - a[0];
  const len = Math.hypot(nx, ny) || 1;
  const out: [number, number][] = [];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const j = (rng.next() - 0.5) * r * 0.5;
    out.push([a[0] + (b[0] - a[0]) * t + (nx / len) * j, a[1] + (b[1] - a[1]) * t + (ny / len) * j]);
  }
  return out;
}

function shellFragment(m: Mat, x: number, y: number, r: number, rng: Rng) {
  const roll = rng.next();
  const c = rng.pick(FRAG.shell);
  const turn = rng.next() * Math.PI * 2;
  const draw = (pts: [number, number][], col: RGB) => m.poly(turnPts(pts, x, y, turn), col);
  const under = (pts: [number, number][]) => m.poly(turnPts(pts, x, y, turn).map(([px, py]) => [px + 0.35, py + 0.45] as [number, number]), FRAG.edge);
  if (roll < 0.5) {
    const a0 = Math.PI + 0.3 + rng.next() * 0.6;
    const a1 = a0 + 0.9 + rng.next() * 0.8;
    const rim: [number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const t = a0 + ((a1 - a0) * i) / 8;
      rim.push([x + Math.cos(t) * r, y + Math.sin(t) * r * 0.9 + r * 0.4]);
    }
    const inner: [number, number] = [x + Math.cos((a0 + a1) / 2) * r * 0.25, y + Math.sin((a0 + a1) / 2) * r * 0.2 + r * 0.4];
    const pts = [...rim, ...breakLine(rim[rim.length - 1]!, inner, rng, r), inner, ...breakLine(inner, rim[0]!, rng, r)];
    under(pts);
    draw(pts, c);
    for (let i = 1; i < 4; i++) {
      const t = a0 + ((a1 - a0) * i) / 4;
      const ribPts: [number, number][] = [
        [inner[0] + Math.cos(t) * r * 0.1, inner[1] + Math.sin(t) * r * 0.1],
        [x + Math.cos(t) * r * 0.92, y + Math.sin(t) * r * 0.85 + r * 0.4],
      ];
      const [p0, p1] = turnPts(ribPts, x, y, turn);
      m.line([p0!, p1!], 0.32, FRAG.rib);
    }
  } else if (roll < 0.78) {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 10; i++) {
      const t = -Math.PI / 2 + (i / 10) * Math.PI;
      pts.push([x + Math.cos(t) * r * 0.95, y + Math.sin(t) * r * 0.62]);
    }
    const all = [...pts, ...breakLine(pts[pts.length - 1]!, pts[0]!, rng, r)];
    under(all);
    draw(all, c);
    const slit = turnPts([[x + r * 0.05, y + r * 0.15], [x + r * 0.8, y + r * 0.12]], x, y, turn);
    m.line(slit, 0.3, FRAG.edge);
    for (let k = 0; k < 2; k++) {
      const [sp] = turnPts([[x + r * (0.25 + rng.next() * 0.45), y - r * (0.15 + rng.next() * 0.25)]], x, y, turn);
      m.disc(sp![0], sp![1], 0.26, FRAG.spot);
    }
  } else {
    const L = r * 1.3;
    const pts: [number, number][] = [[x - L, y]];
    for (let i = 1; i <= 6; i++) pts.push([x - L + (i / 6) * L * 1.5, y - (0.12 + (i / 6) * 0.45) * r]);
    const top = pts[pts.length - 1]!;
    const bottom: [number, number] = [top[0], y + (0.12 + 0.45) * r];
    const back: [number, number][] = [];
    for (let i = 6; i >= 1; i--) back.push([x - L + (i / 6) * L * 1.5, y + (0.12 + (i / 6) * 0.45) * r]);
    const all = [...pts, ...breakLine(top, bottom, rng, r), ...back];
    under(all);
    draw(all, c);
    for (const t of [0.3, 0.6]) {
      const cx = x - L + t * L * 1.5;
      const half = (0.12 + t * 0.45) * r;
      m.line(turnPts([[cx - half * 0.35, y - half], [cx + half * 0.35, y + half]], x, y, turn), 0.3, FRAG.rib);
    }
  }
}

function clayMat(m: Mat, w: number, h: number, rng: Rng) {
  const { W, H, s } = m;
  const height = new Float32Array(W * H);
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
    for (let Y = Math.max(0, Math.floor((cy - r * sy) * s)); Y <= Math.min(H - 1, Math.ceil((cy + r * sy) * s)); Y++) {
      for (let X = Math.max(0, Math.floor((cx - r * sx) * s)); X <= Math.min(W - 1, Math.ceil((cx + r * sx) * s)); X++) {
        const d2 = (((X + 0.5) / s - cx) / (r * sx)) ** 2 + (((Y + 0.5) / s - cy) / (r * sy)) ** 2;
        if (d2 >= 1) continue;
        const v = top * Math.sqrt(1 - d2);
        if (v > height[Y * W + X]!) height[Y * W + X] = v;
      }
    }
  }
  const at = (X: number, Y: number) => height[Math.min(H - 1, Math.max(0, Y)) * W + Math.min(W - 1, Math.max(0, X))]!;
  for (let Y = 0; Y < H; Y++) {
    for (let X = 0; X < W; X++) {
      const slope = at(X - s, Y) + at(X, Y - s) - at(X + s, Y) - at(X, Y + s);
      const lit = CLAY_FLAT + (at(X, Y) - 0.5) * CLAY_VALLEY + slope * CLAY_RELIEF * 0.25;
      const k = CLAY_TONES[Math.max(0, Math.min(CLAY_TONES.length - 1, Math.floor(lit * CLAY_TONES.length)))]!;
      m.put(X, Y, [Math.min(255, Math.round(CLAY.base[0] * k)), Math.min(255, Math.round(CLAY.base[1] * k)), Math.min(255, Math.round(CLAY.base[2] * k))]);
    }
  }
  for (let k = 0; k < (w * h) / CLAY_PEBBLE_EVERY; k++) m.disc(...spot(rng, w, h), GRAIN_R * 1.2, CLAY.pebble);
}

function limeMat(m: Mat, w: number, h: number, rng: Rng, seed: number) {
  const tone = grid(w, h, (x, y) => vnoise(x / 6.5, y / 6.5, seed));
  m.each((x, y) => {
    const n = tone(x, y);
    return n > 0.64 ? LIME.hi : n < 0.3 ? LIME.lo : null;
  });
  const area = w * h;
  for (let k = 0; k < area / 260; k++) {
    let [x, y] = spot(rng, w, h);
    const pts: [number, number][] = [[x, y]];
    for (let st = rng.int(8, 12); st > 0; st--) {
      x += rng.pick([-1, 0, 1, 1]) + (rng.next() - 0.5) * 0.6;
      y += rng.pick([0, 1, 1]) + (rng.next() - 0.5) * 0.4;
      pts.push([x, y]);
    }
    m.line(pts.map(([px, py]) => [px, py + 0.7] as [number, number]), 0.8, LIME.hi);
    m.line(pts, 0.8, LIME.crack);
  }
  for (let k = 0; k < area / 100; k++) {
    const [x, y] = spot(rng, w, h);
    m.ellipse(x, y, 0.9, 0.5, LIME.pit);
  }
  for (let k = 0; k < area / 1500; k++) {
    const [x, y] = spot(rng, w, h);
    m.ellipse(x, y, 2.4, 1.9, LIME.fossil);
    for (const a of [-0.7, -0.25, 0.25, 0.7]) m.line([[x, y + 1.6], [x + Math.sin(a) * 2.1, y + 1.6 - Math.cos(a) * 3.2]], 0.35, LIME.lo);
  }
}

function plankMat(m: Mat, w: number, h: number, rng: Rng) {
  for (let y0 = 0; y0 < h; y0 += BOARD_H) {
    const tone = rng.pick([PLANK.a, PLANK.b, PLANK.c]);
    m.rect(0, y0, w, BOARD_H, tone);
    m.rect(0, y0, w, 0.8, PLANK.seam);
    m.rect(0, y0 + 0.8, w, 0.7, tone !== PLANK.c ? PLANK.hi : PLANK.a);
    for (let k = 0; k < w / 9; k++) {
      const gx = rng.next() * w;
      const gy = y0 + 2 + rng.next() * (BOARD_H - 3);
      const len = 4 + rng.next() * 4;
      m.line([[gx, gy], [gx + len * 0.5, gy + (rng.next() - 0.5) * 0.6], [gx + len, gy]], 0.45, PLANK.grain);
    }
    for (let x = rng.int(0, 20); x < w; x += rng.int(14, 30)) {
      m.rect(x, y0, 0.8, BOARD_H, PLANK.seam);
      for (const nx of [x + 2.4, x - 2]) {
        m.disc(nx, y0 + 2.4, 0.6, PLANK.nail);
        m.disc(nx - 0.15, y0 + 2.2, 0.25, PLANK.nailHi);
      }
    }
  }
}

function plainMat(m: Mat, w: number, h: number, rng: Rng, color: RGB) {
  const lo: RGB = [color[0] * 0.9, color[1] * 0.9, color[2] * 0.9];
  for (let k = 0; k < (w * h) / 150; k++) m.disc(...spot(rng, w, h), GRAIN_R, lo);
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const hexRgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

function imageMaterial(ground: string, w: number, h: number, seed: string, scale: number): Uint8ClampedArray | null {
  const soil = ground === "dug" ? soilTheme() : null;
  return textureMaterial(flatImage(soil?.art ?? `ambient_${ground}`), soil ? `dug_${soil.id}` : ground, w, h, seed, scale);
}

export function flatMaterial(ground: string, w: number, h: number, seed: string, color: string, scale = FLAT_SCALE): Uint8ClampedArray {
  const fromImage = imageMaterial(ground, w, h, seed, scale);
  if (fromImage) return fromImage;
  const sd = (hashString(seed) ^ hashString(ground)) >>> 0;
  const rng = createRng(sd);
  const base = ground === "sand" ? SAND.base : ground === "dug" ? DUG.base : ground === "shell_grit" ? GRIT.base : ground === "clay" ? CLAY.base
    : ground === "limestone" ? LIME.base : ground === "planks" ? PLANK.a : hexRgb(color);
  const m = new Mat(w * scale, h * scale, scale, base);
  switch (ground) {
    case "sand": sandMat(m, w, h, rng, sd); break;
    case "dug": dugMat(m, w, h, rng, sd); break;
    case "shell_grit": gritMat(m, w, h, rng, sd); break;
    case "clay": clayMat(m, w, h, rng); break;
    case "limestone": limeMat(m, w, h, rng, sd); break;
    case "planks": plankMat(m, w, h, rng); break;
    default: plainMat(m, w, h, rng, base);
  }
  return m.data;
}

export const INK: RGB = [59, 36, 24];

export const GROUND_OUTLINE = { width: 0.7, alpha: 0.68, tintStep: 20, shadeStep: 22, liftStep: 70, color: INK, strata: 0.55, corner: 0.85, soft: 0 };
if (import.meta.env?.DEV) Object.assign(globalThis, { __scrabOutline: GROUND_OUTLINE });

export const FIELD_EDGE = { period: 9, out: 3.2, inn: 3, pad: 5, line: 1.15, lineAlpha: 0.9 };

export function fieldEdgeBump(seed: string): (x: number, y: number) => number {
  const s = hashString(`edge|${seed}`);
  return (x, y) => {
    const n = (vnoise(x / FIELD_EDGE.period, y / FIELD_EDGE.period, s) - 0.5) * 2;
    return n > 0 ? n * FIELD_EDGE.out : n * FIELD_EDGE.inn;
  };
}
