// Hub map: points on the map and their state for the player. Layout lives in data/hub.json; this is pure logic without Phaser or React.

import { eventsData, hubData, progressionData, type HubNodeDef, type HubRegionDef, type LocationDef, type HomeDef } from "./data";
import { workshopOpen, workshopUnlockLevel } from "./crafting";
import { friendshipLevel, friendshipOf } from "./merchants";
import { npcHomeOf, npcHomeOpen } from "./npcHomes";
import { isSiteActive, isSiteDepleted, type SiteState } from "./digsite";
import { siteLayout } from "./sortie";
import type { SaveData } from "./save";

export const hubNodes = (): HubNodeDef[] => hubData.nodes;

export function getHubNode(id: string): HubNodeDef {
  const n = hubData.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`Unknown hub node: ${id}`);
  return n;
}

export const hubRegions = (): HubRegionDef[] => hubData.regions;

export function getHubRegion(id: string): HubRegionDef {
  const r = hubData.regions.find((x) => x.id === id);
  if (!r) throw new Error(`Unknown hub region: ${id}`);
  return r;
}

export const regionNodes = (regionId: string): HubNodeDef[] => hubData.nodes.filter((n) => n.region === regionId);

export function homeRegion(save: SaveData): HubRegionDef {
  return getHubRegion(currentHubNode(save).region);
}

export type HubRegionState = { status: "open" } | { status: "locked"; unlockLevel: number } | { status: "soon" };

export function hubRegionState(save: SaveData, region: HubRegionDef): HubRegionState {
  if (region.status === "soon" || region.unlock_level === undefined) return { status: "soon" };
  return save.crab.level >= region.unlock_level ? { status: "open" } : { status: "locked", unlockLevel: region.unlock_level };
}

export type HubNodeState =
  | { kind: "home"; home: HomeDef; locked: false }
  | { kind: "home"; home: HomeDef; locked: true; unlockLevel: number }
  | { kind: "zone"; location: LocationDef; status: "locked"; unlockLevel: number }
  | { kind: "zone"; location: LocationDef; status: "open"; sites: SiteState[] }
  | { kind: "workshop"; locked: false }
  | { kind: "workshop"; locked: true; unlockLevel: number }
  /** Дом знакомого (npc_homes.json): открыт с уровня дружбы с хозяином; friendship — нужный уровень, level — текущий */
  | { kind: "friend_home"; merchant: string; homeId: string; open: boolean; friendship: number; level: number }
  | { kind: "soon" };

export function hubNodeState(save: SaveData, node: HubNodeDef, now: number): HubNodeState {
  if (node.status === "soon") return { kind: "soon" };
  if (node.kind === "home") {
    const home = progressionData.homes.find((h) => h.id === node.ref);
    if (!home) throw new Error(`Hub node ${node.id}: unknown home ${node.ref}`);
    return save.crab.level >= home.unlock_level ? { kind: "home", home, locked: false } : { kind: "home", home, locked: true, unlockLevel: home.unlock_level };
  }
  if (node.kind === "zone") {
    const location = eventsData.locations.find((l) => l.id === node.ref);
    if (!location) throw new Error(`Hub node ${node.id}: unknown zone ${node.ref}`);
    if (save.crab.level < location.unlock_level) return { kind: "zone", location, status: "locked", unlockLevel: location.unlock_level };
    return { kind: "zone", location, status: "open", sites: zoneSites(save, location.id, now) };
  }
  if (node.kind === "workshop") {
    return workshopOpen(save) ? { kind: "workshop", locked: false } : { kind: "workshop", locked: true, unlockLevel: workshopUnlockLevel() };
  }
  if (node.kind === "friend_home" && node.ref) {
    const home = npcHomeOf(node.ref);
    if (!home) return { kind: "soon" };
    const level = friendshipLevel(friendshipOf(save, node.ref));
    return { kind: "friend_home", merchant: node.ref, homeId: home.id, open: npcHomeOpen(save, home), friendship: home.friendship, level };
  }
  return { kind: "soon" };
}

export function zoneSites(save: SaveData, zoneId: string, now: number): SiteState[] {
  return Object.values(save.sites)
    .filter((s) => s.zoneId === zoneId && isSiteActive(s, now))
    .sort((a, b) => (a.spot ?? 99) - (b.spot ?? 99) || a.createdAt - b.createdAt);
}

export function zoneSlots(level: number): number {
  const rows = eventsData.site_slots.by_level.filter((r) => r.from_level <= level);
  return (rows[rows.length - 1] ?? eventsData.site_slots.by_level[0]!).count;
}

export function zoneSpots(zoneId: string): [number, number][] {
  return hubData.nodes.find((n) => n.kind === "zone" && n.ref === zoneId)?.spots ?? [];
}

export const regionZones = (regionId: string): HubNodeDef[] => hubData.nodes.filter((n) => n.region === regionId && n.kind === "zone");

export function zoneArea(zoneId: string): [number, number][] {
  return hubData.nodes.find((n) => n.kind === "zone" && n.ref === zoneId)?.area ?? [];
}

export function zoneSpotPoints(zoneId: string): [number, number][] {
  const area = zoneArea(zoneId);
  if (area.length === 0) return [];
  const xs = area.map((p) => p[0]), ys = area.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  return zoneSpots(zoneId).map(([x, y]) => [x0 + x * w, y0 + y * h] as [number, number]);
}

export function isSiteEmpty(site: SiteState): boolean {
  return !!site.seed && isSiteDepleted(siteLayout(site), site);
}

export function regionOpenSiteCount(save: SaveData, regionId: string, now: number): number {
  let count = 0;
  for (const node of regionZones(regionId)) {
    const state = hubNodeState(save, node, now);
    if (state.kind !== "zone" || state.status !== "open") continue;
    count += state.sites.filter((site) => !isSiteEmpty(site)).length;
  }
  return count;
}

export function currentHubNode(save: SaveData): HubNodeDef {
  const homes = hubData.nodes.filter((n) => n.kind === "home");
  return homes.find((n) => save.crab.level >= (progressionData.homes.find((h) => h.id === n.ref)?.unlock_level ?? Infinity)) ?? homes[0]!;
}

export function hubPaths(): [string, string][] {
  const seen = new Set<string>();
  const out: [string, string][] = [];
  for (const n of hubData.nodes) {
    for (const to of n.links) {
      const key = [n.id, to].sort().join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([n.id, to]);
    }
  }
  return out;
}
