// All-time counters of player activity (save.stats): sorties, finds, revenue, workshop orders, gifts. Achievements are computed from them.

import type { SaveData } from "./save";

export const statOf = (save: Pick<SaveData, "stats">, key: string): number => save.stats?.[key] ?? 0;

export function bumpStat<S extends Pick<SaveData, "stats">>(save: S, key: string, n = 1): S {
  if (!(n > 0)) return save;
  return { ...save, stats: { ...save.stats, [key]: statOf(save, key) + n } };
}
