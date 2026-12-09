import { duckMusic, noiseBuffer, sfxContext, sfxOut } from "./audioCore";

interface Voice {
  pitch: number;
  spread: number;
  rate: number;
  legato: number;
  wave: OscillatorType;
  formant: number;
  q: number;
  cutoff: number;
  breath: number;
  bend: number;
  vibrato: [number, number];
  ending: number;
  sing?: boolean;
  volume: number;
  maxSyllables: number;
}

const VOICES: Record<string, Voice> = {
  turtle: { pitch: 175, spread: 2, rate: 7, legato: 0.8, wave: "triangle", formant: 0.85, q: 3, cutoff: 1800, breath: 0.25, bend: -0.8, vibrato: [5.5, 0.4], ending: -3, volume: 0.045, maxSyllables: 16 },
  gull: { pitch: 520, spread: 4, rate: 15, legato: 0.6, wave: "sawtooth", formant: 1.25, q: 3, cutoff: 3200, breath: 0.3, bend: -3, vibrato: [0, 0], ending: -4, volume: 0.048, maxSyllables: 26 },
  hermit: { pitch: 240, spread: 1.5, rate: 9, legato: 0.72, wave: "sawtooth", formant: 1, q: 9, cutoff: 2000, breath: 0.12, bend: 0, vibrato: [4, 0.15], ending: 4, volume: 0.049, maxSyllables: 22 },
  octopus: { pitch: 320, spread: 5, rate: 13, legato: 0.55, wave: "sine", formant: 1.15, q: 4, cutoff: 2600, breath: 0.1, bend: 5, vibrato: [0, 0], ending: 5, volume: 0.05, maxSyllables: 24 },
  otter: { pitch: 360, spread: 3.5, rate: 14, legato: 0.62, wave: "triangle", formant: 1.1, q: 4, cutoff: 2600, breath: 0.14, bend: 2, vibrato: [0, 0], ending: 3, volume: 0.05, maxSyllables: 24 },
  seal: { pitch: 150, spread: 2, rate: 6.5, legato: 0.85, wave: "triangle", formant: 0.8, q: 3, cutoff: 1500, breath: 0.3, bend: -1.5, vibrato: [3, 0.2], ending: -4, volume: 0.05, maxSyllables: 14 },
  jellyfish: { pitch: 660, spread: 6, rate: 5.5, legato: 0.95, wave: "sine", formant: 1.4, q: 2, cutoff: 3000, breath: 0.3, bend: 0.5, vibrato: [6, 0.25], ending: 2, sing: true, volume: 0.021, maxSyllables: 14 },
};

const DEFAULT_VOICE: Voice = { pitch: 300, spread: 3, rate: 11, legato: 0.65, wave: "triangle", formant: 1, q: 4, cutoff: 2400, breath: 0.15, bend: 0, vibrato: [0, 0], ending: 0, volume: 0.05, maxSyllables: 20 };

const VOWEL_F2: Record<Vowel, number> = { a: 1250, o: 900, u: 700, e: 1800, i: 2300, y: 1500 };
const PAUSE = { word: 0.35, comma: 1.4, stop: 2.4 };
const EXCLAIM_UP = 2;
const QUESTION_UP = 3;
const DECLINATION = 1.5;
const POP_LEVEL = 0.7;
const PENTATONIC = [0, 2, 4, 7, 9];

type Vowel = "a" | "o" | "u" | "e" | "i" | "y";
type Consonant = "hiss" | "pop" | "soft" | null;

interface Syllable {
  vowel: Vowel;
  consonant: Consonant;
  pause: number;
  mark: "?" | "!" | null;
}

const VOWELS: Record<string, Vowel> = {
  а: "a", я: "a", a: "a", á: "a", ä: "e", à: "a",
  о: "o", ё: "o", o: "o", ö: "e", ó: "o",
  у: "u", ю: "u", u: "u", ü: "i", ú: "u",
  е: "e", э: "e", e: "e", é: "e", è: "e", ê: "e",
  и: "i", i: "i", í: "i", y: "i",
  ы: "y",
};
const HISS = new Set("сшщчжзцфхszcfhxjç");
const POP = new Set("пткбдгpbtdkgq");
const CJK = /[぀-ヿ㐀-鿿가-힯]/;
const CJK_VOWELS: Vowel[] = ["a", "i", "u", "e", "o"];

function syllables(text: string): Syllable[] {
  const out: Syllable[] = [];
  let consonant: Consonant = null;
  for (const ch of text.toLowerCase()) {
    const vowel = VOWELS[ch] ?? (CJK.test(ch) ? CJK_VOWELS[ch.charCodeAt(0) % CJK_VOWELS.length]! : null);
    if (vowel) {
      out.push({ vowel, consonant, pause: 0, mark: null });
      consonant = null;
      continue;
    }
    const last = out[out.length - 1];
    if (HISS.has(ch)) consonant = "hiss";
    else if (POP.has(ch)) consonant = consonant ?? "pop";
    else if (/\p{L}/u.test(ch)) consonant = consonant ?? "soft";
    else if (!last) continue;
    else if (ch === " ") last.pause = Math.max(last.pause, PAUSE.word);
    else if (ch === "," || ch === ";" || ch === ":" || ch === "—") last.pause = Math.max(last.pause, PAUSE.comma);
    else if (ch === "." || ch === "…" || ch === "!" || ch === "?") {
      last.pause = PAUSE.stop;
      if (ch === "?" || ch === "!") last.mark = ch;
    }
  }
  return out;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const semi = (s: number) => 2 ** (s / 12);
function toPentatonic(s: number): number {
  const oct = Math.floor(s / 12);
  const within = s - oct * 12;
  let best = PENTATONIC[0]!;
  for (const p of [...PENTATONIC, 12]) if (Math.abs(p - within) < Math.abs(best - within)) best = p;
  return oct * 12 + best;
}

interface Speaking {
  stop(): void;
}

let current: Speaking | null = null;

function say(voice: Voice, list: Syllable[]): number {
  const c = sfxContext();
  if (!c || list.length === 0) return 0;
  current?.stop();

  const t0 = c.currentTime + 0.03;
  const out = c.createGain();
  out.gain.value = voice.volume;
  out.connect(sfxOut(c));

  const osc = c.createOscillator();
  osc.type = voice.wave;
  const env = c.createGain();
  env.gain.value = 0;
  const body = c.createBiquadFilter();
  body.type = "lowpass";
  body.frequency.value = voice.cutoff;
  body.Q.value = 0.7;
  const formant = c.createBiquadFilter();
  formant.type = "bandpass";
  formant.Q.value = voice.q;
  const color = c.createGain();
  color.gain.value = 1.6;
  osc.connect(env);
  env.connect(body).connect(out);
  env.connect(formant).connect(color).connect(out);

  const noise = c.createBufferSource();
  noise.buffer = noiseBuffer(c);
  noise.loop = true;
  const hiss = c.createBiquadFilter();
  hiss.type = "highpass";
  hiss.frequency.value = 3200 * voice.formant;
  const breath = c.createGain();
  breath.gain.value = 0;
  noise.connect(hiss).connect(breath).connect(out);

  let lfo: OscillatorNode | null = null;
  if (voice.vibrato[1] > 0) {
    lfo = c.createOscillator();
    lfo.frequency.value = voice.vibrato[0];
    const depth = c.createGain();
    depth.gain.value = voice.pitch * (semi(voice.vibrato[1]) - 1);
    lfo.connect(depth).connect(osc.frequency);
  }

  const n = list.length;
  const slot = 1 / voice.rate;
  let t = t0;
  osc.frequency.setValueAtTime(voice.pitch, t0);
  list.forEach((s, i) => {
    const last = i === n - 1 || s.mark !== null;
    const d = slot * rand(0.85, 1.15);
    let st = rand(-0.5, 0.5) * voice.spread - (DECLINATION * i) / Math.max(1, n - 1);
    if (last) st += voice.ending + (s.mark === "?" ? QUESTION_UP : s.mark === "!" ? EXCLAIM_UP : 0);
    if (voice.sing) st = toPentatonic(Math.round(st));
    const f = voice.pitch * semi(st);
    const loud = s.mark === "!" ? 1 : rand(0.75, 0.95);
    const lead = s.consonant === "hiss" ? 0.035 : 0;
    if (s.consonant === "hiss") {
      breath.gain.setValueAtTime(0, t);
      breath.gain.linearRampToValueAtTime(voice.breath * 0.8, t + 0.012);
      breath.gain.linearRampToValueAtTime(0, t + lead + 0.01);
    } else if (s.consonant === "pop") {
      breath.gain.setValueAtTime(voice.breath * POP_LEVEL, t);
      breath.gain.linearRampToValueAtTime(0, t + 0.012);
    }
    const on = t + lead;
    const off = on + Math.max(0.03, d * voice.legato);
    osc.frequency.setValueAtTime(f, on);
    if (voice.bend !== 0) osc.frequency.exponentialRampToValueAtTime(f * semi(voice.bend), off);
    formant.frequency.setValueAtTime(VOWEL_F2[s.vowel] * voice.formant, on);
    env.gain.setValueAtTime(0, on);
    env.gain.linearRampToValueAtTime(loud, on + 0.012);
    env.gain.setValueAtTime(loud * 0.85, Math.max(on + 0.014, off - 0.02));
    env.gain.linearRampToValueAtTime(0, off);
    t = on + d + s.pause * slot;
  });

  const end = t;
  osc.start(t0);
  noise.start(t0, Math.random());
  lfo?.start(t0);
  const nodes: AudioScheduledSourceNode[] = [osc, noise, ...(lfo ? [lfo] : [])];
  for (const node of nodes) node.stop(end + 0.1);

  const speaking: Speaking = {
    stop() {
      const now = c.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(0, now + 0.05);
      for (const node of nodes) {
        try {
          node.stop(now + 0.06);
        } catch {
        }
      }
    },
  };
  current = speaking;
  osc.onended = () => {
    out.disconnect();
    if (current === speaking) current = null;
  };
  const length = end - c.currentTime;
  duckMusic(length);
  return length;
}

export function speak(merchantId: string, text: string): void {
  const voice = VOICES[merchantId] ?? DEFAULT_VOICE;
  say(voice, syllables(text).slice(0, voice.maxSyllables));
}

const REACTIONS: Record<"happy" | "thanks", Syllable[]> = {
  happy: [
    { vowel: "o", consonant: "soft", pause: 0, mark: null },
    { vowel: "a", consonant: "soft", pause: 0, mark: "!" },
  ],
  thanks: [
    { vowel: "a", consonant: "hiss", pause: 0, mark: null },
    { vowel: "i", consonant: "pop", pause: 0, mark: null },
    { vowel: "o", consonant: "soft", pause: 0, mark: "!" },
  ],
};

export function react(merchantId: string, kind: "happy" | "thanks"): void {
  say(VOICES[merchantId] ?? DEFAULT_VOICE, REACTIONS[kind]);
}
