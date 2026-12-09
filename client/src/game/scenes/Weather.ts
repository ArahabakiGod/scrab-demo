import * as Phaser from "phaser";
import { useHub } from "../../state/hub";
import { useGame } from "../../state/store";
import { CLOUDS, DENSITY, FOG, RAIN, SNOW, WIND, weatherFx } from "../weatherFx";

const TIERS = 3;
const SLANT_STEP = 0.03;
const BLOB = { w: 256, h: 128 };
const ORDER = { clouds: 0, fog: 1, streaks: 2, leaves: 3, snow: 4, rain: 5, splash: 6 };

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const range = (r: number[]) => rnd(r[0]!, r[1]!);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

interface Anim {
  base: number;
  amplitude: number;
  duration: number;
  delay?: number;
  ease?: string;
  yoyo?: boolean;
}
const line = (base: number, amplitude: number, duration: number, delay = 0): Anim => ({ base, amplitude, duration, delay, ease: "Linear", yoyo: false });
const swing = (base: number, amplitude: number, duration: number, delay: number, ease = "Sine.easeInOut"): Anim => ({ base, amplitude, duration, delay, ease, yoyo: true });

interface Group {
  layers: Phaser.GameObjects.SpriteGPULayer[];
  alpha: number;
}

export class Weather extends Phaser.Scene {
  private groups: Partial<Record<keyof typeof ORDER, Group>> = {};
  private u = 1;
  private W = 1;
  private H = 1;
  private cssW = 1;
  private cssH = 1;
  private dirty = true;
  private slant = RAIN.slant;

  constructor() {
    super({ key: "Weather" });
  }

  create() {
    this.input.enabled = false;
    this.dirty = true;
    this.scale.on(Phaser.Scale.Events.RESIZE, this.markDirty, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.markDirty, this);
      this.clear();
    });
  }

  private markDirty() {
    this.dirty = true;
  }

  update() {
    const fx = weatherFx;
    if (this.dirty) {
      this.dirty = false;
      this.build();
    }
    const slant = RAIN.slant + fx.target.wind * RAIN.windSlant;
    if (Math.abs(slant - this.slant) > SLANT_STEP && fx.amt.rain + fx.target.rain > 0.004) {
      this.slant = slant;
      this.buildRain();
    }
    this.sys.setVisible(!fx.isIdle);
    if (fx.isIdle) return;
    const a = fx.amt;
    this.fade("rain", a.rain);
    const world = useGame.getState().screen === "hub" && useHub.getState().view === "island";
    this.fade("splash", world ? 0 : a.rain);
    this.fade("snow", a.snow);
    this.fade("streaks", a.wind);
    this.fade("leaves", a.wind);
    this.fade("clouds", a.clouds);
    this.fade("fog", a.fog);
  }

  private fade(name: keyof typeof ORDER, amount: number) {
    const g = this.groups[name];
    if (!g) return;
    g.layers.forEach((layer, t) => {
      const v = clamp01(amount * g.layers.length - t);
      layer.setVisible(v > 0.003);
      layer.setAlpha(v * g.alpha);
    });
  }

  private clear() {
    for (const g of Object.values(this.groups)) g?.layers.forEach((l) => l.destroy());
    this.groups = {};
  }

  private build() {
    this.clear();
    const canvas = this.game.canvas;
    this.W = this.scale.width;
    this.H = this.scale.height;
    this.cssW = Math.max(1, canvas.clientWidth || this.scale.displaySize.width);
    this.cssH = Math.max(1, canvas.clientHeight || this.scale.displaySize.height);
    this.u = this.W / this.cssW;
    this.slant = RAIN.slant + weatherFx.target.wind * RAIN.windSlant;
    this.buildBlobs("clouds", CLOUDS.count, CLOUDS.width, CLOUDS.speed, CLOUDS.alpha, CLOUDS.color);
    this.buildBlobs("fog", FOG.count, FOG.width, FOG.speed, FOG.alpha, FOG.color);
    this.buildStreaks();
    this.buildLeaves();
    this.buildSnow();
    this.buildRain();
    this.buildSplash();
  }

  private count(density: number): number {
    return Math.round(density * ((this.cssW * this.cssH) / 100_000));
  }

  private tex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): string {
    const tm = this.textures;
    if (tm.exists(key)) tm.remove(key);
    const t = tm.createCanvas(key, Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)))!;
    draw(t.context);
    t.refresh();
    return key;
  }

  private drop(name: keyof typeof ORDER) {
    this.groups[name]?.layers.forEach((l) => l.destroy());
    delete this.groups[name];
  }

  private group(name: keyof typeof ORDER, key: string, n: number, alpha: number, add: (layer: Phaser.GameObjects.SpriteGPULayer, i: number) => void) {
    const per = Math.ceil(n / TIERS) + 1;
    const layers = Array.from({ length: TIERS }, () => {
      const l = this.add.spriteGPULayer(key, per);
      l.setDepth(ORDER[name]);
      l.setVisible(false);
      return l;
    });
    for (let i = 0; i < n; i++) add(layers[i % TIERS]!, i);
    this.groups[name] = { layers, alpha };
  }

  private buildBlobs(name: "clouds" | "fog", count: number, widths: number[], speeds: number[], alpha: number, color: number) {
    const { u, W, H } = this;
    const key = this.tex(`wx_${name}`, BLOB.w, BLOB.h, (g) => {
      const puffs = name === "clouds" ? 7 : 9;
      for (let i = 0; i < puffs; i++) {
        const x = 50 + Math.random() * 156;
        const y = 50 + Math.random() * 28;
        const r = 30 + Math.random() * 26;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        g.globalAlpha = 0.55;
        g.fillStyle = grad;
        g.fillRect(0, 0, BLOB.w, BLOB.h);
      }
    });
    this.group(name, key, count, alpha, (layer) => {
      const s = range(widths) * this.cssW * u;
      const dur = ((W + s) / (range(speeds) * u)) * 1000;
      layer.addMember({
        x: line(-s, W + s, dur, rnd(0, dur)),
        y: rnd(0, H),
        originX: 0,
        scaleX: s / BLOB.w,
        scaleY: s / BLOB.w,
        tintTopLeft: color,
        tintTopRight: color,
        tintBottomLeft: color,
        tintBottomRight: color,
      });
    });
  }

  private buildStreaks() {
    const { u, W, H } = this;
    const L = WIND.len[1]! * u;
    const bend = WIND.bend * u;
    const lw = WIND.width * u;
    const key = this.tex("wx_streak", L, bend * 2 + lw * 2 + 2, (g) => {
      const cy = bend + lw + 1;
      g.strokeStyle = WIND.color;
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(0, cy + bend * 0.3);
      g.quadraticCurveTo(L / 2, cy + bend, L, cy);
      g.stroke();
    });
    this.group("streaks", key, this.count(DENSITY.streaks), 1, (layer) => {
      const len = range(WIND.len) * u;
      const dur = ((W + len) / (range(WIND.speed) * u)) * 1000;
      const delay = rnd(0, dur);
      layer.addMember({
        x: line(0, W + len, dur, delay),
        y: swing(rnd(0, H), 20 * u, rnd(3000, 6000), rnd(0, 6000)),
        alpha: swing(0, 1, dur / 2, delay, "Sine.easeOut"),
        originX: 1,
        scaleX: len / L,
        scaleY: Math.random() < 0.5 ? 1 : -1,
      });
    });
  }

  private buildLeaves() {
    const { u, W, H } = this;
    const leaf = WIND.leaf * u;
    const key = this.tex("wx_leaf", leaf * 1.5 + 2, leaf * 0.76 + 2, (g) => {
      g.fillStyle = "#fff";
      g.beginPath();
      g.ellipse(leaf * 0.75 + 1, leaf * 0.38 + 1, leaf * 0.75, leaf * 0.38, 0, 0, Math.PI * 2);
      g.fill();
    });
    this.group("leaves", key, this.count(DENSITY.leaves), 1, (layer) => {
      const dur = ((W + 16 * u) / (range(WIND.leafSpeed) * u)) * 1000;
      const color = WIND.leafColors[Math.floor(Math.random() * WIND.leafColors.length)]!;
      layer.addMember({
        x: line(-8 * u, W + 16 * u, dur, rnd(0, dur)),
        y: swing(rnd(0, H) - 13 * u, 26 * u, 1050, rnd(0, 2100)),
        rotation: line(rnd(0, Math.PI * 2), Math.PI * 2, 2730, rnd(0, 2730)),
        scaleY: swing(0.15, 0.85, 224, rnd(0, 450), "Sine.easeOut"),
        tintTopLeft: color,
        tintTopRight: color,
        tintBottomLeft: color,
        tintBottomRight: color,
      });
    });
  }

  private buildSnow() {
    const { u, W, H } = this;
    const px = 4;
    const key = this.tex("wx_flake", px * u, px * u, (g) => {
      g.fillStyle = SNOW.color;
      g.fillRect(0, 0, px * u, px * u);
    });
    const swayFull = ((2 * SNOW.sway * 0.8) / SNOW.swayRate) * u;
    const swayHalf = (Math.PI / SNOW.swayRate) * 1000;
    this.group("snow", key, this.count(DENSITY.snow), 1, (layer) => {
      const size = Math.round(range(SNOW.size));
      const dur = ((H + 8 * u) / (range(SNOW.speed) * u)) * 1000;
      layer.addMember({
        x: swing(rnd(0, W) - swayFull / 2, swayFull, swayHalf, rnd(0, swayHalf * 2)),
        y: line(-4 * u, H + 8 * u, dur, rnd(0, dur)),
        scaleX: size / px,
        scaleY: size / px,
      });
    });
  }

  private buildRain() {
    this.drop("rain");
    const { u, W, H, slant } = this;
    const lw = RAIN.width * u;
    const L = RAIN.len[1]! * u;
    const key = this.tex("wx_drop", lw + 2, L, (g) => {
      g.fillStyle = RAIN.color;
      g.fillRect((lw + 2 - lw) / 2, 0, lw, L);
    });
    this.group("rain", key, this.count(DENSITY.rain), 1, (layer) => {
      const len = range(RAIN.len) * u;
      const path = H + len * 2;
      const dur = (path / (range(RAIN.speed) * u)) * 1000;
      const delay = rnd(0, dur);
      layer.addMember({
        x: line(rnd(-path * slant, W), path * slant, dur, delay),
        y: line(-len, path, dur, delay),
        rotation: -Math.atan(slant),
        originY: 1,
        scaleY: len / L,
      });
    });
  }

  private buildSplash() {
    const { u, W, H } = this;
    const S = RAIN.splash;
    const lw = S.width * u;
    const rx = S.rx * u;
    const ry = S.ry * u;
    const key = this.tex("wx_ring", rx * 2 + lw * 2 + 2, ry * 2 + lw * 2 + 2, (g) => {
      g.strokeStyle = "#" + RAIN.color.match(/\d+/g)!.slice(0, 3).map((v) => Number(v).toString(16).padStart(2, "0")).join("");
      g.lineWidth = lw;
      g.beginPath();
      g.ellipse(rx + lw + 1, ry + lw + 1, rx, ry, 0, 0, Math.PI * 2);
      g.stroke();
    });
    this.group("splash", key, this.count(DENSITY.splash), S.alpha, (layer) => {
      const dur = range(S.period) * 1000;
      const delay = rnd(0, dur);
      layer.addMember({
        x: rnd(0, W),
        y: rnd(0, H),
        scaleX: { base: S.from, amplitude: 1 - S.from, duration: dur, delay, ease: "Expo.easeOut", yoyo: false },
        scaleY: { base: S.from, amplitude: 1 - S.from, duration: dur, delay, ease: "Expo.easeOut", yoyo: false },
        alpha: { base: 1, amplitude: -1, duration: dur, delay, ease: "Expo.easeOut", yoyo: false },
      });
    });
  }
}
