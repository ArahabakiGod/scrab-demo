import { generateLayout, isFullyUncovered, markCarried, remainingCount, type SiteLayout, type SiteState } from "./digsite";
import { addToStorage } from "./inventory";
import { discover } from "./journal";
import type { SaveData } from "./save";
import { mergeSummaryItems, piecesOf, type SortieItem } from "./sortie";
import type { StoredItem } from "./save";

export interface GullDelivery {
  save: SaveData;
  items: SortieItem[];
}

export type GullFilter = (layout: SiteLayout, site: SiteState, itemIndex: number) => boolean;

export function deliverByGull(save: SaveData, filter: GullFilter = isFullyUncovered): GullDelivery {
  const items: SortieItem[] = [];
  let pieces: StoredItem[] = [];
  const sites = { ...save.sites };
  for (const [key, site] of Object.entries(save.sites)) {
    let layout;
    try {
      layout = generateLayout(site.eventId, site.seed, site.gen, site.difficulty, site.luck);
    } catch {
      continue;
    }
    const carried: Record<number, number> = {};
    layout.items.forEach((it, idx) => {
      if (!filter(layout, site, idx)) return;
      const count = remainingCount(site, layout, idx);
      carried[idx] = count;
      items.push({ itemId: it.itemId, count, fate: "gull" });
      pieces = addToStorage(pieces, piecesOf(layout, site, idx, count));
    });
    if (Object.keys(carried).length > 0) sites[key] = markCarried(site, carried);
  }
  if (items.length === 0) return { save, items };
  const merged = mergeSummaryItems(items);

  const storage = addToStorage(save.storage, pieces);
  return { save: discover({ ...save, sites, storage }, "items", merged.map((i) => i.itemId)), items: merged };
}
