import { contextRunning, markCue, noiseBuffer, sfxContext, sfxOut } from "./audioCore";

export { closeAudio, noiseBuffer } from "./audioCore";

const audio = sfxContext;

export const audioContext = audio;

export const rand = (from: number, to: number) => from + Math.random() * (to - from);

const NOISE_GAIN = 3;

export interface NoiseHit {
  type: BiquadFilterType;
  freq: number;
  q?: number;
  start?: number;
  attack?: number;
  length: number;
  volume: number;
  sweepTo?: number;
}

export function noiseHit(c: AudioContext, o: NoiseHit) {
  const t = o.start ?? c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const filter = c.createBiquadFilter();
  filter.type = o.type;
  filter.Q.value = o.q ?? 1;
  filter.frequency.setValueAtTime(o.freq, t);
  if (o.sweepTo) filter.frequency.exponentialRampToValueAtTime(o.sweepTo, t + o.length);
  const gain = c.createGain();
  const attack = Math.min(o.attack ?? 0.002, o.length / 2);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(o.volume * NOISE_GAIN, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + o.length);
  src.connect(filter).connect(gain).connect(sfxOut(c));
  src.start(t, Math.random() * 1.5, o.length + 0.02);
}

export function slide(c: AudioContext, from: number, to: number, length: number, volume: number, type: OscillatorType = "sine", start = c.currentTime) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(sfxOut(c));
  osc.start(start);
  osc.stop(start + length + 0.02);
}

export function blip(c: AudioContext, freq: number, start: number, length: number, volume: number, type: OscillatorType = "sine") {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(sfxOut(c));
  osc.start(start);
  osc.stop(start + length + 0.02);
}


export function grains(c: AudioContext, t: number, count: number, spread: number, volume: number) {
  for (let i = 0; i < count; i++) {
    const k = count > 1 ? i / (count - 1) : 0;
    noiseHit(c, { type: "bandpass", freq: rand(1900, 3200), q: 1.2, start: t + spread * k * rand(0.8, 1.1), attack: 0.006, length: rand(0.03, 0.05), volume: volume * (1 - k * 0.6) });
  }
}

export function shellCrunch(c: AudioContext, t: number, count: number, v: number, volume: number) {
  let at = t;
  for (let i = 0; i < count; i++) {
    noiseHit(c, { type: "bandpass", freq: rand(2300, 4600) * v, q: 4, start: at, attack: 0.001, length: rand(0.012, 0.026), volume: volume * (1 - i * 0.1) });
    at += rand(0.007, 0.024);
  }
}

function clayPlop(c: AudioContext, t: number, v: number, volume: number) {
  noiseHit(c, { type: "bandpass", freq: 760 * v, q: 0.8, start: t, attack: 0.03, length: 0.26, volume: volume * 0.9, sweepTo: 330 * v });
  noiseHit(c, { type: "lowpass", freq: 420 * v, q: 0.6, start: t + 0.01, attack: 0.04, length: 0.22, volume: volume * 0.6, sweepTo: 180 });
  clumps(c, t + 0.07, 4, 0.24, volume * 0.22);
}

function clumps(c: AudioContext, t: number, count: number, spread: number, volume: number) {
  for (let i = 0; i < count; i++) {
    const k = count > 1 ? i / (count - 1) : 0;
    noiseHit(c, { type: "bandpass", freq: rand(650, 1200), q: 1.4, start: t + spread * k * rand(0.7, 1.15), attack: 0.012, length: rand(0.05, 0.08), volume: volume * (1 - k * 0.5) });
  }
}

export function stoneTick(c: AudioContext, t: number, v: number, volume: number) {
  noiseHit(c, { type: "bandpass", freq: 2800 * v, q: 1.2, start: t, attack: 0.001, length: 0.014, volume: volume * 0.45 });
  noiseHit(c, { type: "bandpass", freq: 1300 * v, q: 7, start: t, attack: 0.001, length: 0.045, volume });
  slide(c, 640 * v, 580 * v, 0.04, volume * 0.6, "sine", t);
}

export function woodKnock(c: AudioContext, t: number, v: number, volume: number) {
  slide(c, 300 * v, 268 * v, 0.14, volume, "triangle", t);
  slide(c, 790 * v, 750 * v, 0.06, volume * 0.4, "sine", t);
  noiseHit(c, { type: "bandpass", freq: 1800 * v, q: 1.5, start: t, attack: 0.001, length: 0.015, volume: volume * 0.3 });
  noiseHit(c, { type: "lowpass", freq: 340 * v, q: 6, start: t, attack: 0.003, length: 0.09, volume: volume * 0.35 });
}

function thud(c: AudioContext, t: number, v: number, volume: number) {
  slide(c, 92 * v, 46, 0.2, volume, "sine", t);
  noiseHit(c, { type: "lowpass", freq: 480 * v, q: 0.7, start: t, attack: 0.008, length: 0.2, volume: volume * 0.5, sweepTo: 140 });
}


type HitVoice = (c: AudioContext, t: number, v: number, g: number, broke: boolean) => void;

const HIT: Record<string, HitVoice> = {
  sand(c, t, v, g, broke) {
    noiseHit(c, { type: "bandpass", freq: 1500 * v, q: 0.6, start: t, attack: 0.015, length: 0.17, volume: 0.045 * g, sweepTo: 900 * v });
    noiseHit(c, { type: "lowpass", freq: 2600 * v, q: 0.5, start: t + 0.01, attack: 0.02, length: 0.12, volume: 0.015 * g });
    grains(c, t + 0.04, 6, 0.22, 0.008 * g);
    if (broke) noiseHit(c, { type: "lowpass", freq: 800 * v, q: 0.5, start: t + 0.03, attack: 0.04, length: 0.26, volume: 0.03 * g, sweepTo: 250 });
  },
  clay(c, t, v, g, broke) {
    clayPlop(c, t, v, 0.06 * g);
    if (broke) {
      noiseHit(c, { type: "lowpass", freq: 520 * v, q: 0.6, start: t + 0.06, attack: 0.05, length: 0.36, volume: 0.04 * g, sweepTo: 140 });
      clumps(c, t + 0.16, 3, 0.2, 0.012 * g);
    }
  },
  shell_grit(c, t, v, g, broke) {
    shellCrunch(c, t, 4 + Math.floor(Math.random() * 3), v, 0.05 * g);
    noiseHit(c, { type: "lowpass", freq: 700 * v, start: t, attack: 0.003, length: 0.05, volume: 0.02 * g });
    if (broke) {
      thud(c, t + 0.02, v, 0.05 * g);
      shellCrunch(c, t + 0.06, 5, v * 0.7, 0.025 * g);
    }
  },
  limestone(c, t, v, g, broke) {
    stoneTick(c, t, v, 0.06 * g);
    if (broke) {
      thud(c, t + 0.02, v, 0.07 * g);
      stoneTick(c, t + rand(0.07, 0.1), v * 0.75, 0.03 * g);
      stoneTick(c, t + rand(0.13, 0.18), v * 0.65, 0.02 * g);
    }
  },
  planks(c, t, v, g, broke) {
    woodKnock(c, t, v, 0.08 * g);
    if (broke) {
      thud(c, t + 0.02, v, 0.07 * g);
      noiseHit(c, { type: "bandpass", freq: 1000 * v, q: 1, start: t + 0.01, attack: 0.002, length: 0.05, volume: 0.02 * g });
      woodKnock(c, t + rand(0.08, 0.11), v * 0.72, 0.045 * g);
    }
  },
};

const neutralHit: HitVoice = (c, t, v, g, broke) => {
  noiseHit(c, { type: "lowpass", freq: 1400 * v, q: 0.7, start: t, attack: 0.004, length: 0.09, volume: 0.05 * g });
  if (broke) thud(c, t + 0.02, v, 0.06 * g);
};

export function digHit(ground: string | null, broke: boolean): void {
  const c = audio();
  if (!c) return;
  const voice = (ground && HIT[ground]) || neutralHit;
  voice(c, c.currentTime, rand(0.92, 1.08), rand(0.85, 1), broke);
}


export interface BrushSound {
  move(speed: number, dist: number, ground: string | null): void;
  stop(): void;
}

interface BrushVoice {
  loop?: { freq: (progress: number) => number; q: number; wobble: number; loud: number; perSpeed: number };
  step?: number;
  tick?: (c: AudioContext, power: number) => void;
}

const BRUSH: Record<string, BrushVoice> = {
  sand: {
    loop: { freq: (p) => 900 + p * 900, q: 0.6, wobble: 0, loud: 0.15, perSpeed: 0.08 },
    step: 26,
    tick: (c, power) => grains(c, c.currentTime, 2, 0.05, 0.007 * power),
  },
  clay: {
    loop: { freq: () => 360, q: 0.9, wobble: 110, loud: 0.2, perSpeed: 0.1 },
    step: 44,
    tick: (c, power) => clumps(c, c.currentTime, 2, 0.08, 0.012 * power),
  },
  shell_grit: {
    step: 14,
    tick: (c, power) => shellCrunch(c, c.currentTime, 2 + Math.floor(Math.random() * 2), rand(0.9, 1.1), 0.04 * power),
  },
  limestone: {
    step: 22,
    tick: (c, power) => stoneTick(c, c.currentTime, rand(0.85, 1.15), 0.04 * power),
  },
  planks: {
    step: 28,
    tick: (c, power) => woodKnock(c, c.currentTime, rand(1.05, 1.3), 0.045 * power),
  },
};

export function chunkSound(ground: string, kind: "grab" | "drop"): void {
  const c = audio();
  if (!c) return;
  const tick = BRUSH[ground]?.tick;
  if (kind === "grab") {
    tick?.(c, 0.8);
    return;
  }
  noiseHit(c, { type: "lowpass", freq: 520 * rand(0.9, 1.1), q: 0.7, attack: 0.004, length: 0.1, volume: 0.035 });
  tick?.(c, 0.5);
}

const neutralBrush: BrushVoice = { loop: { freq: () => 1000, q: 0.8, wobble: 0, loud: 0.12, perSpeed: 0.07 } };

export function startBrush(progress: number): BrushSound | null {
  const c = audio();
  if (!c) return null;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const filter = c.createBiquadFilter();
  filter.type = "bandpass";
  const gain = c.createGain();
  gain.gain.value = 0;
  const lfo = c.createOscillator();
  lfo.frequency.value = 5;
  const lfoDepth = c.createGain();
  lfoDepth.gain.value = 0;
  lfo.connect(lfoDepth).connect(filter.frequency);
  src.connect(filter).connect(gain).connect(sfxOut(c));
  src.start();
  lfo.start();

  let current: string | null = null;
  let voice: BrushVoice = neutralBrush;
  let acc = 0;

  const setVoice = (ground: string) => {
    current = ground;
    voice = BRUSH[ground] ?? neutralBrush;
    acc = 0;
    const t = c.currentTime;
    const loop = voice.loop;
    if (!loop) return void gain.gain.setTargetAtTime(0, t, 0.01);
    filter.frequency.setTargetAtTime(loop.freq(progress), t, 0.03);
    filter.Q.setTargetAtTime(loop.q, t, 0.03);
    lfoDepth.gain.setTargetAtTime(loop.wobble, t, 0.03);
  };

  return {
    move(speed, dist, ground) {
      const t = c.currentTime;
      if (!ground) return void gain.gain.setTargetAtTime(0, t, 0.03);
      if (ground !== current) setVoice(ground);
      const loop = voice.loop;
      if (loop) gain.gain.setTargetAtTime(Math.min(loop.loud, speed * loop.perSpeed), t, 0.02);
      if (!voice.tick || !voice.step) return;
      acc += dist;
      const power = Math.min(1, 0.35 + speed * 0.5);
      while (acc >= voice.step) {
        acc -= voice.step;
        voice.tick(c, power);
      }
    },
    stop() {
      gain.gain.setTargetAtTime(0, c.currentTime, 0.03);
      window.setTimeout(() => {
        try {
          src.stop();
          lfo.stop();
        } catch {
        }
      }, 150);
    },
  };
}


export function strokeTick(progress: number): void {
  const c = audio();
  if (c) blip(c, 520 * 2 ** (progress * 0.75), c.currentTime, 0.09, 0.07, "triangle");
}

export function snap(): void {
  const c = audio();
  if (!c) return;
  blip(c, 1250, c.currentTime, 0.04, 0.05, "square");
  blip(c, 640, c.currentTime + 0.018, 0.06, 0.05, "triangle");
}

export function cleanDone(rarityIndex: number): void {
  const c = audio();
  if (!c) return;
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  const count = Math.min(notes.length, 3 + (rarityIndex >= 2 ? 1 : 0) + (rarityIndex >= 4 ? 1 : 0));
  for (let i = 0; i < count; i++) blip(c, notes[i]!, c.currentTime + i * 0.075, 0.38, 0.08, "triangle");
  if (rarityIndex >= 3) {
    for (let i = 0; i < 3; i++) blip(c, 2093 + i * 330, c.currentTime + 0.35 + i * 0.06, 0.3, 0.025);
  }
}

export function uncoverPop(): void {
  const c = audio();
  if (!c) return;
  noiseHit(c, { type: "lowpass", freq: 900, length: 0.12, volume: 0.05 });
  blip(c, 660, c.currentTime, 0.12, 0.06, "triangle");
  blip(c, 990, c.currentTime + 0.06, 0.14, 0.05, "triangle");
}

export function pickChime(): void {
  const c = audio();
  if (!c) return;
  blip(c, 784, c.currentTime, 0.12, 0.07, "triangle");
  blip(c, 1175, c.currentTime + 0.07, 0.16, 0.07, "triangle");
}

export function splashSound(size = 0.5): void {
  const c = audio();
  if (!c) return;
  bloop(c, c.currentTime, size);
}

const BLOOP = {
  base: [330, 220] as const,
  jump: 2.1,
  settle: 1.5,
  rise: 0.07,
  length: [0.15, 0.24] as const,
  volume: [0.05, 0.075] as const,
  overtone: 0.3,
  vary: 0.12,
};

function bloop(c: AudioContext, t: number, size: number) {
  const k = Math.max(0, Math.min(1, size));
  const f0 = (BLOOP.base[0] + (BLOOP.base[1] - BLOOP.base[0]) * k) * rand(1 - BLOOP.vary, 1 + BLOOP.vary);
  const len = BLOOP.length[0] + (BLOOP.length[1] - BLOOP.length[0]) * k;
  const vol = BLOOP.volume[0] + (BLOOP.volume[1] - BLOOP.volume[0]) * k;
  for (const [mult, amp, tail] of [[1, 1, 1], [2, BLOOP.overtone, 0.55]] as const) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f0 * mult, t);
    osc.frequency.exponentialRampToValueAtTime(f0 * mult * BLOOP.jump, t + BLOOP.rise);
    osc.frequency.exponentialRampToValueAtTime(f0 * mult * BLOOP.settle, t + len * tail);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol * amp, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + len * tail);
    osc.connect(gain).connect(sfxOut(c));
    osc.start(t);
    osc.stop(t + len * tail + 0.02);
  }
}

export function critterSound(): void {
  const c = audio();
  if (!c) return;
  const t = c.currentTime;
  const f = rand(2300, 3100);
  blip(c, f, t, 0.05, 0.03, "triangle");
  blip(c, f * 1.18, t + 0.07, 0.05, 0.028, "triangle");
  blip(c, f * 0.95, t + 0.14, 0.06, 0.025, "triangle");
}

export function boing(size = 0.5): void {
  const c = audio();
  if (!c) return;
  slide(c, rand(210, 260), rand(420, 520), 0.11, 0.03 + size * 0.03, "sine");
}

export function hintPing(): void {
  const c = audio();
  if (!c) return;
  [1568, 1976, 2637].forEach((f, i) => blip(c, f, c.currentTime + i * 0.07, 0.3, 0.04));
}

export function uiTap(up = true): void {
  const c = audio();
  if (c) blip(c, up ? 620 : 470, c.currentTime, 0.06, 0.04, "triangle");
}

const PAPER_SOUND = {
  swish: { freq: 1700, sweepTo: 3400, q: 0.7, attack: 0.035, length: 0.2, volume: 0.022 },
  crinkles: [3, 5] as const,
  crinkleSpread: 0.14,
  crinkleFreq: [3200, 6000] as const,
  crinkleVolume: 0.01,
  settle: { at: 0.17, freq: 700, length: 0.09, volume: 0.016 },
  vary: 0.1,
  minGapMs: 80,
};

let lastPaper = -Infinity;

export function paperUnfold(): void {
  const now = performance.now();
  if (now - lastPaper < PAPER_SOUND.minGapMs) return;
  lastPaper = now;
  markCue();
  if (!contextRunning() && navigator.userActivation && !navigator.userActivation.isActive) return;
  const c = audio();
  if (!c) return;
  const P = PAPER_SOUND;
  const t = c.currentTime;
  const v = rand(1 - P.vary, 1 + P.vary);
  const g = rand(1 - P.vary, 1);
  const s = P.swish;
  noiseHit(c, { type: "bandpass", freq: s.freq * v, sweepTo: s.sweepTo * v, q: s.q, start: t, attack: s.attack, length: s.length, volume: s.volume * g });
  const n = Math.round(rand(P.crinkles[0], P.crinkles[1]));
  for (let i = 0; i < n; i++) {
    noiseHit(c, { type: "bandpass", freq: rand(...P.crinkleFreq), q: 3, start: t + rand(0.01, P.crinkleSpread), attack: 0.001, length: rand(0.008, 0.018), volume: P.crinkleVolume * g * rand(0.6, 1) });
  }
  const e = P.settle;
  noiseHit(c, { type: "lowpass", freq: e.freq * v, q: 0.6, start: t + e.at, attack: 0.006, length: e.length, volume: e.volume * g });
}

export function noStamina(): void {
  const c = audio();
  if (!c) return;
  slide(c, 180, 120, 0.14, 0.07, "sawtooth");
  slide(c, 150, 100, 0.16, 0.07, "sawtooth", c.currentTime + 0.14);
}

const DOORBELLS: Record<string, (c: AudioContext, t: number) => void> = {
  shell_chime: (c, t) => {
    [1760, 1568, 1319, 1175, 1047].forEach((f, i) => blip(c, f * rand(0.99, 1.01), t + i * 0.075 + rand(0, 0.02), 0.5, 0.035, "triangle"));
    for (let i = 0; i < 4; i++) noiseHit(c, { type: "bandpass", freq: rand(2600, 3600), q: 4, start: t + i * 0.09 + rand(0, 0.03), attack: 0.001, length: 0.02, volume: 0.012 });
  },
  wood_knock: (c, t) => {
    woodKnock(c, t, 1, 0.09);
    woodKnock(c, t + 0.22, 0.96, 0.08);
  },
  stone_drip: (c, t) => {
    for (const [at, f, g] of [[0, 1300, 0.06], [0.28, 1100, 0.05], [0.5, 1300, 0.02], [0.78, 1100, 0.015]] as const) slide(c, f, f * 0.55, 0.12, g, "sine", t + at);
  },
  boat_bell: (c, t) => {
    for (const at of [0, 0.42]) {
      blip(c, 1046, t + at, 1.1, 0.05, "sine");
      blip(c, 2093 * 1.01, t + at, 0.6, 0.02, "sine");
      blip(c, 2794, t + at, 0.35, 0.012, "sine");
    }
  },
  brass_bell: (c, t) => {
    blip(c, 392, t, 1.8, 0.06, "sine");
    blip(c, 396, t, 1.8, 0.04, "sine");
    blip(c, 941, t, 0.9, 0.02, "sine");
  },
  conch_hum: (c, t) => {
    slide(c, 196, 233, 1.1, 0.05, "triangle", t);
    slide(c, 294, 349, 1.1, 0.02, "sine", t);
  },
};

export function doorbell(kind: string): void {
  if (!contextRunning() && navigator.userActivation && !navigator.userActivation.isActive) return;
  const c = audio();
  if (!c) return;
  (DOORBELLS[kind] ?? DOORBELLS.shell_chime!)(c, c.currentTime);
}

export function goHomeJingle(): void {
  markCue();
  const c = audio();
  if (!c) return;
  [784, 659, 523, 392].forEach((f, i) => blip(c, f, c.currentTime + i * 0.11, 0.42, 0.06, "triangle"));
}
