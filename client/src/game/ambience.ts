import { useGame } from "../state/store";
import { hubSkyNow } from "../state/world";
import { sfxOut } from "./audioCore";
import { audioContext } from "./sfx";

const NOISE_SECONDS = 8;
const WAVE_HZ = 0.11;
const GULL_EVERY: [number, number] = [14, 34];

const NIGHT = {
  poll: 3000,
  glide: 5,
  waves: { cutoff: 300, level: 0.85, depth: 0.6, hz: 0.07 },
  foam: 0.35,
  wind: 0.5,
  silentGulls: 0.5,
  crickets: { every: [10, 25] as [number, number], from: 0.5, freq: [4300, 4900] as [number, number], chirps: [3, 6] as [number, number], gap: 0.3, pulses: 3, pulse: 0.022, pulseGap: 0.036, volume: 0.007 },
};
const smoothNight = (n: number) => {
  const t = Math.max(0, Math.min(1, (n - 0.2) / 0.6));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

let brown: AudioBuffer | null = null;

function brownNoise(c: AudioContext): AudioBuffer {
  if (brown) return brown;
  brown = c.createBuffer(1, c.sampleRate * NOISE_SECONDS, c.sampleRate);
  const data = brown.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    data[i] = last * 3.5;
  }
  const fade = Math.floor(c.sampleRate / 2);
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    data[data.length - fade + i] = data[data.length - fade + i]! * (1 - k) + data[i]! * k;
  }
  return brown;
}

function wobble(c: AudioContext, target: GainNode, base: number, depth: number, hz: number, phase = 0) {
  target.gain.value = base;
  const lfo = c.createOscillator();
  lfo.frequency.value = hz;
  const amount = c.createGain();
  amount.gain.value = depth;
  lfo.connect(amount).connect(target.gain);
  lfo.start(c.currentTime + phase);
  return { lfo, amount };
}

function cricket(c: AudioContext, out: AudioNode) {
  const k = NIGHT.crickets;
  const f = k.freq[0] + Math.random() * (k.freq[1] - k.freq[0]);
  const chirps = Math.round(k.chirps[0] + Math.random() * (k.chirps[1] - k.chirps[0]));
  const t0 = c.currentTime + 0.05;
  const end = t0 + chirps * k.gap + 0.1;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, t0);
  for (let j = 0; j < chirps; j++) {
    for (let p = 0; p < k.pulses; p++) {
      const t = t0 + j * k.gap + p * k.pulseGap;
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(k.volume, t + k.pulse * 0.4);
      gain.gain.linearRampToValueAtTime(0, t + k.pulse);
    }
  }
  gain.connect(out);
  for (const detune of [1, 1.012]) {
    const osc = c.createOscillator();
    osc.type = "sine";
    osc.frequency.value = f * detune;
    osc.connect(gain);
    osc.start(t0);
    osc.stop(end);
  }
  window.setTimeout(() => gain.disconnect(), (end - c.currentTime) * 1000 + 200);
}

function gull(c: AudioContext, out: AudioNode) {
  const notes = 2 + Math.floor(Math.random() * 2);
  const base = 1100 + Math.random() * 500;
  for (let i = 0; i < notes; i++) {
    const t = c.currentTime + i * 0.28;
    const osc = c.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(base * (1.1 - i * 0.08), t);
    osc.frequency.exponentialRampToValueAtTime(base * 0.62, t + 0.24);
    const vib = c.createOscillator();
    vib.frequency.value = 38;
    const vibDepth = c.createGain();
    vibDepth.gain.value = 35;
    vib.connect(vibDepth).connect(osc.frequency);
    const gain = c.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.018, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(gain).connect(out);
    osc.start(t);
    vib.start(t);
    osc.stop(t + 0.34);
    vib.stop(t + 0.34);
  }
}

interface Running {
  stop(): void;
}

function run(c: AudioContext): Running {
  const t = c.currentTime;
  const master = c.createGain();
  master.gain.setValueAtTime(0, t);
  master.gain.linearRampToValueAtTime(1, t + 2.5);
  master.connect(sfxOut(c));

  const nodes: AudioScheduledSourceNode[] = [];
  const noiseLoop = (): AudioBufferSourceNode => {
    const src = c.createBufferSource();
    src.buffer = brownNoise(c);
    src.loop = true;
    src.start(t, Math.random() * NOISE_SECONDS);
    nodes.push(src);
    return src;
  };

  const waveFilter = c.createBiquadFilter();
  waveFilter.type = "lowpass";
  waveFilter.frequency.value = 520;
  const waveGain = c.createGain();
  const waves = wobble(c, waveGain, 0.05, 0.04, WAVE_HZ);
  nodes.push(waves.lfo);
  noiseLoop().connect(waveFilter).connect(waveGain).connect(master);

  const foamFilter = c.createBiquadFilter();
  foamFilter.type = "bandpass";
  foamFilter.frequency.value = 1900;
  foamFilter.Q.value = 0.5;
  const foamGain = c.createGain();
  const foam = wobble(c, foamGain, 0.006, 0.006, WAVE_HZ, 0.6);
  nodes.push(foam.lfo);
  noiseLoop().connect(foamFilter).connect(foamGain).connect(master);

  const windFilter = c.createBiquadFilter();
  windFilter.type = "bandpass";
  windFilter.frequency.value = 650;
  windFilter.Q.value = 0.7;
  const windGain = c.createGain();
  const breeze = wobble(c, windGain, 0.012, 0.01, 0.045);
  nodes.push(breeze.lfo);
  noiseLoop().connect(windFilter).connect(windGain).connect(master);

  let night = hubSkyNow().night;
  const mood = (first: boolean) => {
    const k = smoothNight(night);
    const now = c.currentTime;
    const to = (p: AudioParam, v: number) => (first ? (p.value = v) : p.setTargetAtTime(v, now, NIGHT.glide));
    to(waveFilter.frequency, lerp(520, NIGHT.waves.cutoff, k));
    to(waveGain.gain, lerp(0.05, 0.05 * NIGHT.waves.level, k));
    to(waves.amount.gain, lerp(0.04, 0.04 * NIGHT.waves.depth, k));
    to(waves.lfo.frequency, lerp(WAVE_HZ, NIGHT.waves.hz, k));
    to(foam.lfo.frequency, lerp(WAVE_HZ, NIGHT.waves.hz, k));
    to(foamGain.gain, lerp(0.006, 0.006 * NIGHT.foam, k));
    to(foam.amount.gain, lerp(0.006, 0.006 * NIGHT.foam, k));
    to(windGain.gain, lerp(0.012, 0.012 * NIGHT.wind, k));
    to(breeze.amount.gain, lerp(0.01, 0.01 * NIGHT.wind, k));
  };
  mood(true);
  const moodTimer = window.setInterval(() => {
    night = hubSkyNow().night;
    mood(false);
  }, NIGHT.poll);

  let timer = 0;
  const schedule = () => {
    const [a, b] = GULL_EVERY;
    timer = window.setTimeout(() => {
      if (night < NIGHT.silentGulls) gull(c, master);
      schedule();
    }, (a + Math.random() * (b - a)) * 1000);
  };
  schedule();

  let cricketTimer = 0;
  const scheduleCricket = () => {
    const [a, b] = NIGHT.crickets.every;
    cricketTimer = window.setTimeout(() => {
      if (night >= NIGHT.crickets.from) cricket(c, master);
      scheduleCricket();
    }, (a + Math.random() * (b - a)) * 1000);
  };
  scheduleCricket();

  return {
    stop() {
      window.clearTimeout(timer);
      window.clearTimeout(cricketTimer);
      window.clearInterval(moodTimer);
      const now = c.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(master.gain.value, now);
      master.gain.linearRampToValueAtTime(0, now + 0.6);
      window.setTimeout(() => {
        for (const n of nodes) {
          try {
            n.stop();
          } catch {
          }
        }
        master.disconnect();
      }, 700);
    },
  };
}

export function startAmbience(): () => void {
  let running: Running | null = null;

  const sync = () => {
    const wanted = useGame.getState().settings.sound && !document.hidden;
    if (wanted && !running) {
      const c = audioContext();
      if (c) running = run(c);
    } else if (!wanted && running) {
      running.stop();
      running = null;
    }
  };

  sync();
  const unsubscribe = useGame.subscribe(sync);
  document.addEventListener("visibilitychange", sync);
  const wake = () => void audioContext();
  window.addEventListener("pointerdown", wake, { once: true });

  return () => {
    unsubscribe();
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("pointerdown", wake);
    running?.stop();
    running = null;
  };
}
