import { useGame } from "../state/store";

const VOLUME_CURVE = 2;
const BUS_GLIDE = 0.06;
const DUCK = { level: 0.45, fall: 0.12, rise: 0.7 };

let ctx: AudioContext | null = null;
let sfxBus: GainNode | null = null;
let musicBus: GainNode | null = null;
let duck: GainNode | null = null;
let noise: AudioBuffer | null = null;

const settings = () => useGame.getState().settings;
const curve = (v: number) => Math.max(0, Math.min(1, v)) ** VOLUME_CURVE;

function busLevels(): { sfx: number; music: number } {
  const s = settings();
  return { sfx: s.sound ? curve(s.soundVolume) : 0, music: s.music ? curve(s.musicVolume) : 0 };
}

function wanted(): boolean {
  const s = settings();
  return (s.sound && s.soundVolume > 0) || (s.music && s.musicVolume > 0);
}

function ensure(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof AudioContext === "undefined") return null;
  const c = new AudioContext();
  const levels = busLevels();
  sfxBus = c.createGain();
  sfxBus.gain.value = levels.sfx;
  sfxBus.connect(c.destination);
  duck = c.createGain();
  duck.connect(c.destination);
  musicBus = c.createGain();
  musicBus.gain.value = levels.music;
  musicBus.connect(duck);
  ctx = c;
  return c;
}

function wake(c: AudioContext) {
  if (c.state === "suspended" && !document.hidden) void c.resume().catch(() => undefined);
}

export function sfxContext(): AudioContext | null {
  const s = settings();
  if (!s.sound || s.soundVolume <= 0) return null;
  const c = ensure();
  if (c) wake(c);
  return c;
}

export function musicContext(): AudioContext | null {
  const s = settings();
  if (!s.music || s.musicVolume <= 0) return null;
  const c = ensure();
  if (c) wake(c);
  return c;
}

export function contextRunning(): boolean {
  return ctx?.state === "running";
}

export function sfxOut(c: AudioContext): AudioNode {
  return c === ctx && sfxBus ? sfxBus : c.destination;
}

export function musicOut(c: AudioContext): AudioNode {
  return c === ctx && musicBus ? musicBus : c.destination;
}

export function duckMusic(seconds: number): void {
  if (!ctx || !duck) return;
  const g = duck.gain;
  const t = ctx.currentTime;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.setTargetAtTime(DUCK.level, t, DUCK.fall);
  g.setTargetAtTime(1, t + seconds, DUCK.rise);
}

let lastCue = -Infinity;

export function markCue(): void {
  lastCue = performance.now();
}

export function cueAge(): number {
  return performance.now() - lastCue;
}

export function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === c.sampleRate) return noise;
  noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return noise;
}

export function closeAudio(): void {
  const c = ctx;
  ctx = null;
  sfxBus = musicBus = duck = null;
  noise = null;
  if (c && c.state !== "closed") void c.close();
}

let installed = false;

export function installAudio(): void {
  if (installed) return;
  installed = true;

  const sync = () => {
    if (!ctx) return;
    const levels = busLevels();
    const t = ctx.currentTime;
    sfxBus?.gain.setTargetAtTime(levels.sfx, t, BUS_GLIDE);
    musicBus?.gain.setTargetAtTime(levels.music, t, BUS_GLIDE);
    if (document.hidden || !wanted()) {
      if (ctx.state === "running") void ctx.suspend().catch(() => undefined);
    } else {
      wake(ctx);
    }
  };

  let last = settings();
  useGame.subscribe((s) => {
    if (s.settings === last) return;
    last = s.settings;
    sync();
  });
  document.addEventListener("visibilitychange", sync);

  const touch = () => {
    if (document.hidden || !wanted()) return;
    const c = ensure();
    if (c) wake(c);
  };
  window.addEventListener("pointerdown", touch, { capture: true, passive: true });
  window.addEventListener("keydown", touch, { capture: true, passive: true });
}
