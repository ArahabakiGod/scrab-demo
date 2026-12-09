import type { SeasonId } from "@scrab/shared/data";
import type { Screen } from "../state/store";

type Rgb = [number, number, number];

const LIGHT_KEYS: [hour: number, color: string][] = [
  [0, "#3f4f94"],
  [4.6, "#3f4f94"],
  [5.4, "#7c7cb8"],
  [6.2, "#ffd0d0"],
  [7.3, "#fff4e6"],
  [8.5, "#ffffff"],
  [17.6, "#ffffff"],
  [19.2, "#ffe8c6"],
  [20.4, "#ffbb8c"],
  [21.4, "#9a8abd"],
  [22.4, "#3f4f94"],
  [24, "#3f4f94"],
];

const GLOW_KEYS: [hour: number, color: string, alpha: number][] = [
  [0, "#000000", 0],
  [5.2, "#000000", 0],
  [6.1, "#ff8fa0", 0.42],
  [7.6, "#ffd6a0", 0],
  [18.8, "#ffd6a0", 0],
  [20.2, "#ff8a4a", 0.42],
  [21.6, "#7a5aa0", 0],
  [24, "#000000", 0],
];

const SCREEN_LIGHT: Record<Screen, number> = { home: 1, hub: 0.8, dig: 0.62 };

const NIGHT_POOL: Record<Screen, { x: number; y: number; r: number; power: number }> = {
  home: { x: 0.5, y: 0.64, r: 0.3, power: 0.7 },
  hub: { x: 0.5, y: 0.55, r: 0.45, power: 0.4 },
  dig: { x: 0.5, y: 0.45, r: 0.45, power: 0.75 },
};
const MIN_LIGHT: Record<Screen, number> = { home: 0.3, hub: 0.45, dig: 0.55 };

const POOL_COLOR = "#ffdcae";

export interface WeatherLook {
  tint?: string;
  desat?: number;
  haze?: number;
  glare?: number;
  frostEdge?: number;
  rain?: number;
  snow?: number;
  wind?: number;
  clouds?: number;
  fog?: number;
  lightning?: boolean;
}

export const WEATHER_LOOKS: Record<string, WeatherLook> = {
  clear: {},
  cloudy: { tint: "#e2e5ec", desat: 0.2, clouds: 1 },
  heat: { tint: "#fff0d4", glare: 1 },
  rain: { tint: "#b6bfcf", desat: 0.35, rain: 0.7, clouds: 0.6 },
  wind: { tint: "#f4f4f2", wind: 1, clouds: 0.4 },
  fog: { tint: "#eef1f3", desat: 0.35, haze: 1, fog: 1 },
  thunderstorm: { tint: "#8f97ad", desat: 0.5, rain: 1, clouds: 1, lightning: true, wind: 0.4 },
  frost: { tint: "#e2ebff", desat: 0.15, snow: 0.6, frostEdge: 1 },
};

const FIREFLIES_BY_WEATHER: Record<string, number> = { clear: 1, heat: 1, cloudy: 0.5 };
const FIREFLIES_SCREEN: Record<Screen, number> = { home: 0, hub: 0.7, dig: 0.35 };
const INDOOR: Record<Screen, boolean> = { home: true, hub: false, dig: false };

export interface Look {
  hour: number;
  weather: string;
  light: string;
  poolColor: string;
  pool: { x: number; y: number; r: number };
  glow: { color: string; alpha: number; side: "left" | "right" };
  night: number;
  fireflies: number;
  fx: Required<Omit<WeatherLook, "tint" | "lightning">> & { lightning: boolean };
}

const hex = (c: string): Rgb => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const toHex = (c: Rgb): string => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: Rgb, b: Rgb): Rgb => [(a[0] * b[0]) / 255, (a[1] * b[1]) / 255, (a[2] * b[2]) / 255];
const WHITE: Rgb = [255, 255, 255];
const lum = (c: Rgb) => (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255;
function floorLight(c: Rgb, min: number): Rgb {
  const l = lum(c);
  if (l >= min || l <= 0) return c;
  return mix(c, WHITE, (min - l) / (1 - l));
}

function keyed<K extends readonly [number, ...unknown[]]>(keys: K[], hour: number): { a: K; b: K; t: number } {
  const h = ((hour % 24) + 24) % 24;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1]!;
    const b = keys[i]!;
    if (h <= b[0]) return { a, b, t: b[0] === a[0] ? 0 : (h - a[0]) / (b[0] - a[0]) };
  }
  const last = keys[keys.length - 1]!;
  return { a: last, b: last, t: 0 };
}

export function lightAt(hour: number): Rgb {
  const { a, b, t } = keyed(LIGHT_KEYS, hour);
  return mix(hex(a[1]), hex(b[1]), t);
}

const NIGHT_RGB = hex(LIGHT_KEYS[0]![1]);
function nightness(light: Rgb): number {
  return Math.max(0, Math.min(1, (1 - lum(light)) / (1 - lum(NIGHT_RGB))));
}

export function computeLook(hour: number, weather: string, screen: Screen): Look {
  const w = WEATHER_LOOKS[weather] ?? {};
  const strength = SCREEN_LIGHT[screen];
  const raw = lightAt(hour);
  const night = nightness(raw);
  const light = floorLight(mul(mix(WHITE, raw, strength), w.tint ? mix(WHITE, hex(w.tint), strength) : WHITE), MIN_LIGHT[screen]);
  const p = NIGHT_POOL[screen];
  const pool = mix(light, mul(hex(POOL_COLOR), w.tint ? hex(w.tint) : WHITE), night * p.power);
  const g = keyed(GLOW_KEYS, hour);
  const glowColor = mix(hex(g.a[1]), hex(g.b[1]), g.t);
  const overcast = (w.desat ?? 0) * 1.6;
  const glowAlpha = (g.a[2] + (g.b[2] - g.a[2]) * g.t) * strength * Math.max(0, 1 - overcast);
  return {
    hour,
    weather,
    light: toHex(light),
    poolColor: toHex(pool),
    pool: { x: p.x, y: p.y, r: p.r },
    glow: { color: toHex(glowColor), alpha: glowAlpha, side: hour < 12 ? "left" : "right" },
    night,
    fireflies: night * (FIREFLIES_BY_WEATHER[weather] ?? 0) * FIREFLIES_SCREEN[screen],
    fx: INDOOR[screen] ? indoorFx(w, strength) : {
      desat: (w.desat ?? 0) * strength,
      haze: (w.haze ?? 0) * (1 - night * 0.6),
      glare: (w.glare ?? 0) * (1 - night),
      frostEdge: w.frostEdge ?? 0,
      rain: w.rain ?? 0,
      snow: w.snow ?? 0,
      wind: w.wind ?? 0,
      clouds: (w.clouds ?? 0) * (1 - night * 0.7),
      fog: w.fog ?? 0,
      lightning: w.lightning ?? false,
    },
  };
}

function indoorFx(w: WeatherLook, strength: number): Look["fx"] {
  return { desat: (w.desat ?? 0) * strength, haze: 0, glare: 0, frostEdge: 0, rain: 0, snow: 0, wind: 0, clouds: 0, fog: 0, lightning: w.lightning ?? false };
}


const SUN = {
  rise: 6,
  set: 20.8,
  noon: { winter: 30, spring: 50, summer: 66, autumn: 42 } as Record<SeasonId, number>,
  angle: { rise: 65, noon: 5, set: -55 },
};
const SHADOW_LEN = { min: 0.3, max: 1.4 };
const SHADOW_BY_WEATHER: Record<string, { alpha: number; sharp: number; cast: number }> = {
  clear: { alpha: 0.42, sharp: 1, cast: 1 },
  heat: { alpha: 0.48, sharp: 1, cast: 1 },
  wind: { alpha: 0.4, sharp: 0.85, cast: 1 },
  frost: { alpha: 0.36, sharp: 0.9, cast: 1 },
  cloudy: { alpha: 0.26, sharp: 0.15, cast: 0.2 },
  rain: { alpha: 0.24, sharp: 0, cast: 0.08 },
  fog: { alpha: 0.2, sharp: 0, cast: 0 },
  thunderstorm: { alpha: 0.22, sharp: 0, cast: 0.05 },
};
const SHADOW_NIGHT = { alpha: 0.24, sharp: 0, len: 0.1 };
const SHADOW_CONTACT_LEN = 0.12;

export interface ShadowLook {
  dx: number;
  dy: number;
  len: number;
  alpha: number;
  sharp: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function computeShadow(hour: number, weather: string, seasonId: SeasonId): ShadowLook {
  const w = SHADOW_BY_WEATHER[weather] ?? SHADOW_BY_WEATHER.clear!;
  const h = ((hour % 24) + 24) % 24;
  const frac = (h - SUN.rise) / (SUN.set - SUN.rise);
  const elev = Math.sin(Math.PI * Math.max(0, Math.min(1, frac))) * SUN.noon[seasonId] * (frac > 0 && frac < 1 ? 1 : 0);
  const sun = frac <= 0 || frac >= 1 ? 0 : smooth(0, 6, elev);
  const f = Math.max(0, Math.min(1, frac));
  const A = SUN.angle;
  const deg = f < 0.5 ? A.rise + (A.noon - A.rise) * (f / 0.5) : A.noon + (A.set - A.noon) * ((f - 0.5) / 0.5);
  const dx = Math.sin((deg * Math.PI) / 180);
  const dy = Math.cos((deg * Math.PI) / 180);
  const castLen = Math.min(SHADOW_LEN.max, Math.max(SHADOW_LEN.min, 1 / Math.tan((Math.max(elev, 1) * Math.PI) / 180)));
  const dayLen = SHADOW_CONTACT_LEN + (castLen - SHADOW_CONTACT_LEN) * w.cast;
  const ndx = dx * sun;
  const ndy = dy * sun + (1 - sun);
  const nl = Math.hypot(ndx, ndy) || 1;
  return {
    dx: ndx / nl,
    dy: ndy / nl,
    len: SHADOW_NIGHT.len + (dayLen - SHADOW_NIGHT.len) * sun,
    alpha: SHADOW_NIGHT.alpha + (w.alpha - SHADOW_NIGHT.alpha) * sun,
    sharp: w.sharp * sun,
  };
}
