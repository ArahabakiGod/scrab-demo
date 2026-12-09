import { blip, noiseHit, rand, slide, woodKnock } from "./sfx";
import { markCue, sfxContext } from "./audioCore";

const UI_LEVEL = 1;

const MIN_GAP_MS = 60;

const lastPlayed = new Map<string, number>();

function start(name: string, gapMs = MIN_GAP_MS): { c: AudioContext; t: number } | null {
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -Infinity) < gapMs) return null;
  lastPlayed.set(name, now);
  if (name !== "tap") markCue();
  const c = sfxContext();
  return c ? { c, t: c.currentTime } : null;
}

const v = (x: number) => x * UI_LEVEL;


export type TapKind = "soft" | "close" | "tab" | "confirm" | "danger" | "on" | "off";

const TAPS: Record<TapKind, (c: AudioContext, t: number) => void> = {
  soft: (c, t) => {
    blip(c, 560 * rand(0.96, 1.04), t, 0.06, v(0.03), "triangle");
    noiseHit(c, { type: "lowpass", freq: 1200, q: 0.7, start: t, attack: 0.002, length: 0.03, volume: v(0.006) });
  },
  close: (c, t) => slide(c, 540, 380, 0.09, v(0.032), "sine", t),
  tab: (c, t) => {
    noiseHit(c, { type: "bandpass", freq: 2400 * rand(0.9, 1.1), q: 0.8, start: t, attack: 0.008, length: 0.06, volume: v(0.012), sweepTo: 3400 });
    blip(c, 720, t + 0.01, 0.05, v(0.018), "triangle");
  },
  confirm: (c, t) => {
    blip(c, 587, t, 0.09, v(0.032), "triangle");
    blip(c, 880, t + 0.06, 0.13, v(0.03), "triangle");
  },
  danger: (c, t) => woodKnock(c, t, 0.8, v(0.028)),
  on: (c, t) => {
    blip(c, 660, t, 0.06, v(0.028), "triangle");
    blip(c, 990, t + 0.05, 0.09, v(0.026), "triangle");
  },
  off: (c, t) => {
    blip(c, 880, t, 0.06, v(0.026), "triangle");
    blip(c, 587, t + 0.05, 0.09, v(0.024), "triangle");
  },
};

export function tap(kind: TapKind = "soft"): void {
  const s = start("tap");
  if (s) TAPS[kind](s.c, s.t);
}

export function volumePreview(): void {
  const s = start("volume", 140);
  if (s) blip(s.c, 660, s.t, 0.12, v(0.05), "triangle");
}

export function deny(): void {
  const s = start("deny", 200);
  if (!s) return;
  blip(s.c, 392, s.t, 0.1, v(0.03), "triangle");
  blip(s.c, 330, s.t + 0.09, 0.16, v(0.03), "triangle");
}


function crinkle(c: AudioContext, t: number, count: number, spread: number, volume: number) {
  for (let i = 0; i < count; i++) {
    noiseHit(c, { type: "bandpass", freq: rand(3000, 5600), q: 3, start: t + rand(0, spread), attack: 0.001, length: rand(0.008, 0.016), volume: volume * rand(0.6, 1) });
  }
}

function page(c: AudioContext, t: number, volume: number) {
  noiseHit(c, { type: "bandpass", freq: 1300 * rand(0.92, 1.08), q: 0.7, start: t, attack: 0.03, length: 0.17, volume, sweepTo: 3200 });
  crinkle(c, t + 0.02, 3, 0.1, volume * 0.5);
}

export function pageFlip(): void {
  const s = start("page", 90);
  if (s) page(s.c, s.t, v(0.016));
}

export function bookOpen(): void {
  const s = start("book");
  if (!s) return;
  const { c, t } = s;
  slide(c, 120, 70, 0.16, v(0.04), "sine", t);
  noiseHit(c, { type: "lowpass", freq: 340, q: 0.6, start: t, attack: 0.006, length: 0.12, volume: v(0.025) });
  page(c, t + 0.09, v(0.014));
}

export function bookClose(): void {
  const s = start("book");
  if (!s) return;
  const { c, t } = s;
  noiseHit(c, { type: "bandpass", freq: 2200, q: 0.7, start: t, attack: 0.02, length: 0.1, volume: v(0.012), sweepTo: 1200 });
  slide(c, 110, 60, 0.14, v(0.045), "sine", t + 0.08);
  noiseHit(c, { type: "lowpass", freq: 420, q: 0.6, start: t + 0.08, attack: 0.003, length: 0.09, volume: v(0.03) });
}

export function mapUnroll(): void {
  const s = start("map", 300);
  if (!s) return;
  const { c, t } = s;
  noiseHit(c, { type: "bandpass", freq: 900, q: 0.6, start: t, attack: 0.09, length: 0.42, volume: v(0.018), sweepTo: 2600 });
  crinkle(c, t + 0.05, 6, 0.32, v(0.008));
  noiseHit(c, { type: "lowpass", freq: 600, q: 0.6, start: t + 0.38, attack: 0.006, length: 0.1, volume: v(0.02) });
}

const CLOUD_WHOOSH = {
  close: { freq: 420, sweep: 1300, length: 0.5, attack: 0.3, volume: 0.022, body: 0.016 },
  open: { freq: 1200, sweep: 380, length: 0.72, attack: 0.1, volume: 0.02, body: 0.012 },
};

function whoosh(name: string, w: (typeof CLOUD_WHOOSH)["close"]) {
  const s = start(name, 200);
  if (!s) return;
  const { c, t } = s;
  noiseHit(c, { type: "bandpass", freq: w.freq * rand(0.94, 1.06), q: 0.7, start: t, attack: w.attack, length: w.length, volume: v(w.volume), sweepTo: w.sweep });
  if (w.body > 0) noiseHit(c, { type: "lowpass", freq: 260, q: 0.5, start: t, attack: w.attack, length: w.length * 0.9, volume: v(w.body) });
}

export function cloudsClose(): void {
  whoosh("clouds-close", CLOUD_WHOOSH.close);
}

export function cloudsOpen(): void {
  whoosh("clouds-open", CLOUD_WHOOSH.open);
}

export function pinTap(): void {
  const s = start("pin", 80);
  if (!s) return;
  woodKnock(s.c, s.t, 1.35, v(0.035));
  blip(s.c, 990, s.t + 0.02, 0.12, v(0.016), "sine");
}


function shells(c: AudioContext, t: number, count: number, volume: number) {
  let at = t;
  for (let i = 0; i < count; i++) {
    const f = rand(1900, 2900);
    blip(c, f, at, 0.09, volume, "sine");
    noiseHit(c, { type: "bandpass", freq: f * 1.8, q: 6, start: at, attack: 0.001, length: 0.015, volume: volume * 0.6 });
    at += rand(0.035, 0.07);
  }
}

export function shopBell(): void {
  const s = start("shop", 400);
  if (!s) return;
  const { c, t } = s;
  for (const [at, f] of [[0, 1568], [0.13, 1319]] as const) {
    blip(c, f, t + at, 0.7, v(0.028), "sine");
    blip(c, f * 2.76, t + at, 0.25, v(0.008), "sine");
  }
}

export function gemChime(): void {
  const s = start("gem", 400);
  if (!s) return;
  const { c, t } = s;
  [1319, 1760, 2093, 2637].forEach((f, i) => {
    blip(c, f, t + i * 0.06, 0.5, v(0.022), "sine");
    blip(c, f * 3.01, t + i * 0.06, 0.18, v(0.006), "sine");
  });
}

export function sold(order: boolean): void {
  const s = start("sold", 150);
  if (!s) return;
  const { c, t } = s;
  shells(c, t, 4, v(0.02));
  blip(c, 659, t + 0.08, 0.2, v(0.032), "triangle");
  blip(c, 988, t + 0.16, 0.3, v(0.03), "triangle");
  if (order) [784, 988, 1175, 1568].forEach((f, i) => blip(c, f, t + 0.36 + i * 0.08, 0.4, v(0.03), "triangle"));
}

export function bought(): void {
  const s = start("bought", 150);
  if (!s) return;
  const { c, t } = s;
  shells(c, t, 3, v(0.016));
  noiseHit(c, { type: "lowpass", freq: 900, q: 0.6, start: t + 0.12, attack: 0.02, length: 0.16, volume: v(0.02) });
  blip(c, 784, t + 0.18, 0.18, v(0.03), "triangle");
  blip(c, 1175, t + 0.26, 0.3, v(0.028), "triangle");
}

export function workshopKnock(): void {
  const s = start("workshop", 400);
  if (!s) return;
  const { c, t } = s;
  for (const [at, f] of [[0, 1500], [0.16, 1300]] as const) {
    noiseHit(c, { type: "bandpass", freq: f, q: 2.5, start: t + at, attack: 0.001, length: 0.05, volume: v(0.04) });
    blip(c, 190, t + at, 0.07, v(0.026), "triangle");
  }
}

export function crafted(): void {
  const s = start("crafted", 300);
  if (!s) return;
  const { c, t } = s;
  for (let i = 0; i < 3; i++) {
    const at = t + i * 0.12;
    noiseHit(c, { type: "bandpass", freq: 1500 - i * 120, q: 2.5, start: at, attack: 0.001, length: 0.05, volume: v(0.042) });
    blip(c, 200 - i * 12, at, 0.07, v(0.026), "triangle");
  }
  blip(c, 784, t + 0.44, 0.2, v(0.03), "triangle");
  blip(c, 1175, t + 0.52, 0.35, v(0.03), "triangle");
}

export function reward(): void {
  const s = start("reward", 300);
  if (!s) return;
  const { c, t } = s;
  [523, 659, 784, 1047, 1319].forEach((f, i) => blip(c, f, t + i * 0.07, 0.45, v(0.035), "triangle"));
  for (let i = 0; i < 3; i++) blip(c, 2093 + i * 392, t + 0.4 + i * 0.07, 0.3, v(0.014), "sine");
}

export function levelUp(): void {
  const s = start("level", 1000);
  if (!s) return;
  const { c, t } = s;
  [392, 523, 659].forEach((f, i) => blip(c, f, t + i * 0.1, 0.3, v(0.035), "triangle"));
  for (const f of [523, 659, 784, 1047]) blip(c, f, t + 0.32, 1.2, v(0.022), "triangle");
  for (let i = 0; i < 4; i++) blip(c, 2093 * rand(0.98, 1.02) + i * 260, t + 0.5 + i * 0.09, 0.35, v(0.012), "sine");
}


export function editOpen(): void {
  const s = start("edit");
  if (!s) return;
  woodKnock(s.c, s.t, 1.2, v(0.035));
  blip(s.c, 660, s.t + 0.05, 0.12, v(0.022), "triangle");
}

export function editDone(): void {
  const s = start("edit");
  if (!s) return;
  blip(s.c, 659, s.t, 0.14, v(0.03), "triangle");
  blip(s.c, 988, s.t + 0.08, 0.22, v(0.028), "triangle");
  woodKnock(s.c, s.t + 0.02, 0.95, v(0.025));
}

export function lift(): void {
  const s = start("lift", 90);
  if (!s) return;
  noiseHit(s.c, { type: "bandpass", freq: 600, q: 0.8, start: s.t, attack: 0.02, length: 0.11, volume: v(0.012), sweepTo: 1500 });
  slide(s.c, 300, 470, 0.09, v(0.026), "sine", s.t);
}

export function selectTick(): void {
  const s = start("select", 80);
  if (s) blip(s.c, 760, s.t, 0.05, v(0.022), "sine");
}

export function edgeTick(): void {
  const s = start("edge", 140);
  if (!s) return;
  noiseHit(s.c, { type: "bandpass", freq: 2200, q: 5, start: s.t, attack: 0.001, length: 0.018, volume: v(0.03) });
  blip(s.c, 540, s.t + 0.005, 0.05, v(0.02), "triangle");
}

export type DropSurface = "floor" | "wood" | "wall" | "slot";

export function drop(surface: DropSurface): void {
  const s = start("drop", 80);
  if (!s) return;
  const { c, t } = s;
  switch (surface) {
    case "floor":
      slide(c, 170, 90, 0.13, v(0.05), "sine", t);
      noiseHit(c, { type: "lowpass", freq: 650, q: 0.6, start: t, attack: 0.004, length: 0.1, volume: v(0.02) });
      break;
    case "wood":
      woodKnock(c, t, 1.05, v(0.035));
      break;
    case "wall":
      noiseHit(c, { type: "bandpass", freq: 2800, q: 6, start: t, attack: 0.001, length: 0.02, volume: v(0.02) });
      woodKnock(c, t + 0.03, 1.4, v(0.03));
      break;
    case "slot":
      noiseHit(c, { type: "bandpass", freq: 3200, q: 5, start: t, attack: 0.001, length: 0.015, volume: v(0.022) });
      noiseHit(c, { type: "bandpass", freq: 2400, q: 5, start: t + 0.045, attack: 0.001, length: 0.018, volume: v(0.025) });
      blip(c, 1319, t + 0.05, 0.22, v(0.028), "sine");
      break;
  }
}

export function rotate(): void {
  const s = start("rotate", 80);
  if (!s) return;
  for (let i = 0; i < 3; i++) noiseHit(s.c, { type: "bandpass", freq: 2600 - i * 300, q: 3, start: s.t + i * 0.04, attack: 0.001, length: 0.02, volume: v(0.04) });
  blip(s.c, 880, s.t + 0.08, 0.06, v(0.016), "triangle");
}

export function flip(): void {
  const s = start("flip", 80);
  if (!s) return;
  noiseHit(s.c, { type: "bandpass", freq: 1600, q: 0.8, start: s.t, attack: 0.03, length: 0.14, volume: v(0.014), sweepTo: 800 });
  blip(s.c, 523, s.t + 0.04, 0.1, v(0.02), "triangle");
  blip(s.c, 698, s.t + 0.1, 0.12, v(0.018), "triangle");
}

export function layer(forward: boolean): void {
  const s = start("layer", 80);
  if (!s) return;
  blip(s.c, 660, s.t, 0.07, v(0.022), "sine");
  blip(s.c, forward ? 880 : 494, s.t + 0.06, 0.1, v(0.022), "sine");
}

export function stash(): void {
  const s = start("stash", 120);
  if (!s) return;
  noiseHit(s.c, { type: "bandpass", freq: 1800, q: 0.8, start: s.t, attack: 0.02, length: 0.2, volume: v(0.015), sweepTo: 500 });
  woodKnock(s.c, s.t + 0.16, 0.8, v(0.035));
}


const SHUTTER = {
  open: { freq: 3400, q: 1.4, length: 0.014, volume: 0.05, thump: { freq: 900, length: 0.035, volume: 0.03 }, spring: { freq: 2100, volume: 0.012 } },
  close: { freq: 2500, q: 1.4, length: 0.016, volume: 0.036, thump: { freq: 650, length: 0.04, volume: 0.022 }, spring: { freq: 1500, volume: 0.008 } },
  gap: 0.075,
  wind: { delay: 0.13, freq: 700, sweepTo: 1900, q: 2.5, length: 0.17, volume: 0.011, ticks: 4, tickGap: 0.035, tickVolume: 0.007 },
};

export function shutter(): void {
  const s = start("shutter", 250);
  if (!s) return;
  const { c, t } = s;
  const click = (at: number, k: (typeof SHUTTER)["open"]) => {
    noiseHit(c, { type: "bandpass", freq: k.freq * rand(0.96, 1.04), q: k.q, start: t + at, attack: 0.001, length: k.length, volume: v(k.volume) });
    noiseHit(c, { type: "lowpass", freq: k.thump.freq, q: 0.7, start: t + at, attack: 0.002, length: k.thump.length, volume: v(k.thump.volume) });
    if (k.spring.volume > 0) blip(c, k.spring.freq, t + at, 0.012, v(k.spring.volume), "triangle");
  };
  click(0, SHUTTER.open);
  click(SHUTTER.gap, SHUTTER.close);
  const w = SHUTTER.wind;
  if (w.volume > 0) {
    noiseHit(c, { type: "bandpass", freq: w.freq, q: w.q, start: t + w.delay, attack: 0.04, length: w.length, volume: v(w.volume), sweepTo: w.sweepTo });
    for (let i = 0; i < w.ticks; i++) {
      noiseHit(c, { type: "bandpass", freq: 4200 + i * 250, q: 3, start: t + w.delay + 0.02 + i * w.tickGap, attack: 0.001, length: 0.007, volume: v(w.tickVolume) });
    }
  }
}
