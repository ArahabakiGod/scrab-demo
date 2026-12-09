import { useGame, type Screen } from "../state/store";
import { useLookOverride, worldWeather } from "../state/world";
import { contextRunning, noiseBuffer, sfxContext, sfxOut } from "./audioCore";
import { WEATHER_LOOKS } from "./look";

const RAIN = { highpass: 450, open: { cutoff: 5000, volume: 0.03 }, home: { cutoff: 850, volume: 0.075 } };
const WIND = { freq: 360, q: 0.45, volume: 0.028, homeVolume: 0.015, gustHz: 0.06, gust: 0.4 };
const THUNDER = { delay: [0.5, 2] as const, length: [2.4, 3.6] as const, volume: 0.65, cutoff: 170, mid: 380, crack: 0.3 };
const THUNDER_HOME = 0.55;
const GLIDE = 1.5;
const CHECK_MS = 4000;

interface Layer {
  gain: GainNode;
  filter: BiquadFilterNode;
  stop(): void;
}

let rain: Layer | null = null;
let wind: Layer | null = null;
let homeMuffle = false;

function noiseLayer(c: AudioContext, setup: (src: AudioBufferSourceNode, gain: GainNode) => BiquadFilterNode, extra: AudioScheduledSourceNode[] = []): Layer {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const gain = c.createGain();
  gain.gain.value = 0;
  gain.connect(sfxOut(c));
  const filter = setup(src, gain);
  src.start(c.currentTime, Math.random() * 1.5);
  return {
    gain,
    filter,
    stop() {
      const t = c.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + GLIDE);
      for (const n of [src, ...extra]) n.stop(t + GLIDE + 0.1);
      src.onended = () => gain.disconnect();
    },
  };
}

function makeRain(c: AudioContext): Layer {
  return noiseLayer(c, (src, gain) => {
    const hp = c.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = RAIN.highpass;
    const lp = c.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = RAIN.open.cutoff;
    src.connect(hp).connect(lp).connect(gain);
    return lp;
  });
}

function makeWind(c: AudioContext): Layer {
  const lfo = c.createOscillator();
  lfo.frequency.value = WIND.gustHz;
  const depth = c.createGain();
  const layer = noiseLayer(
    c,
    (src, gain) => {
      const bp = c.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = WIND.freq;
      bp.Q.value = WIND.q;
      const swell = c.createGain();
      swell.gain.value = 1;
      depth.gain.value = WIND.gust;
      lfo.connect(depth).connect(swell.gain);
      src.connect(bp).connect(swell).connect(gain);
      return bp;
    },
    [lfo],
  );
  lfo.start();
  return layer;
}

function screenNow(): Screen {
  return useGame.getState().screen;
}

function sync() {
  const s = useGame.getState();
  const on = s.status === "ready" && s.settings.sound && s.settings.soundVolume > 0 && !document.hidden && contextRunning();
  const look = WEATHER_LOOKS[worldWeather(s.now, s.save?.timezone.id ?? "UTC")] ?? {};
  const rainAmount = on ? (look.rain ?? 0) : 0;
  const windAmount = on ? (look.wind ?? 0) : 0;
  const home = screenNow() === "home";
  homeMuffle = home;

  const c = on ? sfxContext() : null;
  if (rainAmount > 0 && c) {
    rain ??= makeRain(c);
    const mode = home ? RAIN.home : RAIN.open;
    rain.filter.frequency.setTargetAtTime(mode.cutoff, c.currentTime, GLIDE / 3);
    rain.gain.gain.setTargetAtTime(mode.volume * rainAmount, c.currentTime, GLIDE / 3);
  } else if (rain) {
    rain.stop();
    rain = null;
  }
  if (windAmount > 0 && c) {
    wind ??= makeWind(c);
    wind.gain.gain.setTargetAtTime((home ? WIND.homeVolume : WIND.volume) * windAmount, c.currentTime, GLIDE / 3);
  } else if (wind) {
    wind.stop();
    wind = null;
  }
}

export function thunder(): void {
  const c = sfxContext();
  if (!c || !contextRunning()) return;
  const t = c.currentTime + THUNDER.delay[0] + Math.random() * (THUNDER.delay[1] - THUNDER.delay[0]);
  const len = THUNDER.length[0] + Math.random() * (THUNDER.length[1] - THUNDER.length[0]);
  const loud = THUNDER.volume * (homeMuffle ? THUNDER_HOME : 1);
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  src.loop = true;
  const low = c.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = homeMuffle ? THUNDER.cutoff * 0.75 : THUNDER.cutoff;
  const mid = c.createBiquadFilter();
  mid.type = "bandpass";
  mid.frequency.value = THUNDER.mid;
  mid.Q.value = 0.8;
  const midGain = c.createGain();
  midGain.gain.value = homeMuffle ? 0.12 : 0.22;
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(loud, t + 0.12);
  let at = t + 0.12;
  let level = loud;
  while (at < t + len * 0.7) {
    at += 0.35 + Math.random() * 0.5;
    level *= 0.55 + Math.random() * 0.25;
    gain.gain.linearRampToValueAtTime(level * 0.5, at - 0.15);
    gain.gain.linearRampToValueAtTime(level, at);
  }
  gain.gain.exponentialRampToValueAtTime(0.0001, t + len);
  src.connect(low).connect(gain);
  src.connect(mid).connect(midGain).connect(gain);
  gain.connect(sfxOut(c));
  src.start(t, Math.random() * 1.5);
  src.stop(t + len + 0.1);
  src.onended = () => gain.disconnect();
  if (!homeMuffle && Math.random() < THUNDER.crack) {
    const crack = c.createBufferSource();
    crack.buffer = noiseBuffer(c);
    const bp = c.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 900;
    bp.Q.value = 0.7;
    const cg = c.createGain();
    cg.gain.setValueAtTime(0, t);
    cg.gain.linearRampToValueAtTime(0.06, t + 0.01);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    crack.connect(bp).connect(cg).connect(sfxOut(c));
    crack.start(t, Math.random());
    crack.stop(t + 0.4);
  }
}

let installed = false;

export function installWeatherSound(): void {
  if (installed) return;
  installed = true;
  let lastKey = "";
  useGame.subscribe((s) => {
    const key = `${s.status}|${s.screen}|${s.settings.sound}|${s.settings.soundVolume > 0}`;
    if (key === lastKey) return;
    lastKey = key;
    sync();
  });
  useLookOverride.subscribe(sync);
  document.addEventListener("visibilitychange", sync);
  window.setInterval(sync, CHECK_MS);
}
