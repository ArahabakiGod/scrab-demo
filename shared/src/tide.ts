import { getEvent, itemsData, type ItemDef } from "./data";
import { isFullyUncovered, type SiteState } from "./digsite";
import { regionOfZone } from "./journal";
import { removeFromStorage, storageCount } from "./inventory";
import type { SaveData } from "./save";
import { siteLayout } from "./sortie";
import { tutorialRestrictsMap, tutorialStep } from "./tutorial";

export const TIDE_STAT = "reroll_region_sites";

export const MAP_USES_KEPT = 20;

export const tideItems = (): ItemDef[] => itemsData.items.filter((i) => i.category === "consumable" && i.effect?.stat === TIDE_STAT);

export function siteHasWaitingFinds(site: SiteState): boolean {
  if (!site.seed || (site.visits ?? 0) === 0) return false;
  const layout = siteLayout(site);
  return layout.items.some((_, idx) => isFullyUncovered(layout, site, idx));
}

export function tideSites(save: SaveData, regionId: string): SiteState[] {
  return Object.values(save.sites).filter((site) =>
    regionOfZone(site.zoneId) === regionId
    && site.id !== save.sortie?.siteId
    && !getEvent(site.eventId).scripted
    && !siteHasWaitingFinds(site));
}

export type TideResult = { ok: true; save: SaveData; repeat?: true; gone?: SiteState[] } | { ok: false; error: "bad_request" | "sortie_active" | "not_enough" | "tide_nothing" };

export function applyTideChart(save: SaveData, itemId: string, regionId: string, useId: string): TideResult {
  const uses = save.mapUses ?? [];
  if (useId && uses.includes(useId)) return { ok: true, save, repeat: true };
  if (!useId || !tideItems().some((i) => i.id === itemId)) return { ok: false, error: "bad_request" };
  if (save.sortie) return { ok: false, error: "sortie_active" };
  if (tutorialRestrictsMap(tutorialStep(save))) return { ok: false, error: "bad_request" };
  const gone = tideSites(save, regionId);
  if (gone.length === 0) return { ok: false, error: "tide_nothing" };
  if (storageCount(save.storage, itemId) < 1) return { ok: false, error: "not_enough" };
  const storage = removeFromStorage(save.storage, itemId, 1);
  if (!storage) return { ok: false, error: "not_enough" };
  const drop = new Set(gone.map((s) => s.id));
  const sites = Object.fromEntries(Object.entries(save.sites).filter(([id]) => !drop.has(id)));
  return { ok: true, save: { ...save, storage, sites, mapUses: [...uses, useId].slice(-MAP_USES_KEPT) }, gone };
}
