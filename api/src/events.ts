// Temporary stand-in for a real event scheduler (cooldowns, weather, seasons): every open region always has as many dig sites as the player level allows, with the event picked at random by rarity.

import { eventsData, type EventDef } from "@scrab/shared/data";
import { siteSizeWeight } from "@scrab/shared/digsite";
import { createRng } from "@scrab/shared/rng";

const RARITY_WEIGHT = { common: 10, uncommon: 5, rare: 2, epic: 1, legendary: 0.3 } as const;

export function pickEventForZone(
  zoneId: string, isNightNow: boolean, owned: (itemId: string) => boolean, seed: string, avoid: ReadonlySet<string> = new Set(),
  level = Number.POSITIVE_INFINITY,
): EventDef | null {
  const fitting = eventsData.events.filter((e) => {
    if (e.dev || e.scripted) return false;
    if ((eventsData.site_sizes[e.size].unlock_level ?? 1) > level) return false;
    if (e.location !== zoneId && !(e.alt_locations ?? []).includes(zoneId)) return false;
    if (e.time_of_day === "night" && !isNightNow) return false;
    if (e.time_of_day === "day" && isNightNow) return false;
    if (e.requires && !owned(e.requires)) return false;
    return true;
  });
  if (fitting.length === 0) return null;
  const fresh = fitting.filter((e) => !avoid.has(e.id));
  return createRng(seed).weighted(fresh.length > 0 ? fresh : fitting, (e) => RARITY_WEIGHT[e.rarity] * siteSizeWeight(e.size, level));
}
