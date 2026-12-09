import type { ItemMaterial } from "@scrab/shared/data";
import { sfxContext } from "./audioCore";
import { noiseHit, rand, slide } from "./sfx";

const MATERIAL_LEVEL = 1;
const PITCH_JITTER = 0.05;
const GAIN_JITTER = 0.12;
const MIN_GAP_MS = 45;

const SIZE_REF_CM = 12;
const SIZE_EXPONENT = 0.2;
const SIZE_PITCH_MIN = 0.72;
const SIZE_PITCH_MAX = 1.35;

interface Tone {
  f: number;
  to?: number;
  len: number;
  vol: number;
  wave?: OscillatorType;
  at?: number;
}

interface Hiss {
  type: BiquadFilterType;
  freq: number;
  q?: number;
  len: number;
  vol: number;
  attack?: number;
  sweep?: number;
  at?: number;
}

interface Voice {
  tones: Tone[];
  hiss: Hiss[];
}

export const MATERIAL_SFX: Record<ItemMaterial, Voice> = {
  wood: {
    tones: [
      { f: 285, to: 250, len: 0.14, vol: 0.07, wave: "triangle" },
      { f: 760, to: 720, len: 0.06, vol: 0.026, wave: "sine" },
    ],
    hiss: [
      { type: "bandpass", freq: 1700, q: 1.5, len: 0.015, vol: 0.02, attack: 0.001 },
      { type: "lowpass", freq: 330, q: 6, len: 0.09, vol: 0.025, attack: 0.003 },
    ],
  },
  shell: {
    tones: [
      { f: 1900, to: 1760, len: 0.09, vol: 0.05, wave: "sine" },
      { f: 2850, to: 2750, len: 0.06, vol: 0.025, wave: "triangle" },
      { f: 1240, to: 1100, len: 0.12, vol: 0.026, wave: "sine" },
    ],
    hiss: [{ type: "bandpass", freq: 4200, q: 4, len: 0.014, vol: 0.016, attack: 0.001 }],
  },
  glass: {
    tones: [
      { f: 2600, len: 0.5, vol: 0.05, wave: "sine" },
      { f: 3980, len: 0.32, vol: 0.025, wave: "sine" },
      { f: 5700, len: 0.18, vol: 0.014, wave: "sine" },
    ],
    hiss: [{ type: "highpass", freq: 6000, q: 0.7, len: 0.012, vol: 0.012, attack: 0.001 }],
  },
  metal: {
    tones: [
      { f: 1100, to: 1090, len: 0.6, vol: 0.045, wave: "sine" },
      { f: 3036, len: 0.42, vol: 0.026, wave: "sine" },
      { f: 5940, len: 0.24, vol: 0.014, wave: "sine" },
    ],
    hiss: [{ type: "bandpass", freq: 3200, q: 2, len: 0.02, vol: 0.018, attack: 0.001 }],
  },
  ceramic: {
    tones: [
      { f: 1500, to: 1400, len: 0.16, vol: 0.05, wave: "sine" },
      { f: 2400, to: 2300, len: 0.1, vol: 0.022, wave: "triangle" },
      { f: 3650, len: 0.06, vol: 0.012, wave: "sine" },
    ],
    hiss: [{ type: "bandpass", freq: 3000, q: 2, len: 0.012, vol: 0.016, attack: 0.001 }],
  },
  stone: {
    tones: [{ f: 900, to: 560, len: 0.05, vol: 0.04, wave: "triangle" }],
    hiss: [
      { type: "bandpass", freq: 2800, q: 2, len: 0.02, vol: 0.03, attack: 0.001 },
      { type: "lowpass", freq: 620, q: 1, len: 0.06, vol: 0.02, attack: 0.002 },
    ],
  },
  cloth: {
    tones: [{ f: 170, to: 150, len: 0.07, vol: 0.012, wave: "sine" }],
    hiss: [
      { type: "lowpass", freq: 950, q: 0.5, len: 0.14, vol: 0.022, attack: 0.025, sweep: 600 },
      { type: "bandpass", freq: 1700, q: 0.5, len: 0.1, vol: 0.012, attack: 0.02, at: 0.01 },
    ],
  },
  paper: {
    tones: [],
    hiss: [
      { type: "highpass", freq: 3200, q: 0.5, len: 0.09, vol: 0.016, attack: 0.006, sweep: 5200 },
      { type: "bandpass", freq: 4600, q: 1.2, len: 0.06, vol: 0.014, attack: 0.004, at: 0.055 },
    ],
  },
  plastic: {
    tones: [
      { f: 540, to: 450, len: 0.09, vol: 0.05, wave: "triangle" },
      { f: 1260, to: 1100, len: 0.05, vol: 0.018, wave: "sine" },
    ],
    hiss: [{ type: "bandpass", freq: 2300, q: 1.2, len: 0.02, vol: 0.016, attack: 0.001 }],
  },
  rubber: {
    tones: [
      { f: 230, to: 125, len: 0.17, vol: 0.075, wave: "sine" },
      { f: 460, to: 300, len: 0.1, vol: 0.025, wave: "sine" },
    ],
    hiss: [{ type: "lowpass", freq: 420, q: 1, len: 0.04, vol: 0.02, attack: 0.002 }],
  },
};

const lastPlayed = new Map<ItemMaterial, number>();

function sizePitch(cm?: number): number {
  if (!cm || !(cm > 0)) return 1;
  return Math.min(SIZE_PITCH_MAX, Math.max(SIZE_PITCH_MIN, Math.pow(SIZE_REF_CM / cm, SIZE_EXPONENT)));
}

export function materialTap(m: ItemMaterial, size?: number): void {
  const voice = MATERIAL_SFX[m];
  if (!voice) return;
  const now = performance.now();
  if (now - (lastPlayed.get(m) ?? -Infinity) < MIN_GAP_MS) return;
  const c = sfxContext();
  if (!c) return;
  lastPlayed.set(m, now);
  const t = c.currentTime;
  const pitch = rand(1 - PITCH_JITTER, 1 + PITCH_JITTER) * sizePitch(size);
  const gain = rand(1 - GAIN_JITTER, 1 + GAIN_JITTER) * MATERIAL_LEVEL;
  for (const o of voice.tones) {
    slide(c, o.f * pitch, (o.to ?? o.f) * pitch, o.len, o.vol * gain, o.wave ?? "sine", t + (o.at ?? 0));
  }
  const colour = Math.sqrt(pitch);
  for (const h of voice.hiss) {
    noiseHit(c, {
      type: h.type,
      freq: h.freq * colour,
      q: h.q,
      start: t + (h.at ?? 0),
      attack: h.attack,
      length: h.len,
      volume: h.vol * gain,
      sweepTo: h.sweep ? h.sweep * colour : undefined,
    });
  }
}

export const CHIME = {
  notes: [2093, 2349, 2637, 3136, 3520, 4186],
  count: [2, 6] as const,
  spread: 0.7,
  overtone: 2.76,
  ring: 0.9,
  vol: 0.03,
  minGapMs: 2500,
};
const CHIME_MATERIALS: ItemMaterial[] = ["glass", "metal", "shell"];
let lastChime = -Infinity;

export function windChime(m: ItemMaterial | undefined, strength: number): void {
  if (!m || !CHIME_MATERIALS.includes(m)) return;
  const now = performance.now();
  if (now - lastChime < CHIME.minGapMs) return;
  const c = sfxContext();
  if (!c) return;
  lastChime = now;
  const k = Math.min(1, Math.max(0, strength));
  const n = Math.round(CHIME.count[0] + (CHIME.count[1] - CHIME.count[0]) * k);
  const shift = m === "metal" ? 0.6 : m === "shell" ? 1.15 : 1;
  const t = c.currentTime;
  for (let i = 0; i < n; i++) {
    const f = CHIME.notes[Math.floor(Math.random() * CHIME.notes.length)]! * shift * rand(0.99, 1.01);
    const at = t + Math.random() * CHIME.spread * (0.5 + k * 0.5);
    const vol = CHIME.vol * (0.35 + 0.65 * k) * rand(0.6, 1);
    slide(c, f, f, CHIME.ring, vol, "sine", at);
    slide(c, f * CHIME.overtone, f * CHIME.overtone, CHIME.ring * 0.45, vol * 0.35, "sine", at);
  }
}
