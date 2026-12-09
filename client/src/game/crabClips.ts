import data from "./crabClips.json";
import { clipLength } from "./crabRig";

export type ClipPlace = "home" | "dig";
export type Chances = Readonly<Record<string, number>>;
export type Seconds = readonly number[];
interface Idle { everySec: Seconds; chances: Chances }

export const BLINK: Idle = data.blink;
export const IDLE: Record<ClipPlace, Idle> = { home: data.places.home.idle, dig: data.places.dig.idle };
export const HOME_TOUCH = { tap: data.places.home.tap.chances as Chances, hold: data.places.home.hold.chances as Chances };
export const VISIT_EMOTES = data.places.visit as Record<string, { chances: Chances }>;

export function pickClip(chances: Chances | undefined, random: () => number = Math.random): string | null {
  const known = Object.entries(chances ?? {}).filter(([name, weight]) => {
    if (weight <= 0) return false;
    if (clipLength(name) === null) { console.warn(`crabClips.json: в проекте редактора нет клипа «${name}»`); return false; }
    return true;
  });
  const total = known.reduce((sum, [, weight]) => sum + weight, 0);
  if (total <= 0) return null;
  let roll = random() * total;
  for (const [name, weight] of known) {
    roll -= weight;
    if (roll < 0) return name;
  }
  return known[known.length - 1]![0];
}

export const rollSeconds = ([from = 0, to = from]: Seconds, random: () => number = Math.random): number => from + random() * (to - from);

export interface HeldFlagDef { show: readonly [number, number]; part: string; grip: readonly [number, number]; gripAt: number; tilt: readonly (readonly [number, number])[] }
const PROPS = data.props as unknown as Record<string, { flag?: HeldFlagDef }>;
export const heldFlagDef = (clip: string | undefined): HeldFlagDef | null => (clip ? PROPS[clip]?.flag ?? null : null);

export function keyed(keys: readonly (readonly [number, number])[], t: number): number {
  const first = keys[0], last = keys[keys.length - 1];
  if (!first || !last) return 0;
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [t0, v0] = keys[i]!, [t1, v1] = keys[i + 1]!;
    if (t <= t1) { const u = (t - t0) / Math.max(1e-6, t1 - t0); return v0 + (v1 - v0) * u * u * (3 - 2 * u); }
  }
  return last[1];
}
