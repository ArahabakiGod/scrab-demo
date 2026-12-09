// Crab journal: which entries are open, section progress and completion rewards. An entry opens on first encounter. Pure logic: functions take a save and return a new one.

import { eventsData, hubData, itemsData, merchantsData, progressionData, type EventDef, type JournalSectionId, type RewardDef } from "./data";
import type { SaveData } from "./save";
import { addToStorage, rolledPieces, storageCount } from "./inventory";

export const JOURNAL_SECTIONS: JournalSectionId[] = ["items", "ground", "npc", "region"];

export type JournalReward = RewardDef & { at: number };

export function journalEntries(section: JournalSectionId): string[] {
  switch (section) {
    case "items":
      return itemsData.items.filter((it) => it.exclusive !== "journal" && !it.retired).map((it) => it.id);
    case "ground":
      return Object.entries(eventsData.ground).filter(([, g]) => !g.deck).map(([id]) => id);
    case "npc":
      return [...merchantsData.merchants.map((m) => m.id), ...progressionData.journal.npcs.map((n) => n.id)];
    case "region":
      return hubData.regions.map((r) => r.id);
  }
}


export function regionOfZone(zoneId: string): string | null {
  return hubData.nodes.find((n) => n.kind === "zone" && n.ref === zoneId)?.region ?? null;
}

export function regionEvents(regionId: string): EventDef[] {
  const zones = new Set(hubData.nodes.filter((n) => n.kind === "zone" && n.region === regionId).map((n) => n.ref));
  return eventsData.events.filter((e) => !e.dev && !e.scripted && [e.location, ...(e.alt_locations ?? [])].some((z) => zones.has(z)));
}

export function regionFinds(regionId: string): string[] {
  const ids = new Set(regionEvents(regionId).flatMap((e) => [...e.loot.map((l) => l.item), ...(e.guaranteed ?? [])]));
  return itemsData.items.filter((it) => ids.has(it.id) && it.exclusive !== "journal").map((it) => it.id);
}

export function regionGrounds(regionId: string): string[] {
  const ids = new Set(regionEvents(regionId).flatMap((e) => Object.keys(e.ground)));
  return Object.entries(eventsData.ground).filter(([id, g]) => ids.has(id) && !g.deck).map(([id]) => id);
}

export function regionFound(save: SaveData, regionId: string): { found: number; total: number } {
  const finds = regionFinds(regionId);
  return { found: finds.filter((id) => save.discovered.includes(id)).length, total: finds.length };
}

function openList(save: SaveData, section: JournalSectionId): string[] {
  return section === "items" ? save.discovered : save.journal[section];
}

export function isEntryOpen(save: SaveData, section: JournalSectionId, id: string): boolean {
  return openList(save, section).includes(id);
}

export function groundCleared(save: SaveData, ground: string): number {
  return save.journal.cleared?.[ground] ?? 0;
}

export function groundFill(save: SaveData, ground: string): number {
  return Math.min(1, groundCleared(save, ground) / eventsData.ground[ground]!.journal_goal);
}

export function countCleared(save: SaveData, ground: string): SaveData {
  return { ...save, journal: { ...save.journal, cleared: { ...save.journal.cleared, [ground]: groundCleared(save, ground) + 1 } } };
}

export function sectionProgress(save: SaveData, section: JournalSectionId): { open: number; total: number } {
  const entries = journalEntries(section);
  if (section === "ground") return { open: entries.reduce((n, id) => n + groundFill(save, id), 0), total: entries.length };
  const open = openList(save, section);
  return { open: entries.filter((id) => open.includes(id)).length, total: entries.length };
}

export function discover(save: SaveData, section: JournalSectionId, ids: readonly string[]): SaveData {
  const known = openList(save, section);
  const fresh = [...new Set(ids)].filter((id) => !known.includes(id));
  if (fresh.length === 0) return save;
  if (section === "items") return { ...save, discovered: [...save.discovered, ...fresh] };
  return { ...save, journal: { ...save.journal, [section]: [...known, ...fresh] } };
}

export function rewardId(section: JournalSectionId, at: number): string {
  return `${section}@${at}`;
}

export function sectionRewards(section: JournalSectionId): JournalReward[] {
  return progressionData.journal.sections.find((s) => s.id === section)?.rewards ?? [];
}

export function claimableRewards(save: SaveData, section: JournalSectionId): JournalReward[] {
  const { open, total } = sectionProgress(save, section);
  return sectionRewards(section).filter((r) => open >= r.at * total - 1e-9 && !save.journal.claimed.includes(rewardId(section, r.at)));
}

export function hasClaimable(save: SaveData): boolean {
  return JOURNAL_SECTIONS.some((s) => claimableRewards(save, s).length > 0);
}

export function applyReward(save: SaveData, r: RewardDef): SaveData {
  const items = (r.items ?? []).flatMap((itemId) => rolledPieces(itemId, 1, `reward|${save.player.uuid}|${itemId}|${storageCount(save.storage, itemId)}`));
  const withItems = discover({ ...save, storage: addToStorage(save.storage, items) }, "items", r.items ?? []);
  const unlocks = r.profile?.length ? [...new Set([...(save.crab.unlocks ?? []), ...r.profile])] : save.crab.unlocks;
  return {
    ...withItems,
    crab: unlocks ? { ...withItems.crab, unlocks } : withItems.crab,
    currencies: {
      shells: save.currencies.shells + (r.shells ?? 0),
      pearls: save.currencies.pearls + (r.pearls ?? 0),
    },
  };
}

export function claimReward(save: SaveData, section: JournalSectionId, at: number): SaveData | null {
  const reward = claimableRewards(save, section).find((r) => r.at === at);
  if (!reward) return null;
  const next = applyReward(save, reward);
  return { ...next, journal: { ...next.journal, claimed: [...next.journal.claimed, rewardId(section, at)] } };
}
