import { thunder } from "./weatherSound";

export const DENSITY = { rain: 60, snow: 34, leaves: 2.8, streaks: 3.4, fireflies: 4.5, splash: 36 };
export const RAIN = {
  speed: [820, 1150],
  len: [16, 28],
  slant: 0.2,
  windSlant: 0.3,
  color: "rgba(176,196,232,0.8)",
  width: 1.4,
  splash: { rx: 9, ry: 4, from: 0.22, period: [0.9, 1.8], alpha: 0.7, width: 1 },
};
export const SNOW = { speed: [28, 62], size: [3, 5], sway: 14, swayRate: 1.3, color: "rgba(255,255,255,0.9)" };
export const WIND = {
  speed: [360, 570],
  len: [70, 160],
  bend: 4,
  width: 1.8,
  color: "rgba(255,255,255,0.75)",
  leafSpeed: [170, 290],
  leaf: 6,
  leafColors: [0x7fae4a, 0xa7c25a, 0xd8b65a, 0xc98a4a],
};
export const CLOUDS = { count: 4, width: [0.7, 1.1], speed: [7, 13], alpha: 0.16, color: 0x24304e };
export const FOG = { count: 6, width: [0.9, 1.5], speed: [5, 11], alpha: 0.32, color: 0xf3f5f6 };
export const FIREFLY = { glow: 22, wander: 34, wanderTime: [6, 11], blinkTime: [2.2, 4.2] };
const LIGHTNING = { gap: [5, 13], flash: 0.38 };
const EASE = 0.7;

export interface FxTargets {
  rain: number;
  snow: number;
  wind: number;
  clouds: number;
  fog: number;
  fireflies: number;
  lightning: boolean;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class WeatherFx {
  readonly amt: FxTargets = { rain: 0, snow: 0, wind: 0, clouds: 0, fog: 0, fireflies: 0, lightning: false };
  target: FxTargets = { ...this.amt };
  flash = 0;
  private nextBolt = 3;
  private flicker = -1;
  private idle = true;
  get isIdle(): boolean {
    return this.idle;
  }
  get flashAlpha(): number {
    return this.flash > 0.01 ? this.flash * LIGHTNING.flash : 0;
  }

  setTargets(t: FxTargets) {
    this.target = t;
  }

  snap() {
    Object.assign(this.amt, this.target);
  }

  frame(dtRaw: number) {
    const dt = Math.min(0.05, dtRaw);
    const e = Math.min(1, dt * EASE);
    const a = this.amt;
    const t = this.target;
    a.rain += (t.rain - a.rain) * e;
    a.snow += (t.snow - a.snow) * e;
    a.wind += (t.wind - a.wind) * e;
    a.clouds += (t.clouds - a.clouds) * e;
    a.fog += (t.fog - a.fog) * e;
    a.fireflies += (t.fireflies - a.fireflies) * e;
    a.lightning = t.lightning;
    this.lightning(a.lightning, dt);
    this.idle = !(a.rain > 0.004 || a.snow > 0.004 || a.wind > 0.004 || a.clouds > 0.004 || a.fog > 0.004);
  }

  private lightning(on: boolean, dt: number) {
    if (on) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.flash = 1;
        thunder();
        this.flicker = 0.14;
        this.nextBolt = rnd(LIGHTNING.gap[0]!, LIGHTNING.gap[1]!);
      }
      if (this.flicker > 0) {
        this.flicker -= dt;
        if (this.flicker <= 0) this.flash = Math.max(this.flash, 0.8);
      }
    }
    if (this.flash > 0.01) this.flash *= Math.exp(-dt * 6);
    else this.flash = 0;
  }
}

export const weatherFx = new WeatherFx();
