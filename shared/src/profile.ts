import { socialData } from "./data";
import { levelReward, MAX_CRAB_LEVEL } from "./crab";

export type ProfileSlot = "frame" | "background" | "title";

export const PROFILE_SLOTS: readonly ProfileSlot[] = ["frame", "background", "title"];

export type CrabProfile = Record<ProfileSlot, string>;

interface Cosmetic {
  id: string;
  type: string;
  source: string;
}

const cosmetics = socialData.profile_cosmetics as Cosmetic[];

const unlockLevels: Record<string, number | null> = {};
for (const c of cosmetics) {
  if (c.source === "default") unlockLevels[c.id] = 1;
  else if (c.source === "level") {
    let found: number | null = null;
    for (let level = 2; level <= MAX_CRAB_LEVEL && found === null; level++) if (levelReward(level).profile.includes(c.id)) found = level;
    unlockLevels[c.id] = found;
  } else unlockLevels[c.id] = null;
}

export const DEFAULT_PROFILE: CrabProfile = Object.fromEntries(
  PROFILE_SLOTS.map((slot) => [slot, cosmetics.find((c) => c.type === slot && c.source === "default")!.id]),
) as CrabProfile;

export function profileOptions(slot: ProfileSlot): { id: string; unlockLevel: number | null; source: string }[] {
  return cosmetics
    .filter((c) => c.type === slot)
    .map((c) => ({ id: c.id, unlockLevel: unlockLevels[c.id] ?? null, source: c.source }))
    .sort((a, b) => (a.unlockLevel ?? Infinity) - (b.unlockLevel ?? Infinity));
}

export type ProfileOwner = { level: number; unlocks?: readonly string[] };

export function profileOwned(crab: ProfileOwner, id: string): boolean {
  if (crab.unlocks?.includes(id)) return true;
  const from = unlockLevels[id];
  return from !== undefined && from !== null && crab.level >= from;
}

export function profileOf(crab: ProfileOwner & { profile?: Partial<CrabProfile> }): CrabProfile {
  const out = { ...DEFAULT_PROFILE };
  for (const slot of PROFILE_SLOTS) {
    const id = crab.profile?.[slot];
    if (id && profileOptions(slot).some((o) => o.id === id) && profileOwned(crab, id)) out[slot] = id;
  }
  return out;
}

export function applyProfileChoice(crab: ProfileOwner & { profile?: Partial<CrabProfile> }, patch: Partial<CrabProfile>): CrabProfile | null {
  const next = profileOf(crab);
  for (const slot of PROFILE_SLOTS) {
    const id = patch[slot];
    if (id === undefined) continue;
    if (!profileOptions(slot).some((o) => o.id === id) || !profileOwned(crab, id)) return null;
    next[slot] = id;
  }
  return next;
}
