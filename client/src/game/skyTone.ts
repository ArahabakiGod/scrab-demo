import type { LightSpot } from "./lights";
import { LAMP, lampWobble } from "./lightLook";
import type { Look } from "./look";

export type Rgb = [number, number, number];
export const hex = (c: string): Rgb => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
export const rgbCss = (c: Rgb, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a.toFixed(3)})`;

export const NEUTRAL = { light: 252, amount: 0.004 };

export const SOFT = { lamp: 1, lampAlpha: 0.4, poolMix: 0.35, glow: 0.6 };

const HAZE = { color: [236, 240, 242] as Rgb, top: 0.16, bottom: 0.3 };
const FROST = { color: [232, 242, 255] as Rgb, alpha: 0.7, from: 0.6, rx: 0.75, ry: 0.7 };
const GLARE = { color: [255, 236, 190] as Rgb, alpha: 0.45, rx: 1.1, ry: 0.6 };
const GLOW = { rx: 1.3, ry: 0.75 };

export interface Shown {
  light: Rgb;
  pool: Rgb;
  glow: Rgb;
  glowA: number;
  desat: number;
  haze: number;
  glare: number;
  frost: number;
}

export function shownOf(l: Look): Shown {
  return {
    light: hex(l.light),
    pool: hex(l.poolColor),
    glow: hex(l.glow.color),
    glowA: l.glow.alpha,
    desat: l.fx.desat,
    haze: l.fx.haze,
    glare: l.fx.glare,
    frost: l.fx.frostEdge,
  };
}

export function ease(cur: Shown, to: Shown, k: number) {
  const n = (a: number, b: number) => a + (b - a) * k;
  for (const key of ["light", "pool", "glow"] as const) for (let i = 0; i < 3; i++) cur[key][i] = n(cur[key][i]!, to[key][i]!);
  cur.glowA = n(cur.glowA, to.glowA);
  cur.desat = n(cur.desat, to.desat);
  cur.haze = n(cur.haze, to.haze);
  cur.glare = n(cur.glare, to.glare);
  cur.frost = n(cur.frost, to.frost);
}

export const liveSky: { shown: Shown | null; step: number } = { shown: null, step: 0 };

export interface Tone {
  saturate: number | null;
  base: Rgb | null;
}

export function toneOf(shown: Shown, poolR: number, w: number, h: number): Tone {
  const diag = Math.hypot(w, h);
  const area = (Math.PI * (poolR * diag) ** 2) / Math.max(1, w * h);
  const poolW = Math.min(1, SOFT.poolMix * area);
  const base: Rgb = [0, 1, 2].map((i) => shown.light[i]! + (shown.pool[i]! - shown.light[i]!) * poolW) as Rgb;
  const white = base.every((v) => v >= NEUTRAL.light);
  return { saturate: shown.desat < NEUTRAL.amount ? null : 1 - shown.desat, base: white ? null : base };
}

export const saturateCss = (tone: Tone) => (tone.saturate === null ? "" : `saturate(${tone.saturate.toFixed(3)})`);

export function toneMatrix(base: Rgb): string {
  const [lr, lg, lb] = base.map((v) => (v / 255).toFixed(3));
  return `${lr} 0 0 0 0  0 ${lg} 0 0 0  0 0 ${lb} 0 0  0 0 0 1 0`;
}

export function applyTone(data: Uint8ClampedArray, tone: Tone) {
  if (tone.saturate === null && tone.base === null) return;
  const s = tone.saturate ?? 1;
  const m = [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ];
  const k = tone.base ? tone.base.map((v) => v / 255) : [1, 1, 1];
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    data[i] = (m[0]! * r + m[1]! * g + m[2]! * b) * k[0]!;
    data[i + 1] = (m[3]! * r + m[4]! * g + m[5]! * b) * k[1]!;
    data[i + 2] = (m[6]! * r + m[7]! * g + m[8]! * b) * k[2]!;
  }
}

export interface Stop {
  at: number;
  color: Rgb;
  a: number;
}

export interface Radial {
  x: number;
  y: number;
  rx: number;
  ry: number;
  stops: Stop[];
}

export const radialCss = (g: Radial) =>
  `radial-gradient(ellipse ${Math.round(g.rx)}px ${Math.round(g.ry)}px at ${Math.round(g.x)}px ${Math.round(g.y)}px, ${g.stops.map((s) => `${rgbCss(s.color, s.a)} ${(s.at * 100).toFixed(1)}%`).join(", ")})`;

export function lightRadials(look: Look, shown: Shown, lights: readonly LightSpot[], origin: { left: number; top: number }, step: number, w: number, h: number): Radial[] {
  const lamps: Radial[] = [];
  const halos: Radial[] = [];
  if (look.night > 0.02) {
    lights.forEach((s, i) => {
      const wob = lampWobble(step, i, s.flicker);
      const a = Math.min(1, s.power * wob.power * look.night);
      if (a < 0.02) return;
      const rr = Math.max(4, Math.round(s.r * wob.radius));
      const x = Math.round(s.x - origin.left);
      const y = Math.round(s.y - origin.top);
      const c = hex(s.color);
      const lc: Rgb = [0, 1, 2].map((k) => (255 + (c[k]! - 255) * LAMP.tint) * SOFT.lamp) as Rgb;
      const la = a * SOFT.lampAlpha;
      lamps.push({
        x,
        y,
        rx: rr,
        ry: rr,
        stops: [
          { at: 0, color: lc, a: la },
          { at: LAMP.core, color: lc, a: la },
          { at: 0.55, color: lc, a: la * 0.45 },
          { at: 1, color: lc, a: 0 },
        ],
      });
      if (LAMP.halo > 0) {
        const hr = Math.round(rr * LAMP.haloR);
        halos.push({
          x,
          y,
          rx: hr,
          ry: hr,
          stops: [
            { at: 0, color: c, a: LAMP.halo * a },
            { at: 1, color: c, a: 0 },
          ],
        });
      }
    });
  }
  const out = [...halos, ...lamps];
  if (shown.glare >= NEUTRAL.amount)
    out.push({ x: w, y: 0, rx: w * GLARE.rx, ry: h * GLARE.ry, stops: [{ at: 0, color: GLARE.color, a: GLARE.alpha * shown.glare * SOFT.glow }, { at: 0.7, color: GLARE.color, a: 0 }, { at: 1, color: GLARE.color, a: 0 }] });
  if (shown.glowA >= NEUTRAL.amount)
    out.push({ x: look.glow.side === "left" ? 0 : w, y: 0, rx: w * GLOW.rx, ry: h * GLOW.ry, stops: [{ at: 0, color: shown.glow, a: shown.glowA * SOFT.glow }, { at: 1, color: shown.glow, a: 0 }] });
  return out;
}

export function hazeAlphas(shown: Shown): { color: Rgb; top: number; bottom: number } | null {
  return shown.haze < NEUTRAL.amount ? null : { color: HAZE.color, top: HAZE.top * shown.haze, bottom: HAZE.bottom * shown.haze };
}

export function frostRadial(shown: Shown, w: number, h: number): Radial | null {
  if (shown.frost < NEUTRAL.amount) return null;
  return {
    x: w / 2,
    y: h / 2,
    rx: w * FROST.rx,
    ry: h * FROST.ry,
    stops: [
      { at: 0, color: FROST.color, a: 0 },
      { at: FROST.from, color: FROST.color, a: 0 },
      { at: 1, color: FROST.color, a: FROST.alpha * shown.frost },
    ],
  };
}
