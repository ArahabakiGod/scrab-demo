import * as Phaser from "phaser";

export interface ShineSpot {
  cell: number;
  x: number;
  y: number;
}

const SHINE = {
  halo: { r: 0.42, pulse: 0.14, periodMs: 1600, alpha: [0.25, 0.6] },
  star: { r: 0.3, pulse: 0.22, swing: 14, periodMs: 1100 },
  spark: { everyMs: 520, spread: 0.4, size: 0.11, lifeMs: 650, rise: 0.22 },
} as const;

const TEX_STAR = "shine-fx-star";
const TEX_GLOW = "shine-fx-glow";
const TEX_SIZE = 64;

interface Spark {
  img: Phaser.GameObjects.Image;
  age: number;
  x: number;
  y: number;
}

interface Live {
  halo: Phaser.GameObjects.Image;
  star: Phaser.GameObjects.Image;
  sparks: Spark[];
  phase: number;
  nextSpark: number;
  x: number;
  y: number;
}

function ensureTextures(scene: Phaser.Scene) {
  const h = TEX_SIZE / 2;
  if (!scene.textures.exists(TEX_STAR)) {
    const tex = scene.textures.createCanvas(TEX_STAR, TEX_SIZE, TEX_SIZE)!;
    const ctx = tex.getContext();
    const fill = ctx.createRadialGradient(h, h, 0, h, h, h);
    fill.addColorStop(0, "#ffffff");
    fill.addColorStop(0.35, "#fff3b0");
    fill.addColorStop(1, "#f5b82e");
    ctx.fillStyle = fill;
    ctx.strokeStyle = "#c98f1c";
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    const s = h - 4;
    const k = s * 0.16;
    ctx.beginPath();
    ctx.moveTo(h, h - s);
    ctx.quadraticCurveTo(h + k, h - k, h + s, h);
    ctx.quadraticCurveTo(h + k, h + k, h, h + s);
    ctx.quadraticCurveTo(h - k, h + k, h - s, h);
    ctx.quadraticCurveTo(h - k, h - k, h, h - s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    tex.refresh();
  }
  if (!scene.textures.exists(TEX_GLOW)) {
    const tex = scene.textures.createCanvas(TEX_GLOW, TEX_SIZE, TEX_SIZE)!;
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, "rgba(255, 252, 220, 1)");
    g.addColorStop(0.45, "rgba(255, 240, 170, 0.55)");
    g.addColorStop(1, "rgba(255, 236, 160, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
    tex.refresh();
  }
}

export class ShineFx {
  private live = new Map<number, Live>();
  private time = 0;
  private last: number | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth: number,
    private readonly cell: number,
    private readonly calm: boolean,
  ) {
    ensureTextures(scene);
  }

  sync(spots: readonly ShineSpot[]) {
    const keep = new Set(spots.map((s) => s.cell));
    for (const [cell, l] of this.live) if (!keep.has(cell)) this.drop(cell, l);
    for (const s of spots) {
      const l = this.live.get(s.cell);
      if (l) {
        l.x = s.x;
        l.y = s.y;
        l.halo.setPosition(s.x, s.y);
        l.star.setPosition(s.x, s.y);
        continue;
      }
      const halo = this.scene.add.image(s.x, s.y, TEX_GLOW).setDepth(this.depth);
      const star = this.scene.add.image(s.x, s.y, TEX_STAR).setDepth(this.depth + 0.01);
      this.live.set(s.cell, { halo, star, sparks: [], phase: (s.cell * 0.618) % 1, nextSpark: (s.cell * 137) % SHINE.spark.everyMs, x: s.x, y: s.y });
    }
    this.update(this.scene.time.now);
  }

  update(now: number) {
    const delta = this.last === null ? 0 : Math.max(0, Math.min(1000, now - this.last));
    this.last = now;
    this.time = now;
    const C = this.cell;
    for (const l of this.live.values()) {
      const wave = (period: number) => (this.calm ? 0 : Math.sin(((this.time / period + l.phase) % 1) * Math.PI * 2));
      const halo = wave(SHINE.halo.periodMs);
      l.halo.setScale(((2 * SHINE.halo.r * C) / TEX_SIZE) * (1 + SHINE.halo.pulse * halo));
      const [a0, a1] = SHINE.halo.alpha;
      l.halo.setAlpha(a0 + ((a1 - a0) * (halo + 1)) / 2);
      const star = wave(SHINE.star.periodMs);
      l.star.setScale(((2 * SHINE.star.r * C) / TEX_SIZE) * (1 + SHINE.star.pulse * star));
      l.star.setAngle(SHINE.star.swing * star);
      if (this.calm) continue;
      l.nextSpark -= delta;
      if (l.nextSpark <= 0) {
        l.nextSpark += SHINE.spark.everyMs * (0.6 + Math.random() * 0.8);
        const a = Math.random() * Math.PI * 2;
        const d = (0.35 + 0.65 * Math.random()) * SHINE.spark.spread * C;
        const x = l.x + Math.cos(a) * d;
        const y = l.y + Math.sin(a) * d * 0.7;
        const img = this.scene.add.image(x, y, TEX_STAR).setDepth(this.depth + 0.02).setAlpha(0);
        l.sparks.push({ img, age: 0, x, y });
      }
      for (let i = l.sparks.length - 1; i >= 0; i--) {
        const sp = l.sparks[i]!;
        sp.age += delta;
        const k = sp.age / SHINE.spark.lifeMs;
        if (k >= 1) {
          sp.img.destroy();
          l.sparks.splice(i, 1);
          continue;
        }
        const bloom = Math.sin(k * Math.PI);
        sp.img.setAlpha(bloom);
        sp.img.setScale(((2 * SHINE.spark.size * C) / TEX_SIZE) * (0.4 + 0.6 * bloom));
        sp.img.setPosition(sp.x, sp.y - SHINE.spark.rise * C * k);
      }
    }
  }

  destroy() {
    for (const [cell, l] of this.live) this.drop(cell, l);
  }

  private drop(cell: number, l: Live) {
    l.halo.destroy();
    l.star.destroy();
    for (const sp of l.sparks) sp.img.destroy();
    this.live.delete(cell);
  }
}
