import * as Phaser from "phaser";
import type { Art } from "./art";

export interface IslandFx {
  kind: "waterfall" | "smoke";
  x: number;
  y: number;
  x2?: number;
  y2?: number;
}

export interface IslandSky {
  night: number;
  weather: string;
}

export const WATERFALL = { streaks: 6, speed: 70, width: 7, seg: 0.4, alpha: 0.8, mist: { every: 0.28, size: [8, 18], life: 1.3, alpha: 0.55 } };
export const SMOKE = { every: 0.7, size: [18, 30], grow: 3, rise: 80, drift: 28, life: 5, alpha: 0.65, tint: 0xd8d2cc, nightTint: 0x6a5c60 };
export const EMBERS = { every: 0.6, burst: [1, 3], speed: [16, 34], life: 1, size: 10, color: 0xffa04a };
export const CLOUDS: Record<string, { count: number; tint: number; alpha: number; size: [number, number]; speed: [number, number] }> = {
  clear: { count: 2, tint: 0xffffff, alpha: 0.8, size: [110, 160], speed: [5, 9] },
  heat: { count: 1, tint: 0xfffaf0, alpha: 0.7, size: [90, 130], speed: [4, 7] },
  cloudy: { count: 6, tint: 0xf2f4f7, alpha: 0.88, size: [140, 220], speed: [6, 11] },
  wind: { count: 4, tint: 0xffffff, alpha: 0.8, size: [110, 180], speed: [18, 28] },
  rain: { count: 7, tint: 0x9ea6b3, alpha: 0.9, size: [170, 250], speed: [8, 13] },
  thunderstorm: { count: 8, tint: 0x6f7686, alpha: 0.93, size: [190, 280], speed: [10, 16] },
  fog: { count: 5, tint: 0xeef1f3, alpha: 0.55, size: [200, 300], speed: [3, 6] },
  frost: { count: 4, tint: 0xe8eefc, alpha: 0.85, size: [140, 210], speed: [5, 9] },
};
export const CLOUD = { puffs: [2, 4], night: 0x3c4660, nightAlpha: 0.6, depth: 6 };
export const BIRDS = {
  every: [6, 13], flock: [2, 5], speed: [46, 70], size: 44, flap: 0.17, bob: 4,
  depth: 7, weather: ["clear", "heat", "cloudy", "wind", "frost"], maxNight: 0.45,
};

interface Mote {
  img: Phaser.GameObjects.Image;
  age: number;
  life: number;
  vx: number;
  vy: number;
  size0: number;
  size1: number;
  alpha: number;
}

interface Cloud {
  x: number;
  y: number;
  parts: { img: Phaser.GameObjects.Image; dx: number; dy: number }[];
  vx: number;
  width: number;
  weather: string;
}

interface Bird {
  img: Phaser.GameObjects.Image;
  x: number;
  y: number;
  vx: number;
  phase: number;
}

const rand = (r: readonly [number, number] | number[]) => r[0]! + Math.random() * (r[1]! - r[0]!);

export class IslandLife {
  private streaks: Phaser.GameObjects.Graphics | null = null;
  private motes: Mote[] = [];
  private clouds: Cloud[] = [];
  private birds: Bird[] = [];
  private timers = { mist: 0, smoke: 0, ember: 0, bird: 3 };
  private puff: string;
  private cloudKeys: string[];
  private smokeKeys: string[];
  private gull: [string, string] | null;
  private dot: string;

  constructor(
    private readonly scene: Phaser.Scene,
    art: Art,
    private readonly fx: IslandFx[],
    private readonly calm: boolean,
  ) {
    this.dot = this.softDot();
    this.puff = art.has("prop_puff") ? art.key("prop_puff") : this.dot;
    this.cloudKeys = [1, 2, 3, 4].map((n) => `map_cloud_${n}`).filter((n) => art.has(n)).map((n) => art.key(n));
    if (this.cloudKeys.length === 0) this.cloudKeys = [this.codeCloud()];
    this.smokeKeys = ["fx_puff_1", "fx_puff_2", "fx_puff_3"].filter((n) => art.has(n)).map((n) => art.key(n));
    if (this.smokeKeys.length === 0) this.smokeKeys = [this.puff];
    this.gull = art.has("prop_gull") && art.has("prop_gull_down") ? [art.key("prop_gull"), art.key("prop_gull_down")] : null;
    if (!calm && fx.some((f) => f.kind === "waterfall")) this.streaks = scene.add.graphics().setDepth(2.5);
  }

  private codeCloud(): string {
    const key = "island-cloud";
    if (!this.scene.textures.exists(key)) {
      const W = 256, H = 160;
      const tex = this.scene.textures.createCanvas(key, W, H)!;
      const c = tex.context;
      const blobs: [number, number, number][] = [[70, 100, 46], [118, 78, 58], [170, 92, 48], [205, 110, 34], [42, 116, 30], [140, 112, 44]];
      const body = new Path2D();
      for (const [x, y, r] of blobs) body.arc(x, y, r, 0, Math.PI * 2);
      c.filter = "blur(2px)";
      c.fillStyle = "#c9d3de";
      c.fill(body);
      c.save();
      c.clip(body);
      c.fillStyle = "#ffffff";
      for (const [x, y, r] of blobs) {
        c.beginPath();
        c.arc(x - r * 0.12, y - r * 0.22, r * 0.92, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
      tex.refresh();
    }
    return key;
  }

  private softDot(): string {
    const key = "island-dot";
    if (!this.scene.textures.exists(key)) {
      const tex = this.scene.textures.createCanvas(key, 64, 64)!;
      const g = tex.context.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.5, "rgba(255,255,255,0.6)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      tex.context.fillStyle = g;
      tex.context.fillRect(0, 0, 64, 64);
      tex.refresh();
    }
    return key;
  }

  update(t: number, dt: number, sky: IslandSky) {
    this.updateClouds(dt, sky);
    if (this.calm) return;
    const dim = 1 - sky.night * 0.45;
    for (const f of this.fx) {
      if (f.kind === "waterfall") this.waterfall(f, t, dt, dim);
      else this.smoke(f, dt, sky);
    }
    this.updateBirds(dt, sky);
    this.motes = this.motes.filter((m) => {
      m.age += dt;
      const k = m.age / m.life;
      if (k >= 1) {
        m.img.destroy();
        return false;
      }
      m.img.x += m.vx * dt;
      m.img.y += m.vy * dt;
      const s = m.size0 + (m.size1 - m.size0) * k;
      m.img.setDisplaySize(s, (s * m.img.height) / m.img.width);
      m.img.setAlpha(m.alpha * Math.min(1, k * 6) * (1 - k));
      return true;
    });
  }

  private mote(key: string, x: number, y: number, o: Omit<Mote, "img" | "age"> & { tint?: number; depth: number; add?: boolean }) {
    const img = this.scene.add.image(x, y, key).setDepth(o.depth).setAlpha(0).setFlipX(Math.random() < 0.5);
    if (o.tint !== undefined) img.setTint(o.tint);
    if (o.add) img.setBlendMode(Phaser.BlendModes.ADD);
    this.motes.push({ img, age: 0, life: o.life, vx: o.vx, vy: o.vy, size0: o.size0, size1: o.size1, alpha: o.alpha });
  }

  private waterfall(f: IslandFx, t: number, dt: number, dim: number) {
    const g = this.streaks!;
    g.clear();
    const x2 = f.x2 ?? f.x, y2 = f.y2 ?? f.y + 30;
    const len = Math.hypot(x2 - f.x, y2 - f.y) || 1;
    const w = WATERFALL;
    for (let k = 0; k < w.streaks; k++) {
      const off = (k / (w.streaks - 1) - 0.5) * w.width;
      const p = ((t * w.speed) / len + k * 0.37) % 1;
      const a = Math.max(0, p - w.seg), b = p;
      g.lineStyle(1.6, 0xffffff, w.alpha * dim * Math.sin(Math.PI * p));
      g.lineBetween(f.x + (x2 - f.x) * a + off, f.y + (y2 - f.y) * a, f.x + (x2 - f.x) * b + off, f.y + (y2 - f.y) * b);
    }
    this.timers.mist -= dt;
    if (this.timers.mist <= 0) {
      this.timers.mist = w.mist.every * (0.6 + Math.random() * 0.8);
      const s = rand(w.mist.size);
      this.mote(this.puff, x2 + (Math.random() - 0.5) * w.width * 2, y2, {
        life: w.mist.life, vx: (Math.random() - 0.5) * 8, vy: -6 - Math.random() * 6, size0: s * 0.5, size1: s * 1.6,
        alpha: w.mist.alpha * dim, tint: 0xffffff, depth: 2.6,
      });
    }
  }

  private smoke(f: IslandFx, dt: number, sky: IslandSky) {
    const s = SMOKE;
    const windy = sky.weather === "wind" || sky.weather === "thunderstorm" ? 2.2 : 1;
    this.timers.smoke -= dt;
    if (this.timers.smoke <= 0) {
      this.timers.smoke = s.every * (0.6 + Math.random() * 0.8);
      const size = rand(s.size);
      const tint = Phaser.Display.Color.Interpolate.ColorWithColor(
        Phaser.Display.Color.ValueToColor(s.tint), Phaser.Display.Color.ValueToColor(s.nightTint), 100, Math.round(sky.night * 100),
      );
      this.mote(this.smokeKeys[Math.floor(Math.random() * this.smokeKeys.length)]!, f.x + (Math.random() - 0.5) * 8, f.y - 4, {
        life: s.life, vx: (s.drift * windy) / s.life, vy: -s.rise / s.life, size0: size, size1: size * s.grow,
        alpha: s.alpha, tint: Phaser.Display.Color.GetColor(tint.r, tint.g, tint.b), depth: 5,
      });
    }
    const e = EMBERS;
    this.timers.ember -= dt;
    if (this.timers.ember <= 0) {
      this.timers.ember = e.every * (0.5 + Math.random());
      const n = Math.round(rand(e.burst));
      for (let i = 0; i < n; i++) {
        this.mote(this.dot, f.x + (Math.random() - 0.5) * 10, f.y, {
          life: e.life * (0.6 + Math.random() * 0.6), vx: (Math.random() - 0.5) * 14, vy: -rand(e.speed), size0: e.size, size1: e.size * 0.4,
          alpha: 0.9, tint: e.color, depth: 5.5, add: true,
        });
      }
    }
  }

  private updateClouds(dt: number, sky: IslandSky) {
    const look = CLOUDS[sky.weather] ?? CLOUDS.clear!;
    const W = this.scene.scale.width;
    if (this.clouds.length === 0) for (let i = 0; i < look.count; i++) this.addCloud(look, sky, Math.random() * W);
    else if (this.clouds.length < look.count && Math.random() < dt * 0.25) this.addCloud(look, sky, null);
    const night = Phaser.Display.Color.ValueToColor(CLOUD.night);
    this.clouds = this.clouds.filter((c) => {
      if (!this.calm) {
        c.x += c.vx * dt;
        for (const p of c.parts) p.img.x = c.x + p.dx;
      }
      const day = Phaser.Display.Color.ValueToColor((CLOUDS[c.weather] ?? look).tint);
      const mix = Phaser.Display.Color.Interpolate.ColorWithColor(day, night, 100, Math.round(sky.night * 100));
      const tint = Phaser.Display.Color.GetColor(mix.r, mix.g, mix.b);
      const alpha = (CLOUDS[c.weather] ?? look).alpha * (1 - sky.night * (1 - CLOUD.nightAlpha));
      for (const p of c.parts) p.img.setTint(tint).setAlpha(alpha);
      if (c.x - c.width > W + 40) {
        for (const p of c.parts) p.img.destroy();
        return false;
      }
      return true;
    });
    // лишние облака (погода прояснилась) просто уплывают: новых не добавляем, пока их больше нужного
  }

  private addCloud(look: (typeof CLOUDS)[string], sky: IslandSky, x: number | null) {
    const H = this.scene.scale.height;
    const width = rand(look.size);
    const y = H * (0.12 + Math.random() * 0.7);
    const puffs = Math.round(rand(CLOUD.puffs));
    const x0 = x ?? -width;
    const parts: Cloud["parts"] = [];
    for (let i = 0; i < puffs; i++) {
      const px = (i / Math.max(1, puffs - 1) - 0.5) * width * 0.55;
      const py = (Math.random() - 0.5) * width * 0.15;
      const s = width * (0.55 + Math.random() * 0.35);
      const flip = Math.random() < 0.5;
      const key = this.cloudKeys[Math.floor(Math.random() * this.cloudKeys.length)]!;
      const img = this.scene.add.image(x0 + px, y + py, key).setFlipX(flip).setDepth(CLOUD.depth);
      img.setDisplaySize(s, (s * img.height) / img.width);
      parts.push({ img, dx: px, dy: py });
    }
    this.clouds.push({ x: x0, y, parts, vx: rand(look.speed), width, weather: sky.weather });
  }

  private updateBirds(dt: number, sky: IslandSky) {
    const b = BIRDS;
    const { width: W, height: H } = this.scene.scale;
    this.timers.bird -= dt;
    if (this.timers.bird <= 0 && this.gull && b.weather.includes(sky.weather) && sky.night < b.maxNight) {
      this.timers.bird = rand(b.every);
      const dir = Math.random() < 0.5 ? 1 : -1;
      const n = Math.round(rand(b.flock));
      const y0 = H * (0.18 + Math.random() * 0.6);
      const speed = rand(b.speed);
      for (let i = 0; i < n; i++) {
        const row = Math.ceil(i / 2), side = i % 2 === 0 ? 1 : -1;
        const x = (dir > 0 ? -40 : W + 40) - dir * row * b.size * 1.3;
        const y = y0 + side * row * b.size * 0.7;
        const img = this.scene.add.image(x, y, this.gull[0]).setDepth(b.depth).setFlipX(dir < 0);
        img.setDisplaySize(b.size, b.size / 2);
        this.birds.push({ img, x, y, vx: dir * speed * (0.95 + Math.random() * 0.1), phase: Math.random() * 10 });
      }
    }
    this.birds = this.birds.filter((bird) => {
      bird.x += bird.vx * dt;
      bird.phase += dt;
      const frame = Math.floor(bird.phase / b.flap) % 2;
      const y = bird.y + Math.sin(bird.phase * 2.2) * b.bob;
      bird.img.setTexture(this.gull![frame]!).setPosition(bird.x, y).setDisplaySize(b.size, b.size / 2);
      if (bird.x < -80 || bird.x > W + 80) {
        bird.img.destroy();
        return false;
      }
      return true;
    });
  }
}
