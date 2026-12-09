import { contextRunning, noiseBuffer, sfxContext, sfxOut } from "./audioCore";
import { rand } from "./sfx";

const audio = sfxContext;


const LEVEL = 1;
const PITCH_VARY = 0.06;
const GAIN_VARY = 0.15;
const ATTACK = 0.005;
const MIN_GAP_MS = 18;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));


const SURPRISE = {
  boing: { from: 300, to: 640, length: 0.14, volume: 0.05 },
  overtone: { from: 600, to: 1280, length: 0.12, volume: 0.014 },
  chirps: [
    { at: 0.1, from: 980, to: 1650, length: 0.11, volume: 0.03 },
    { at: 0.2, from: 1250, to: 1900, length: 0.09, volume: 0.02 },
  ],
};

const GULL_CALL = {
  calls: [
    { at: 0, freq: 1150, length: 0.2, volume: 0.03 },
    { at: 0.26, freq: 1050, length: 0.24, volume: 0.026 },
  ],
  start: 0.88,
  peak: { at: 0.35, mul: 1.24 },
  end: 0.8,
  lowpass: 2600,
  vibrato: { rate: 30, depth: 0.025 },
  breath: 0.0045,
};

const GULL_FLAP = {
  body: { freq: 520, sweepTo: 260, q: 0.7, attack: 0.04, length: 0.15, volume: 0.03 },
  flutter: { freq: 2500, length: 0.1, volume: 0.004 },
};

const CLAW_GRAB = {
  click: { freq: 2400, q: 3, length: 0.014, volume: 0.055 },
  body: { pitch: 1.7, volume: 0.03 },
  crunch: { count: 3, delay: 0.014, volume: 0.02 },
};

const CARRY_WIND = {
  maxLength: 20,
  fadeIn: 0.25,
  fade: 0.3,
  base: 0.02,
  gust: 0.036,
  gustEvery: [1, 2.2] as const,
  body: { freq: [260, 560] as const, q: 0.55 },
  air: { freq: [700, 1100] as const, q: 0.6, share: 0.12 },
};

const FALL_WHISTLE = {
  main: { from: 1500, to: 520, length: 0.45, volume: 0.035, peakAt: 0.7 },
  overtone: { from: 3000, to: 1040, volume: 0.008 },
  air: { freq: 2000, sweepTo: 900, volume: 0.006 },
};

const LAND_THUD = {
  thump: { from: 120, to: 52, length: 0.13, volume: 0.07 },
  puff: { freq: 1100, sweepTo: 300, length: 0.14, volume: 0.05 },
  sand: { count: 7, delay: 0.05, spread: 0.28, volume: 0.007 },
};

const RUMMAGE = {
  length: 0.9,
  bed: { freq: 1400, sweepTo: 1900, volume: 0.008 },
  rustles: { count: 11, freq: [1600, 3800] as const, length: [0.03, 0.08] as const, volume: [0.008, 0.016] as const },
  clinks: { count: 3, from: 0.15, freq: [2200, 3300] as const, volume: 0.01 },
};

const FLAG_PULL = {
  pop: { from: 380, to: 700, length: 0.05, volume: 0.04 },
  cloth: { freq: 2200, sweepTo: 3400, delay: 0.02, attack: 0.01, length: 0.14, volume: 0.012 },
};

const FLAG_SWING = { freq: 700, sweepTo: 2200, q: 0.8, attack: 0.07, length: 0.2, volume: 0.025 };

const FLAG_STAB = {
  knock: { pitch: 0.78, volume: 0.075 },
  sand: { freq: 700, sweepTo: 250, length: 0.12, volume: 0.04 },
  grains: { count: 5, delay: 0.02, spread: 0.15, volume: 0.007 },
  shiver: { freq: 360, to: 340, delay: 0.02, length: 0.5, volume: 0.024, tremolo: { rate: 22, depth: 0.5 } },
};

const BLINK = { freq: [3200, 4200] as const, q: 2, length: 0.014, volume: 0.0025 };

const LOOK_AROUND = {
  gap: 0.09,
  click: { freq: [2500, 3500] as const, q: 3, length: 0.03, volume: 0.008 },
  shuffle: { freq: 1800, length: 0.06, volume: 0.006 },
};

const SCRATCH = {
  strokes: 3,
  stroke: 0.3,
  length: 0.12,
  bursts: { count: 4, freq: [3200, 2200] as const, q: 2.5, volume: 0.009 },
  squeak: { from: 1500, to: 1300, volume: 0.004 },
};

const WAVE = {
  swish: { freq: 900, sweepTo: 1800, q: 0.8, attack: 0.04, length: 0.15, volume: 0.01 },
  count: 6,
  gap: 0.26,
};

const STEP = { freq: [2800, 4600] as const, q: 2.5, length: 0.012, volume: 0.0045, second: { delay: [0.03, 0.045] as const, pitch: 0.85, volume: 0.0035 } };

const GESTURE_HOP = { from: 260, to: 520, length: 0.13, volume: 0.028 };

const GESTURE_CLAP = {
  gap: 0.16,
  slap: { freq: 1800, q: 1.2, length: 0.03, volume: 0.038 },
  tick: { freq: 4000, length: 0.012, volume: 0.012 },
  body: { from: 700, to: 500, length: 0.03, volume: 0.02 },
};

const GESTURE_DANCE = {
  gap: 0.2,
  boom: { from: 150, to: 75, length: 0.14, volume: 0.055 },
  notes: [392, 494, 587] as const,
  note: { length: 0.16, volume: 0.02 },
  tick: { freq: 5000, length: 0.015, volume: 0.004 },
};

const GESTURE_SHAKE = {
  pulses: 9,
  gap: 0.032,
  pulse: { freq: 150, length: 0.045, volume: 0.02 },
  bed: { freq: 600, length: 0.3, volume: 0.01 },
};

const GESTURE_SINK = {
  tone: { from: 330, to: 200, length: 0.45, volume: 0.02, peakAt: 0.25 },
  breath: { freq: 1200, sweepTo: 400, attack: 0.12, length: 0.5, volume: 0.012 },
};

const GESTURE_REACH = {
  swish: { freq: 600, sweepTo: 1100, q: 0.8, attack: 0.07, length: 0.2, volume: 0.012 },
  tone: { from: 440, to: 560, length: 0.18, volume: 0.015, peakAt: 0.4 },
};

const GESTURE_PLANT = { knock: { pitch: 1.1, volume: 0.04 }, grain: { delay: 0.012, volume: 0.007 } };

const TAP_REACTION = {
  main: { from: 880, to: 1250, length: 0.07, volume: 0.04 },
  overtone: { mul: 2, volume: 0.008 },
};


interface Tone {
  freq: number;
  to?: number;
  mid?: { at: number; freq: number };
  start: number;
  length: number;
  volume: number;
  type?: OscillatorType;
  attack?: number;
  peakAt?: number;
  lowpass?: number;
  vibrato?: { rate: number; depth: number };
  tremolo?: { rate: number; depth: number };
}

function tone(c: AudioContext, o: Tone) {
  const end = o.start + o.length;
  const osc = c.createOscillator();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(o.freq, o.start);
  if (o.mid) osc.frequency.exponentialRampToValueAtTime(o.mid.freq, o.start + o.mid.at * o.length);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, end);

  const gain = c.createGain();
  gain.gain.value = 0;
  const attack = Math.min(o.attack ?? ATTACK, o.length / 2);
  const peak = o.start + Math.max(attack, Math.min(0.9, o.peakAt ?? 0) * o.length);
  gain.gain.setValueAtTime(0, o.start);
  gain.gain.linearRampToValueAtTime(o.volume, peak);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  let node: AudioNode = osc;
  const extra: OscillatorNode[] = [];
  if (o.vibrato) {
    const lfo = c.createOscillator();
    const depth = c.createGain();
    lfo.frequency.value = o.vibrato.rate;
    depth.gain.value = o.vibrato.depth;
    lfo.connect(depth).connect(osc.frequency);
    extra.push(lfo);
  }
  if (o.lowpass) {
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = o.lowpass;
    node.connect(f);
    node = f;
  }
  if (o.tremolo) {
    const amp = c.createGain();
    amp.gain.value = 1 - o.tremolo.depth;
    const lfo = c.createOscillator();
    const depth = c.createGain();
    lfo.frequency.value = o.tremolo.rate;
    depth.gain.value = o.tremolo.depth;
    lfo.connect(depth).connect(amp.gain);
    extra.push(lfo);
    node.connect(amp);
    node = amp;
  }
  node.connect(gain).connect(sfxOut(c));
  for (const lfo of [osc, ...extra]) {
    lfo.start(o.start);
    lfo.stop(end + 0.03);
  }
}

const NOISE_GAIN = 3;

interface Hush {
  type: BiquadFilterType;
  freq: number;
  q?: number;
  start: number;
  attack?: number;
  length: number;
  volume: number;
  sweepTo?: number;
}

function hush(c: AudioContext, o: Hush) {
  const t = o.start;
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const filter = c.createBiquadFilter();
  filter.type = o.type;
  filter.Q.value = o.q ?? 1;
  filter.frequency.setValueAtTime(o.freq, t);
  if (o.sweepTo) filter.frequency.exponentialRampToValueAtTime(o.sweepTo, t + o.length);
  const gain = c.createGain();
  gain.gain.value = 0;
  const attack = Math.min(o.attack ?? ATTACK, o.length / 2);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(o.volume * NOISE_GAIN, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + o.length);
  src.connect(filter).connect(gain).connect(sfxOut(c));
  src.start(t, Math.random() * 1.5, o.length + 0.02);
}

function grains(c: AudioContext, t: number, count: number, spread: number, volume: number) {
  for (let i = 0; i < count; i++) {
    const k = count > 1 ? i / (count - 1) : 0;
    hush(c, { type: "bandpass", freq: rand(1900, 3200), q: 1.2, start: t + spread * k * rand(0.8, 1.1), attack: 0.006, length: rand(0.03, 0.05), volume: volume * (1 - k * 0.6) });
  }
}

function crunch(c: AudioContext, t: number, count: number, v: number, volume: number) {
  let at = t;
  for (let i = 0; i < count; i++) {
    hush(c, { type: "bandpass", freq: rand(2300, 4600) * v, q: 4, start: at, attack: 0.002, length: rand(0.012, 0.026), volume: volume * (1 - i * 0.1) });
    at += rand(0.007, 0.024);
  }
}

function knock(c: AudioContext, t: number, v: number, volume: number) {
  tone(c, { freq: 300 * v, to: 268 * v, start: t, length: 0.14, volume, type: "triangle", attack: 0.003 });
  tone(c, { freq: 790 * v, to: 750 * v, start: t, length: 0.06, volume: volume * 0.4, attack: 0.003 });
  hush(c, { type: "bandpass", freq: 1800 * v, q: 1.5, start: t, attack: 0.002, length: 0.015, volume: volume * 0.3 });
  hush(c, { type: "lowpass", freq: 340 * v, q: 6, start: t, attack: 0.003, length: 0.09, volume: volume * 0.35 });
}

const between = (r: readonly [number, number]) => rand(r[0], r[1]);


const lastPlayed = new Map<string, number>();

function ready(name: string): AudioContext | null {
  const now = performance.now();
  if (now - (lastPlayed.get(name) ?? -Infinity) < MIN_GAP_MS) return null;
  if (!contextRunning() && navigator.userActivation && !navigator.userActivation.isActive) return null;
  const c = audio();
  if (!c) return null;
  lastPlayed.set(name, now);
  return c;
}

function voice(name: string, play: (c: AudioContext, t: number, g: number, v: number) => void): (power?: number) => void {
  return (power = 1) => {
    const c = ready(name);
    if (!c) return;
    play(c, c.currentTime, LEVEL * clamp01(power) * rand(1 - GAIN_VARY, 1), rand(1 - PITCH_VARY, 1 + PITCH_VARY));
  };
}


export const surprise = voice("surprise", (c, t, g, v) => {
  const B = SURPRISE.boing;
  tone(c, { freq: B.from * v, to: B.to * v, start: t, length: B.length, volume: B.volume * g, peakAt: 0.2 });
  const O = SURPRISE.overtone;
  tone(c, { freq: O.from * v, to: O.to * v, start: t, length: O.length, volume: O.volume * g, type: "triangle" });
  for (const ch of SURPRISE.chirps) {
    tone(c, { freq: ch.from * v, to: ch.to * v, start: t + ch.at, length: ch.length, volume: ch.volume * g, type: "triangle" });
  }
});

export const gullCall = voice("gull_call", (c, t, g, v) => {
  const G = GULL_CALL;
  for (const call of G.calls) {
    const f = call.freq * v;
    tone(c, {
      freq: f * G.start,
      mid: { at: G.peak.at, freq: f * G.peak.mul },
      to: f * G.end,
      start: t + call.at,
      length: call.length,
      volume: call.volume * g,
      type: "triangle",
      attack: 0.015,
      peakAt: 0.3,
      lowpass: G.lowpass,
      vibrato: { rate: G.vibrato.rate, depth: f * G.vibrato.depth },
    });
    if (G.breath > 0) hush(c, { type: "bandpass", freq: 2200 * v, q: 1, start: t + call.at, attack: 0.02, length: call.length * 0.8, volume: G.breath * g });
  }
});

export const gullFlap = voice("gull_flap", (c, t, g, v) => {
  const B = GULL_FLAP.body;
  hush(c, { type: "bandpass", freq: B.freq * v, sweepTo: B.sweepTo * v, q: B.q, start: t, attack: B.attack, length: B.length, volume: B.volume * g });
  const F = GULL_FLAP.flutter;
  hush(c, { type: "bandpass", freq: F.freq * v, q: 1, start: t + 0.02, attack: 0.02, length: F.length, volume: F.volume * g });
});

export const clawGrab = voice("claw_grab", (c, t, g, v) => {
  const K = CLAW_GRAB;
  hush(c, { type: "bandpass", freq: K.click.freq * v, q: K.click.q, start: t, attack: 0.002, length: K.click.length, volume: K.click.volume * g });
  knock(c, t, K.body.pitch * v, K.body.volume * g);
  crunch(c, t + K.crunch.delay, K.crunch.count, v, K.crunch.volume * g);
});

let wind: { stop(): void } | null = null;

export function carryWind(power = 1): { stop(): void } {
  wind?.stop();
  wind = null;
  const idle = { stop() {} };
  const c = ready("carry_wind");
  if (!c) return idle;
  const W = CARRY_WIND;
  const t0 = c.currentTime;
  const level = LEVEL * clamp01(power);
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const body = c.createBiquadFilter();
  body.type = "bandpass";
  body.Q.value = W.body.q;
  const air = c.createBiquadFilter();
  air.type = "bandpass";
  air.Q.value = W.air.q;
  const airGain = c.createGain();
  airGain.gain.value = W.air.share;
  const master = c.createGain();
  master.gain.setValueAtTime(0, t0);
  src.connect(body).connect(master);
  src.connect(air).connect(airGain).connect(master);
  master.connect(sfxOut(c));

  body.frequency.setValueAtTime(between(W.body.freq), t0);
  air.frequency.setValueAtTime(between(W.air.freq), t0);
  master.gain.setTargetAtTime(W.base * level, t0, W.fadeIn / 3);
  const endFade = W.maxLength - W.fade * 1.5;
  for (let at = rand(...W.gustEvery); at < endFade; at += rand(...W.gustEvery)) {
    const strong = Math.random() < 0.5;
    master.gain.setTargetAtTime((strong ? W.gust : W.base * rand(0.7, 1)) * level, t0 + at, 0.25);
    body.frequency.setTargetAtTime(between(W.body.freq) * (strong ? 1.15 : 0.9), t0 + at, 0.3);
    air.frequency.setTargetAtTime(between(W.air.freq), t0 + at, 0.3);
  }
  master.gain.setTargetAtTime(0, t0 + endFade, W.fade / 5);
  src.start(t0, Math.random() * 1.5);
  src.stop(t0 + W.maxLength);

  let stopped = false;
  const handle = {
    stop() {
      if (stopped) return;
      stopped = true;
      if (wind === handle) wind = null;
      try {
        const t = c.currentTime;
        const g = master.gain;
        const hold = (g as { cancelAndHoldAtTime?: (when: number) => AudioParam }).cancelAndHoldAtTime;
        if (hold) hold.call(g, t);
        else {
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
        }
        g.setTargetAtTime(0, t, W.fade / 5);
        src.stop(t + W.fade + 0.02);
      } catch {
      }
    },
  };
  wind = handle;
  return handle;
}

export const fallWhistle = voice("fall_whistle", (c, t, g, v) => {
  const F = FALL_WHISTLE;
  tone(c, { freq: F.main.from * v, to: F.main.to * v, start: t, length: F.main.length, volume: F.main.volume * g, peakAt: F.main.peakAt });
  tone(c, { freq: F.overtone.from * v, to: F.overtone.to * v, start: t, length: F.main.length, volume: F.overtone.volume * g, type: "triangle", peakAt: F.main.peakAt });
  hush(c, { type: "bandpass", freq: F.air.freq * v, sweepTo: F.air.sweepTo * v, q: 0.8, start: t, attack: 0.1, length: F.main.length, volume: F.air.volume * g });
});

export const landThud = voice("land_thud", (c, t, g, v) => {
  const L = LAND_THUD;
  tone(c, { freq: L.thump.from * v, to: L.thump.to, start: t, length: L.thump.length, volume: L.thump.volume * g, attack: 0.006 });
  hush(c, { type: "lowpass", freq: L.puff.freq * v, sweepTo: L.puff.sweepTo, q: 0.6, start: t, attack: 0.004, length: L.puff.length, volume: L.puff.volume * g });
  grains(c, t + L.sand.delay, L.sand.count, L.sand.spread, L.sand.volume * g);
});

export const rummage = voice("rummage", (c, t, g, v) => {
  const R = RUMMAGE;
  hush(c, { type: "bandpass", freq: R.bed.freq * v, sweepTo: R.bed.sweepTo * v, q: 0.5, start: t, attack: 0.12, length: R.length - 0.05, volume: R.bed.volume * g });
  for (let i = 0; i < R.rustles.count; i++) {
    const len = between(R.rustles.length);
    hush(c, { type: "bandpass", freq: between(R.rustles.freq) * v, q: 1.5, start: t + rand(0.02, R.length - len - 0.03), attack: 0.008, length: len, volume: between(R.rustles.volume) * g });
  }
  for (let i = 0; i < R.clinks.count; i++) {
    const at = t + rand(R.clinks.from, R.length - 0.15);
    const f = between(R.clinks.freq) * v;
    tone(c, { freq: f, start: at, length: 0.09, volume: R.clinks.volume * g });
    tone(c, { freq: f * 2.4, start: at, length: 0.05, volume: R.clinks.volume * 0.5 * g });
  }
});

export const flagPull = voice("flag_pull", (c, t, g, v) => {
  const P = FLAG_PULL;
  tone(c, { freq: P.pop.from * v, to: P.pop.to * v, start: t, length: P.pop.length, volume: P.pop.volume * g });
  hush(c, { type: "bandpass", freq: P.cloth.freq * v, sweepTo: P.cloth.sweepTo * v, q: 0.8, start: t + P.cloth.delay, attack: P.cloth.attack, length: P.cloth.length, volume: P.cloth.volume * g });
});

export const flagSwing = voice("flag_swing", (c, t, g, v) => {
  const S = FLAG_SWING;
  hush(c, { type: "bandpass", freq: S.freq * v, sweepTo: S.sweepTo * v, q: S.q, start: t, attack: S.attack, length: S.length, volume: S.volume * g });
});

export const flagStab = voice("flag_stab", (c, t, g, v) => {
  const S = FLAG_STAB;
  knock(c, t, S.knock.pitch * v, S.knock.volume * g);
  hush(c, { type: "lowpass", freq: S.sand.freq * v, sweepTo: S.sand.sweepTo, q: 0.6, start: t, attack: 0.004, length: S.sand.length, volume: S.sand.volume * g });
  grains(c, t + S.grains.delay, S.grains.count, S.grains.spread, S.grains.volume * g);
  const H = S.shiver;
  tone(c, { freq: H.freq * v, to: H.to * v, start: t + H.delay, length: H.length, volume: H.volume * g, type: "triangle", tremolo: H.tremolo });
});


export const blink = voice("blink", (c, t, g) => {
  hush(c, { type: "bandpass", freq: between(BLINK.freq), q: BLINK.q, start: t, attack: 0.003, length: BLINK.length, volume: BLINK.volume * g });
});

export const lookAround = voice("look_around", (c, t, g, v) => {
  const L = LOOK_AROUND;
  for (let i = 0; i < 2; i++) {
    const at = t + i * L.gap * rand(0.9, 1.15);
    hush(c, { type: "bandpass", freq: between(L.click.freq) * v, q: L.click.q, start: at, attack: 0.005, length: L.click.length, volume: L.click.volume * g * (1 - i * 0.2) });
    hush(c, { type: "bandpass", freq: L.shuffle.freq * v, q: 0.8, start: at, attack: 0.012, length: L.shuffle.length, volume: L.shuffle.volume * g });
  }
});

export const scratchStroke = voice("scratch_stroke", (c, t, g, v) => {
  const S = SCRATCH;
  const step = S.length / S.bursts.count;
  for (let i = 0; i < S.bursts.count; i++) {
    const k = i / (S.bursts.count - 1);
    const freq = (S.bursts.freq[0] + (S.bursts.freq[1] - S.bursts.freq[0]) * k) * v * rand(0.95, 1.05);
    hush(c, { type: "bandpass", freq, q: S.bursts.q, start: t + i * step, attack: 0.006, length: step * 0.9, volume: S.bursts.volume * g * rand(0.8, 1) });
  }
  tone(c, { freq: S.squeak.from * v, to: S.squeak.to * v, start: t, length: S.length, volume: S.squeak.volume * g, type: "triangle", attack: 0.02 });
});

export const scratch = voice("scratch", (c, t, g, v) => {
  const S = SCRATCH;
  for (let i = 0; i < S.strokes; i++) {
    const at = t + i * S.stroke;
    const step = S.length / S.bursts.count;
    for (let b = 0; b < S.bursts.count; b++) {
      const k = b / (S.bursts.count - 1);
      const freq = (S.bursts.freq[0] + (S.bursts.freq[1] - S.bursts.freq[0]) * k) * v * rand(0.95, 1.05);
      hush(c, { type: "bandpass", freq, q: S.bursts.q, start: at + b * step, attack: 0.006, length: step * 0.9, volume: S.bursts.volume * g * rand(0.8, 1) });
    }
    tone(c, { freq: S.squeak.from * v, to: S.squeak.to * v, start: at, length: S.length, volume: S.squeak.volume * g, type: "triangle", attack: 0.02 });
  }
});

export const waveSwish = voice("wave_swish", (c, t, g, v) => {
  const W = WAVE.swish;
  hush(c, { type: "bandpass", freq: W.freq * v, sweepTo: W.sweepTo * v, q: W.q, start: t, attack: W.attack, length: W.length, volume: W.volume * g });
});

export const wave = voice("wave", (c, t, g, v) => {
  const W = WAVE;
  for (let i = 0; i < W.count; i++) {
    const s = W.swish;
    hush(c, { type: "bandpass", freq: s.freq * v * rand(0.95, 1.08), sweepTo: s.sweepTo * v, q: s.q, start: t + i * W.gap, attack: s.attack, length: s.length, volume: s.volume * g * rand(0.8, 1) });
  }
});

export const step = voice("step", (c, t, g, v) => {
  hush(c, { type: "bandpass", freq: between(STEP.freq) * v, q: STEP.q, start: t, attack: 0.003, length: STEP.length, volume: STEP.volume * g });
  hush(c, { type: "bandpass", freq: between(STEP.freq) * v * STEP.second.pitch, q: STEP.q, start: t + between(STEP.second.delay), attack: 0.003, length: STEP.length, volume: STEP.second.volume * g });
});


export const gestureHop = voice("gesture_hop", (c, t, g, v) => {
  const H = GESTURE_HOP;
  tone(c, { freq: H.from * v, to: H.to * v, start: t, length: H.length, volume: H.volume * g, peakAt: 0.2 });
});

export const gestureClap = voice("gesture_clap", (c, t, g, v) => {
  const C = GESTURE_CLAP;
  for (let i = 0; i < 2; i++) {
    const at = t + i * C.gap * rand(0.95, 1.05);
    const k = 1 - i * 0.12;
    hush(c, { type: "bandpass", freq: C.slap.freq * v, q: C.slap.q, start: at, attack: 0.002, length: C.slap.length, volume: C.slap.volume * g * k });
    hush(c, { type: "highpass", freq: C.tick.freq, start: at, attack: 0.002, length: C.tick.length, volume: C.tick.volume * g * k });
    tone(c, { freq: C.body.from * v, to: C.body.to * v, start: at, length: C.body.length, volume: C.body.volume * g * k });
  }
});

export const gestureDance = voice("gesture_dance", (c, t, g, v) => {
  const D = GESTURE_DANCE;
  D.notes.forEach((note, i) => {
    const at = t + i * D.gap;
    tone(c, { freq: D.boom.from * v, to: D.boom.to * v, start: at, length: D.boom.length, volume: D.boom.volume * g, attack: 0.006 });
    tone(c, { freq: note * v, start: at, length: D.note.length, volume: D.note.volume * g, type: "triangle" });
    hush(c, { type: "highpass", freq: D.tick.freq, start: at + D.gap / 2, attack: 0.003, length: D.tick.length, volume: D.tick.volume * g });
  });
});

export const gestureShake = voice("gesture_shake", (c, t, g, v) => {
  const S = GESTURE_SHAKE;
  for (let i = 0; i < S.pulses; i++) {
    tone(c, { freq: S.pulse.freq * v * rand(0.95, 1.05), start: t + i * S.gap, length: S.pulse.length, volume: S.pulse.volume * g * (1 - i * 0.07), type: "triangle", attack: 0.004 });
  }
  hush(c, { type: "bandpass", freq: S.bed.freq * v, q: 0.8, start: t, attack: 0.02, length: S.bed.length, volume: S.bed.volume * g });
});

export const gestureSink = voice("gesture_sink", (c, t, g, v) => {
  const S = GESTURE_SINK;
  tone(c, { freq: S.tone.from * v, to: S.tone.to * v, start: t, length: S.tone.length, volume: S.tone.volume * g, type: "triangle", peakAt: S.tone.peakAt });
  hush(c, { type: "bandpass", freq: S.breath.freq * v, sweepTo: S.breath.sweepTo * v, q: 0.7, start: t, attack: S.breath.attack, length: S.breath.length, volume: S.breath.volume * g });
});

export const gestureReach = voice("gesture_reach", (c, t, g, v) => {
  const R = GESTURE_REACH;
  hush(c, { type: "bandpass", freq: R.swish.freq * v, sweepTo: R.swish.sweepTo * v, q: R.swish.q, start: t, attack: R.swish.attack, length: R.swish.length, volume: R.swish.volume * g });
  tone(c, { freq: R.tone.from * v, to: R.tone.to * v, start: t, length: R.tone.length, volume: R.tone.volume * g, type: "triangle", peakAt: R.tone.peakAt });
});

export const gesturePlant = voice("gesture_plant", (c, t, g, v) => {
  const P = GESTURE_PLANT;
  knock(c, t, P.knock.pitch * v, P.knock.volume * g);
  grains(c, t + P.grain.delay, 2, 0.05, P.grain.volume * g);
});

export const tapReaction = voice("tap_reaction", (c, t, g, v) => {
  const T = TAP_REACTION;
  tone(c, { freq: T.main.from * v, to: T.main.to * v, start: t, length: T.main.length, volume: T.main.volume * g, type: "triangle", attack: 0.004 });
  tone(c, { freq: T.main.from * v * T.overtone.mul, to: T.main.to * v * T.overtone.mul, start: t, length: T.main.length * 0.8, volume: T.overtone.volume * g });
});


export type CrabSoundName =
  | "surprise" | "gull_call" | "gull_flap" | "claw_grab" | "carry_wind" | "fall_whistle" | "land_thud" | "rummage"
  | "flag_pull" | "flag_swing" | "flag_stab"
  | "blink" | "look_around" | "scratch" | "scratch_stroke" | "wave" | "wave_swish" | "step"
  | "gesture_hop" | "gesture_clap" | "gesture_dance" | "gesture_shake" | "gesture_sink" | "gesture_reach" | "gesture_plant"
  | "tap_reaction";

export const CRAB_SOUNDS: Record<CrabSoundName, (power?: number) => void> = {
  surprise,
  gull_call: gullCall,
  gull_flap: gullFlap,
  claw_grab: clawGrab,
  carry_wind: carryWind,
  fall_whistle: fallWhistle,
  land_thud: landThud,
  rummage,
  flag_pull: flagPull,
  flag_swing: flagSwing,
  flag_stab: flagStab,
  blink,
  look_around: lookAround,
  scratch,
  scratch_stroke: scratchStroke,
  wave,
  wave_swish: waveSwish,
  step,
  gesture_hop: gestureHop,
  gesture_clap: gestureClap,
  gesture_dance: gestureDance,
  gesture_shake: gestureShake,
  gesture_sink: gestureSink,
  gesture_reach: gestureReach,
  gesture_plant: gesturePlant,
  tap_reaction: tapReaction,
};

export function playCrabSound(name: string, power = 1): void {
  (CRAB_SOUNDS as Partial<Record<string, (power?: number) => void>>)[name]?.(power);
}

export function isCrabSound(name: string): name is CrabSoundName {
  return name in CRAB_SOUNDS;
}
