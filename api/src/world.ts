// The world lives on while the player is away: before any request the server catches the save up to the current moment (dig sites, and later offline rewards). Daily merchants are computed from time, so only the trade book is reset on a day change.

import { isNight } from "@scrab/shared/clock";
import { eventsData, getEvent, statValue } from "@scrab/shared/data";
import { createSiteState, isSiteActive, isSiteDepleted, rollDifficulty, type SiteState } from "@scrab/shared/digsite";
import { reconcileHome } from "@scrab/shared/home";
import { zoneSlots, zoneSpots } from "@scrab/shared/hub";
import { rollTrade } from "@scrab/shared/merchants";
import { createRng } from "@scrab/shared/rng";
import type { SaveData } from "@scrab/shared/save";
import { siteLayout } from "@scrab/shared/sortie";
import { lessonOfStep, tutorialRestrictsMap, tutorialStep, type TutorialStep } from "@scrab/shared/tutorial";
import { pickEventForZone } from "./events";

function heldSite(save: SaveData): SaveData["sites"] {
  const held = save.sortie ? save.sites[save.sortie.siteId] : undefined;
  return held ? { [held.id]: held } : {};
}

function refreshTutorialSites(save: SaveData, now: number, step: TutorialStep): SaveData {
  const lesson = lessonOfStep(step);
  const sites = heldSite(save);
  if (lesson && !save.sortie) {
    const zone = getEvent(lesson.event).location;
    const existing = Object.values(save.sites).find((s) => s.zoneId === zone && s.eventId === lesson.event && isSiteActive(s, now));
    const site = existing ?? createSiteState(lesson.event, zone, `tutorial:${lesson.id}`, now);
    sites[site.id] = site;
  }
  return { ...save, sites };
}

export function isSiteEmptied(site: SiteState): boolean {
  return site.visits > 0 && isSiteDepleted(siteLayout(site), site);
}

function refreshSites(save: SaveData, now: number, gone: readonly SiteState[] = []): SaveData {
  const step = tutorialStep(save);
  if (tutorialRestrictsMap(step)) return refreshTutorialSites(save, now, step);
  const sites = heldSite(save);
  for (const site of Object.values(save.sites)) {
    if (isSiteActive(site, now) && !getEvent(site.eventId).scripted && !isSiteEmptied(site)) sites[site.id] = site;
  }
  const night = isNight(now, save.timezone.id);
  const owned = (itemId: string) => save.storage.some((x) => x.itemId === itemId);
  const slots = zoneSlots(save.crab.level);
  const stagger = eventsData.site_slots.lifetime_stagger;
  for (const loc of eventsData.locations) {
    if (save.crab.level < loc.unlock_level) continue;
    const here = Object.values(sites).filter((s) => s.zoneId === loc.id);
    const spots = Math.max(zoneSpots(loc.id).length, slots);
    const used = new Set(here.flatMap((s) => (s.spot === undefined ? [] : [s.spot])));
    const before = gone.filter((s) => s.zoneId === loc.id);
    const events = new Set(here.filter((s) => isSiteActive(s, now)).map((s) => s.eventId));
    const goneEvents = before.map((s) => s.eventId);
    const oldSpots = new Set(before.flatMap((s) => (s.spot === undefined ? [] : [s.spot])));
    let live = here.filter((s) => isSiteActive(s, now)).length;
    for (let made = 0; live < slots; made++) {
      const free = Array.from({ length: spots }, (_, i) => i).filter((i) => !used.has(i));
      if (free.length === 0) break;
      const seed = `${loc.id}:${save.createdAt}:${now}:${made}`;
      const rng = createRng(`${seed}|slot`);
      const ev = pickEventForZone(loc.id, night, owned, seed, new Set([...events, ...goneEvents]), save.crab.level);
      const pick = ev && events.has(ev.id) ? pickEventForZone(loc.id, night, owned, seed, events, save.crab.level) ?? ev : ev;
      if (!pick) break;
      const fresh = free.filter((i) => !oldSpots.has(i));
      const spot = rng.pick(fresh.length > 0 ? fresh : free);
      const site = createSiteState(pick.id, loc.id, seed, now, {
        difficulty: rollDifficulty(pick.id, save.crab.level, rng),
        spot,
        lifetime: stagger[Math.min(made, stagger.length - 1)] ?? 1,
        luck: statValue("rare_chance", save),
      });
      sites[site.id] = site;
      used.add(spot);
      events.add(pick.id);
      live++;
    }
  }
  return { ...save, sites };
}

export function catchUp(save: SaveData, now: number, gone: readonly SiteState[] = []): SaveData {
  const next = reconcileHome(rollTrade(refreshSites(save, now, gone), now));
  return { ...next, lastSeenAt: Math.max(save.lastSeenAt, now) };
}
