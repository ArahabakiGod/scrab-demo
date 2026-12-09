import { audioContext, blip, noiseHit, rand, slide } from "./sfx";

export function rockGrab(): void {
  const c = audioContext();
  if (!c) return;
  blip(c, 540, c.currentTime, 0.05, 0.03, "triangle");
  noiseHit(c, { type: "highpass", freq: 2200, attack: 0.003, length: 0.04, volume: 0.012 });
}

export function rockThrow(power = 0.5): void {
  const c = audioContext();
  if (!c) return;
  noiseHit(c, { type: "bandpass", freq: 700 + power * 900, q: 0.8, attack: 0.02, length: 0.16 + power * 0.08, volume: 0.012 + power * 0.012, sweepTo: 380 });
}

export function rockLand(hit = 0.6): void {
  const c = audioContext();
  if (!c) return;
  noiseHit(c, { type: "lowpass", freq: 650 + rand(-80, 80), q: 2, attack: 0.003, length: 0.07 + hit * 0.06, volume: 0.02 + hit * 0.035 });
  slide(c, rand(190, 230), 90, 0.09, 0.012 + hit * 0.03, "sine");
}

export function rockPlop(size = 1): void {
  const c = audioContext();
  if (!c) return;
  const t = c.currentTime;
  const low = 1.3 - size * 0.25;
  noiseHit(c, { type: "bandpass", freq: 900 * low, q: 0.8, attack: 0.004, length: 0.3 + size * 0.1, volume: 0.07 + size * 0.015, sweepTo: 320 });
  slide(c, 300 * low, 70, 0.22, 0.07 + size * 0.02, "sine", t);
  slide(c, 520 * low, 200, 0.1, 0.03, "sine", t + 0.07);
  noiseHit(c, { type: "highpass", freq: 2400, start: t + 0.04, attack: 0.01, length: 0.12, volume: 0.025 });
}
