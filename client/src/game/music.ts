import { phaseAtHour } from "@scrab/shared/clock";
import type { DayPhase } from "@scrab/shared/data";
import { useGame, type Screen } from "../state/store";
import { worldHour } from "../state/world";
import { contextRunning, musicContext, musicOut } from "./audioCore";

const MUSIC_LEVEL = 0.9;
const FADE = { in: 4, out: 3 };
const ECHO = { time: 0.43, feedback: 0.38, cutoff: 1700, wet: 0.35 };
const WAIT_MS = 1000;
const FALLBACK_TZ = "UTC";

type Instrument = "kalimba" | "marimba" | "bell";

interface Mood {
  root: number;
  chords: number[][];
  chordSec: [number, number];
  pad: { wave: OscillatorType; cutoff: number; volume: number; attack: number; release: number; detune: number };
  bass: { chance: number; volume: number };
  melody: { scale: number[]; low: number; high: number; instrument: Instrument; volume: number; phrase: [number, number]; step: [number, number]; rest: [number, number] };
  level: number;
}

const MAJOR_PENTA = [0, 2, 4, 7, 9];
const MINOR_PENTA = [0, 3, 5, 7, 10];

type MoodId = "home" | "hub" | "dig";

const MOODS: Record<MoodId, Mood> = {
  home: {
    root: 53,
    chords: [[0, 7, 16], [-3, 4, 12], [-7, 9, 12], [-5, 2, 9], [2, 9, 14]],
    chordSec: [11, 17],
    pad: { wave: "triangle", cutoff: 900, volume: 0.016, attack: 3.5, release: 4.5, detune: 6 },
    bass: { chance: 0.5, volume: 0.03 },
    melody: { scale: MAJOR_PENTA, low: 12, high: 31, instrument: "kalimba", volume: 0.03, phrase: [2, 5], step: [0.38, 0.75], rest: [4, 10] },
    level: 1,
  },
  hub: {
    root: 48,
    chords: [[0, 7, 16], [-3, 7, 12], [5, 9, 16], [2, 9, 14], [-5, 4, 14]],
    chordSec: [9, 14],
    pad: { wave: "sine", cutoff: 1300, volume: 0.02, attack: 3, release: 4, detune: 5 },
    bass: { chance: 0.35, volume: 0.025 },
    melody: { scale: MAJOR_PENTA, low: 14, high: 33, instrument: "marimba", volume: 0.03, phrase: [3, 6], step: [0.28, 0.6], rest: [3, 8] },
    level: 0.95,
  },
  dig: {
    root: 50,
    chords: [[0, 7, 15], [-2, 5, 12], [-5, 3, 10], [3, 10, 15]],
    chordSec: [13, 20],
    pad: { wave: "sine", cutoff: 800, volume: 0.014, attack: 4.5, release: 5, detune: 4 },
    bass: { chance: 0.25, volume: 0.02 },
    melody: { scale: MINOR_PENTA, low: 12, high: 27, instrument: "bell", volume: 0.024, phrase: [2, 4], step: [0.5, 0.95], rest: [7, 15] },
    level: 0.7,
  },
};

const MOOD_OF_SCREEN: Record<Screen, MoodId> = { home: "home", hub: "hub", dig: "dig" };

const PHASE: Record<DayPhase, { cutoff: number; rest: number; shift: number; level: number }> = {
  dawn: { cutoff: 0.85, rest: 1.2, shift: 0, level: 0.9 },
  day: { cutoff: 1, rest: 1, shift: 0, level: 1 },
  dusk: { cutoff: 0.8, rest: 1.25, shift: 0, level: 0.9 },
  night: { cutoff: 0.6, rest: 1.6, shift: -5, level: 0.8 },
};

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function phaseNow(): DayPhase {
  const s = useGame.getState();
  return phaseAtHour(worldHour(s.now, s.save?.timezone.id ?? FALLBACK_TZ));
}

function note(c: AudioContext, out: AudioNode, send: AudioNode, instrument: Instrument, f: number, t: number, volume: number) {
  const spec: Record<Instrument, [number, number, number, number]> = {
    kalimba: [4.02, 0.22, 1.5, 0.22],
    marimba: [3.93, 0.16, 0.9, 0.1],
    bell: [2.76, 0.25, 2.6, 0.8],
  };
  const [ratio, overVol, decay, overDecay] = spec[instrument];
  const voices: [number, number, number][] = [[f, volume, decay], [f * ratio, volume * overVol, overDecay]];
  for (const [freq, vol, len] of voices) {
    if (freq > 9000) continue;
    const osc = c.createOscillator();
    osc.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(g);
    g.connect(out);
    g.connect(send);
    osc.start(t);
    osc.stop(t + len + 0.05);
  }
}

interface Playing {
  id: MoodId;
  stop(fade: number): void;
}

function playMood(c: AudioContext, id: MoodId, dest: AudioNode, send: AudioNode): Playing {
  const m = MOODS[id];
  const out = c.createGain();
  out.gain.setValueAtTime(0, c.currentTime);
  out.gain.linearRampToValueAtTime(m.level, c.currentTime + FADE.in);
  out.connect(dest);
  const padFilter = c.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.Q.value = 0.5;
  padFilter.frequency.value = m.pad.cutoff * PHASE[phaseNow()].cutoff;
  padFilter.connect(out);

  let alive = true;
  let chordTimer = 0;
  let melodyTimer = 0;
  let chord: number[] = m.chords[0]!;
  let chordGain: GainNode | null = null;
  let chordOscs: OscillatorNode[] = [];
  let idx = -1;

  const nextChord = () => {
    if (!alive) return;
    if (contextRunning()) {
      const phase = PHASE[phaseNow()];
      const t = c.currentTime + 0.05;
      const choices = m.chords.filter((ch) => ch !== chord);
      chord = pick(choices.length ? choices : m.chords);
      if (chordGain) {
        chordGain.gain.cancelScheduledValues(t);
        chordGain.gain.setValueAtTime(chordGain.gain.value, t);
        chordGain.gain.linearRampToValueAtTime(0, t + m.pad.release);
        for (const o of chordOscs) o.stop(t + m.pad.release + 0.1);
      }
      const g = c.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(phase.level, t + m.pad.attack);
      g.connect(padFilter);
      chordOscs = chord.map((s) => {
        const osc = c.createOscillator();
        osc.type = m.pad.wave;
        osc.frequency.value = hz(m.root + s);
        osc.detune.value = rand(-m.pad.detune, m.pad.detune);
        const v = c.createGain();
        v.gain.value = m.pad.volume;
        osc.connect(v).connect(g);
        osc.start(t);
        return osc;
      });
      chordGain = g;
      padFilter.frequency.setTargetAtTime(m.pad.cutoff * phase.cutoff * rand(0.8, 1.2), t, 2);
      if (Math.random() < m.bass.chance) {
        const low = hz(m.root + Math.min(...chord) - 12);
        const osc = c.createOscillator();
        osc.frequency.value = low;
        const bg = c.createGain();
        bg.gain.setValueAtTime(0, t);
        bg.gain.linearRampToValueAtTime(m.bass.volume * phase.level, t + 0.6);
        bg.gain.exponentialRampToValueAtTime(0.0001, t + 5);
        osc.connect(bg).connect(out);
        osc.start(t);
        osc.stop(t + 5.1);
      }
    }
    chordTimer = window.setTimeout(nextChord, rand(...m.chordSec) * 1000);
  };

  const phrase = () => {
    if (!alive) return;
    const phase = PHASE[phaseNow()];
    if (!contextRunning()) {
      melodyTimer = window.setTimeout(phrase, WAIT_MS);
      return;
    }
    const mel = m.melody;
    const notes: number[] = [];
    for (let o = -12; o <= 48; o += 12) for (const s of mel.scale) notes.push(o + s);
    const range = notes.filter((n) => n >= mel.low + phase.shift && n <= mel.high + phase.shift);
    if (idx < 0 || idx >= range.length) idx = Math.floor(range.length / 2);
    const count = Math.max(1, Math.round(rand(mel.phrase[0], mel.phrase[1] + (phase.shift < 0 ? -1 : 0))));
    const play = (i: number) => {
      if (!alive) return;
      if (!contextRunning()) {
        melodyTimer = window.setTimeout(phrase, WAIT_MS);
        return;
      }
      idx = Math.max(0, Math.min(range.length - 1, idx + pick([-2, -1, -1, 1, 1, 2, 0, 3, -3])));
      let s = range[idx]!;
      if (i === count - 1) {
        const tones = chord.map((x) => ((x % 12) + 12) % 12);
        const near = range.map((n, j) => ({ n, j })).filter(({ n }) => tones.includes(((n % 12) + 12) % 12));
        const best = near.sort((a, b) => Math.abs(a.j - idx) - Math.abs(b.j - idx))[0];
        if (best) {
          s = best.n;
          idx = best.j;
        }
      }
      const accent = i === 0 ? 1 : rand(0.65, 0.9);
      note(c, out, send, mel.instrument, hz(m.root + s), c.currentTime + 0.03, mel.volume * accent * phase.level);
      const step = rand(...mel.step);
      melodyTimer = i + 1 < count ? window.setTimeout(() => play(i + 1), step * 1000) : window.setTimeout(phrase, (step + rand(...mel.rest) * phase.rest) * 1000);
    };
    play(0);
  };

  nextChord();
  melodyTimer = window.setTimeout(phrase, rand(1.5, 4) * 1000);

  return {
    id,
    stop(fade) {
      alive = false;
      window.clearTimeout(chordTimer);
      window.clearTimeout(melodyTimer);
      const t = c.currentTime;
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(out.gain.value, t);
      out.gain.linearRampToValueAtTime(0, t + fade);
      for (const o of chordOscs) {
        try {
          o.stop(t + fade + 0.1);
        } catch {
        }
      }
      window.setTimeout(() => out.disconnect(), (fade + 0.3) * 1000);
    },
  };
}

interface Engine {
  c: AudioContext;
  master: GainNode;
  send: GainNode;
  mood: Playing | null;
  dispose(): void;
}

function makeEngine(c: AudioContext): Engine {
  const master = c.createGain();
  master.gain.value = MUSIC_LEVEL;
  master.connect(musicOut(c));
  const send = c.createGain();
  send.gain.value = 1;
  const delay = c.createDelay(1);
  delay.delayTime.value = ECHO.time;
  const feedback = c.createGain();
  feedback.gain.value = ECHO.feedback;
  const tone = c.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = ECHO.cutoff;
  const wet = c.createGain();
  wet.gain.value = ECHO.wet;
  send.connect(delay).connect(tone).connect(feedback).connect(delay);
  tone.connect(wet).connect(master);
  return {
    c,
    master,
    send,
    mood: null,
    dispose() {
      master.disconnect();
      send.disconnect();
      feedback.disconnect();
    },
  };
}

let installed = false;

export function installMusic(): void {
  if (installed) return;
  installed = true;
  let engine: Engine | null = null;
  let waitTimer = 0;
  let lastKey = "";

  const shutdown = () => {
    const e = engine;
    if (!e) return;
    engine = null;
    e.mood?.stop(FADE.out);
    window.setTimeout(() => e.dispose(), (FADE.out + 0.5) * 1000);
  };

  const sync = () => {
    const s = useGame.getState();
    const want = s.status === "ready" && s.settings.music && s.settings.musicVolume > 0 && !document.hidden;
    window.clearTimeout(waitTimer);
    if (!want) return shutdown();
    if (!contextRunning()) {
      waitTimer = window.setTimeout(sync, WAIT_MS);
      return;
    }
    const c = musicContext();
    if (!c) return shutdown();
    if (engine && engine.c !== c) shutdown();
    engine ??= makeEngine(c);
    const id = MOOD_OF_SCREEN[s.screen];
    if (engine.mood?.id === id) return;
    engine.mood?.stop(FADE.out);
    engine.mood = playMood(c, id, engine.master, engine.send);
  };

  useGame.subscribe((s) => {
    const key = `${s.status}|${s.screen}|${s.settings.music}|${s.settings.musicVolume > 0}`;
    if (key === lastKey) return;
    lastKey = key;
    sync();
  });
  document.addEventListener("visibilitychange", sync);
  sync();
}
