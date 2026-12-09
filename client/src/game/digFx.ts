import * as Phaser from "phaser";
import type { Pt } from "./blocks/blockModel";
import type { Art } from "./art";
import { TextStyle } from "./theme";

export interface GroundFx {
  hit: number;
  broke: number;
  size: [number, number];
  speed: [number, number];
  up: number;
  spin: number;
  dust: [number, number];
  dustTint: number | null;
  shards: [number, number];
  color: number;
}

const BASE_FX: GroundFx = {
  hit: 4, broke: 7, size: [0.2, 0.3], speed: [2.2, 3.8], up: 0.75, spin: 540, dust: [1, 2], dustTint: null, shards: [4, 5], color: 0xc8a878,
};

export const DIG_FX: Record<string, Partial<GroundFx>> = {
  sand: { hit: 7, broke: 10, size: [0.1, 0.16], speed: [1.7, 3.2], spin: 240, dust: [1, 2], shards: [0, 0], color: 0xf3e3c3 },
  shell_grit: { hit: 5, broke: 8, size: [0.16, 0.28], color: 0xe6d2ad },
  clay: { hit: 3, broke: 5, size: [0.22, 0.32], speed: [1.7, 2.8], up: 0.65, spin: 200, dust: [0, 0], shards: [3, 4], color: 0xcf9a74 },
  limestone: { hit: 4, broke: 7, size: [0.2, 0.3], speed: [2.3, 4.2], dust: [1, 3], dustTint: 0xf4f0e6, color: 0xd9d3c5 },
};

export function groundFx(ground: string | null): GroundFx {
  return { ...BASE_FX, ...(ground ? DIG_FX[ground] : undefined) };
}

const FX = {
  gravity: 14,
  land: [0.15, 0.5] as [number, number],
  bounce: 0.32,
  life: 700,
  fade: 260,
  flash: { alpha: 0.32, ms: 140 },
  dust: { size: 0.5, grow: 1.9, ms: 520, alpha: 0.75 },
  shard: { speed: [1, 2.2] as [number, number], up: 2.8, spin: 260, ms: 520, fade: 0.35, outline: 3 },
};

const DEBRIS_VARIANTS = 6;
const PUFF_VARIANTS = 3;
const INK = 0x3b2418;
const INK_CSS = "rgba(59, 36, 24, 0.95)";

interface Bit {
  obj: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  vr: number;
  floor: number;
  bounced: boolean;
  age: number;
  life: number;
  fade: number;
  alpha: number;
  shrink?: number;
  tex?: string;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

const LABEL_FX = { size: 0.42, rise: 0.9, lifeMs: 1100, fadeFrom: 0.55, stroke: "#3b2418", strokeWidth: 8 } as const;

export class DigFx {
  private bits: Bit[] = [];
  private labels: Phaser.GameObjects.Text[] = [];
  private debris = new Map<string, string[]>();
  private puffs: string[] | null = null;
  private seq = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly art: Art,
    private readonly depth: number,
    private readonly cell: number,
  ) {}

  hit(x: number, y: number, ground: string | null, top: Pt[] | null, broke: boolean) {
    const fx = groundFx(ground);
    if (top && !broke) this.flash(top);
    const n = broke ? fx.broke : fx.hit;
    const keys = this.debrisKeys(ground, fx);
    for (let i = 0; i < n; i++) {
      const key = keys[Math.floor(Math.random() * keys.length)]!;
      const C = this.cell;
      const img = this.scene.add.image(x + rnd(-0.05, 0.05) * C, y + rnd(-0.03, 0.03) * C, key).setDepth(this.depth);
      const size = rnd(fx.size[0], fx.size[1]) * C;
      img.setScale(size / Math.max(img.width, img.height));
      img.setAngle(rnd(-180, 180));
      if (Math.random() < 0.5) img.setFlipX(true);
      const a = rnd(-Math.PI * 0.95, -Math.PI * 0.05);
      const sp = rnd(fx.speed[0], fx.speed[1]) * (broke ? 1.15 : 1) * C;
      this.bits.push({
        obj: img, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * fx.up - sp * 0.2, vr: rnd(-fx.spin, fx.spin),
        floor: y + rnd(FX.land[0], FX.land[1]) * C, bounced: false, age: 0, life: FX.life * rnd(0.8, 1.2), fade: FX.fade, alpha: 1,
      });
    }
    const dust = broke ? fx.dust[1] : fx.dust[0];
    for (let i = 0; i < dust; i++) this.puff(x + rnd(-0.12, 0.12) * this.cell, y + rnd(-0.07, 0.03) * this.cell, fx.dustTint ?? fx.color);
  }

  shatter(src: HTMLCanvasElement, quad: Pt[], ox: number, oy: number, ground: string | null) {
    const fx = groundFx(ground);
    const count = Math.round(rnd(fx.shards[0], fx.shards[1]));
    if (count < 2) return;
    const [p0, p1, , p3] = quad;
    const ax = p1![0] - p0![0], ay = p1![1] - p0![1];
    const bx = p3![0] - p0![0], by = p3![1] - p0![1];
    const at = ([u, v]: [number, number]): Pt => [p0![0] + ax * u + bx * v, p0![1] + ay * u + by * v];
    const c: [number, number] = [rnd(0.38, 0.62), rnd(0.38, 0.62)];
    const cc = at(c);
    for (const poly of radialPieces(c, count)) {
      const pts = poly.map(at);
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const pad = FX.shard.outline + 2;
      const x0 = Math.floor(Math.min(...xs)) - pad;
      const y0 = Math.floor(Math.min(...ys)) - pad;
      const w = Math.ceil(Math.max(...xs)) + pad - x0;
      const h = Math.ceil(Math.max(...ys)) + pad - y0;
      if (w <= 2 * pad || h <= 2 * pad) continue;
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      const g = cv.getContext("2d")!;
      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(px - x0, py - y0) : g.moveTo(px - x0, py - y0)));
      g.closePath();
      g.save();
      g.clip();
      g.drawImage(src, -x0, -y0);
      g.restore();
      g.strokeStyle = INK_CSS;
      g.lineWidth = FX.shard.outline;
      g.lineJoin = "round";
      g.stroke();
      const key = `dig-shard-${this.seq++}`;
      this.scene.textures.addCanvas(key, cv);
      const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
      const my = ys.reduce((s, v) => s + v, 0) / ys.length;
      const img = this.scene.add.image(x0 + w / 2 - ox, y0 + h / 2 - oy, key).setDepth(this.depth - 0.5);
      const dx = mx - cc[0];
      const dy = my - cc[1];
      const len = Math.hypot(dx, dy) || 1;
      const C = this.cell;
      const sp = rnd(FX.shard.speed[0], FX.shard.speed[1]) * C;
      this.bits.push({
        obj: img, vx: (dx / len) * sp, vy: (dy / len) * sp * 0.6 - FX.shard.up * C * rnd(0.8, 1.2), vr: rnd(-FX.shard.spin, FX.shard.spin),
        floor: img.y + rnd(FX.land[0], FX.land[1]) * C, bounced: false, age: 0, life: FX.shard.ms, fade: FX.shard.ms * FX.shard.fade, alpha: 1, shrink: 1, tex: key,
      });
    }
  }

  label(x: number, y: number, text: string, color: string, row = 0) {
    const C = this.cell;
    const obj = this.scene.add
      .text(x, y - row * LABEL_FX.size * C * 1.1, text, {
        ...TextStyle,
        fontSize: `${Math.round(LABEL_FX.size * C)}px`,
        fontStyle: "bold",
        color,
        stroke: LABEL_FX.stroke,
        strokeThickness: LABEL_FX.strokeWidth,
      })
      .setOrigin(0.5, 1)
      .setDepth(this.depth + 1);
    this.labels.push(obj);
    this.scene.tweens.add({ targets: obj, y: obj.y - LABEL_FX.rise * C, ease: "Cubic.easeOut", duration: LABEL_FX.lifeMs });
    this.scene.tweens.add({
      targets: obj,
      alpha: 0,
      delay: LABEL_FX.lifeMs * LABEL_FX.fadeFrom,
      duration: LABEL_FX.lifeMs * (1 - LABEL_FX.fadeFrom),
      onComplete: () => {
        obj.destroy();
        this.labels = this.labels.filter((l) => l !== obj);
      },
    });
  }

  update(delta: number) {
    const dt = Math.min(0.05, delta / 1000);
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]!;
      b.age += delta;
      b.vy += FX.gravity * this.cell * dt;
      b.obj.x += b.vx * dt;
      b.obj.y += b.vy * dt;
      b.obj.angle += b.vr * dt;
      if (b.vy > 0 && b.obj.y >= b.floor) {
        b.obj.y = b.floor;
        if (!b.bounced) {
          b.bounced = true;
          b.vy = -b.vy * FX.bounce;
          b.vx *= 0.5;
          b.vr *= 0.4;
        } else {
          b.vy = 0;
          b.vx *= 0.8;
          b.vr = 0;
        }
      }
      const left = b.life - b.age;
      if (left < b.fade) {
        const k = Math.max(0, left / b.fade);
        b.obj.setAlpha(b.alpha * k);
        if (b.shrink !== undefined) b.obj.setScale(b.shrink * (0.5 + 0.5 * k));
      }
      if (left <= 0) {
        b.obj.destroy();
        if (b.tex && this.scene.textures.exists(b.tex)) this.scene.textures.remove(b.tex);
        this.bits.splice(i, 1);
      }
    }
  }

  destroy() {
    for (const l of this.labels) l.destroy();
    this.labels = [];
    for (const b of this.bits) {
      b.obj.destroy();
      if (b.tex && this.scene.textures.exists(b.tex)) this.scene.textures.remove(b.tex);
    }
    this.bits = [];
  }

  private flash(top: Pt[]) {
    const g = this.scene.add.graphics().setDepth(this.depth - 1);
    g.fillStyle(0xfff8e6, 1);
    g.fillPoints(top.map(([x, y]) => new Phaser.Math.Vector2(x, y)), true);
    g.setAlpha(FX.flash.alpha);
    this.scene.tweens.add({ targets: g, alpha: 0, duration: FX.flash.ms, ease: "Quad.easeOut", onComplete: () => g.destroy() });
  }

  private puff(x: number, y: number, tint: number) {
    const keys = this.puffKeys();
    const img = this.scene.add.image(x, y, keys[Math.floor(Math.random() * keys.length)]!).setDepth(this.depth - 0.2);
    const s = (FX.dust.size * this.cell) / Math.max(img.width, img.height);
    img.setScale(s * rnd(0.7, 1)).setTint(tint).setAlpha(FX.dust.alpha).setAngle(rnd(-30, 30));
    this.scene.tweens.add({
      targets: img, scale: s * FX.dust.grow, alpha: 0, y: y - rnd(0.14, 0.3) * this.cell, x: x + rnd(-0.12, 0.12) * this.cell, duration: FX.dust.ms * rnd(0.85, 1.15),
      ease: "Quad.easeOut", onComplete: () => img.destroy(),
    });
  }

  private debrisKeys(ground: string | null, fx: GroundFx): string[] {
    const id = ground ?? "_";
    let keys = this.debris.get(id);
    if (keys) return keys;
    keys = [];
    for (let n = 1; n <= DEBRIS_VARIANTS; n++) if (this.art.has(`debris_${id}_${n}`)) keys.push(this.art.key(`debris_${id}_${n}`));
    if (keys.length === 0) keys = [0, 1, 2].map((n) => this.chunkTexture(fx.color, n));
    this.debris.set(id, keys);
    return keys;
  }

  private puffKeys(): string[] {
    if (this.puffs) return this.puffs;
    const keys: string[] = [];
    for (let n = 1; n <= PUFF_VARIANTS; n++) if (this.art.has(`fx_puff_${n}`)) keys.push(this.art.key(`fx_puff_${n}`));
    if (keys.length === 0) {
      const key = "dig-puff-code";
      if (!this.scene.textures.exists(key)) {
        const cv = document.createElement("canvas");
        cv.width = cv.height = 64;
        const g = cv.getContext("2d")!;
        const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
        grad.addColorStop(0, "rgba(255,255,255,0.9)");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
        this.scene.textures.addCanvas(key, cv);
      }
      keys.push(key);
    }
    this.puffs = keys;
    return keys;
  }

  private chunkTexture(color: number, n: number): string {
    const key = `dig-chunk-${color.toString(16)}-${n}`;
    if (this.scene.textures.exists(key)) return key;
    const S = 40;
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const g = cv.getContext("2d")!;
    const m = 5 + n;
    const pts: Pt[] = [];
    for (let i = 0; i < m; i++) {
      const a = (i / m) * Math.PI * 2 + Math.random() * 0.5;
      const r = S * (0.28 + Math.random() * 0.14);
      pts.push([S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r * 0.85]);
    }
    const path = () => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    };
    const c = Phaser.Display.Color.IntegerToColor(color);
    g.fillStyle = `rgb(${c.red},${c.green},${c.blue})`;
    path();
    g.fill();
    g.save();
    path();
    g.clip();
    g.fillStyle = "rgba(255,250,235,0.45)";
    g.beginPath();
    g.ellipse(S * 0.4, S * 0.38, S * 0.18, S * 0.12, -0.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "rgba(59,36,24,0.25)";
    g.beginPath();
    g.ellipse(S * 0.62, S * 0.66, S * 0.26, S * 0.18, -0.5, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.strokeStyle = `rgba(${(INK >> 16) & 255}, ${(INK >> 8) & 255}, ${INK & 255}, 1)`;
    g.lineWidth = 3;
    g.lineJoin = "round";
    path();
    g.stroke();
    this.scene.textures.addCanvas(key, cv);
    return key;
  }
}

function radialPieces(c: [number, number], count: number): [number, number][][] {
  const perim = ([u, v]: [number, number]) => (v <= 1e-6 ? u : u >= 1 - 1e-6 ? 1 + v : v >= 1 - 1e-6 ? 3 - u : 4 - v);
  const corners: [number, [number, number]][] = [[1, [1, 0]], [2, [1, 1]], [3, [0, 1]], [4, [0, 0]]];
  const a0 = Math.random() * Math.PI * 2;
  const ends: { p: [number, number]; t: number }[] = [];
  for (let i = 0; i < count; i++) {
    const a = a0 + ((i + rnd(-0.3, 0.3)) / count) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    const tx = dx > 0 ? (1 - c[0]) / dx : dx < 0 ? -c[0] / dx : Infinity;
    const ty = dy > 0 ? (1 - c[1]) / dy : dy < 0 ? -c[1] / dy : Infinity;
    const t = Math.min(tx, ty);
    const p: [number, number] = [Math.min(1, Math.max(0, c[0] + dx * t)), Math.min(1, Math.max(0, c[1] + dy * t))];
    ends.push({ p, t: perim(p) });
  }
  ends.sort((p, q) => p.t - q.t);
  const out: [number, number][][] = [];
  for (let i = 0; i < count; i++) {
    const a = ends[i]!;
    const b = ends[(i + 1) % count]!;
    const poly: [number, number][] = [c, a.p];
    let tb = b.t;
    if (tb <= a.t) tb += 4;
    for (const [t, corner] of corners) for (const tt of [t, t + 4]) if (tt > a.t && tt < tb) poly.push(corner);
    poly.push(b.p);
    out.push(poly);
  }
  return out;
}
