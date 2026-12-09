import { DAY, HOUR } from "@scrab/shared/clock";
import { eventsData, getEvent, itemsData } from "@scrab/shared/data";
import { currentEnergy, travelEnergyParams } from "@scrab/shared/energy";
import { zoneSites, zoneSlots, zoneSpots } from "@scrab/shared/hub";
import type { SaveData } from "@scrab/shared/save";
import { siteLayout } from "@scrab/shared/sortie";
import { describe, expect, it } from "vitest";
import { newPlayer, startSortie } from "./commands";
import { graduate, T0 } from "./testing";
import { catchUp } from "./world";

function player(level: number, now = T0): SaveData {
  const save = graduate(newPlayer(now, "UTC"), now);
  return catchUp({ ...save, crab: { ...save.crab, name: "Краб", level }, sites: {} }, now);
}

describe("мир догоняет время: места раскопок в регионах (GDD 6.1)", () => {
  it("в каждом открытом регионе столько мест, сколько положено по уровню, у каждого своя точка и своё событие", () => {
    for (const level of [1, 10, 25]) {
      const save = player(level);
      for (const loc of eventsData.locations) {
        const sites = zoneSites(save, loc.id, T0);
        if (level < loc.unlock_level) {
          expect(sites).toEqual([]);
          continue;
        }
        expect(sites.length, `${loc.id} на ${level}-м`).toBe(zoneSlots(level));
        const spots = sites.map((x) => x.spot!);
        expect(new Set(spots).size).toBe(spots.length);
        expect(spots.every((p) => p >= 0 && p < zoneSpots(loc.id).length)).toBe(true);
        const kinds = eventsData.events.filter((e) => !e.dev && !e.scripted && (e.location === loc.id || e.alt_locations?.includes(loc.id))).length;
        if (kinds >= sites.length) expect(new Set(sites.map((x) => x.eventId)).size).toBe(sites.length);
      }
    }
  });

  it("места, появившиеся разом, живут разное время, ушедшее сменяется новым на свободной точке", () => {
    const save = player(10);
    const sites = zoneSites(save, "surf_line", T0);
    const life = sites.map((x) => (x.expiresAt - x.createdAt) / (getEvent(x.eventId).duration_hours * HOUR));
    expect(life.slice().sort((a, b) => b - a)).toEqual([...eventsData.site_slots.lifetime_stagger.slice(0, sites.length)].sort((a, b) => b - a).map((v) => expect.closeTo(v, 5)));
    const first = sites.reduce((a, b) => (a.expiresAt < b.expiresAt ? a : b));
    const later = catchUp(save, first.expiresAt + 1);
    const now = zoneSites(later, "surf_line", first.expiresAt + 1);
    expect(now.length).toBe(zoneSlots(10));
    expect(now.some((x) => x.id === first.id)).toBe(false);
    expect(new Set(now.map((x) => x.spot)).size).toBe(now.length);
  });

  it("сложность мест растёт с уровнем: на 1-м только простые, на 40-м бывают трудные", () => {
    const easy = Object.values(player(1).sites);
    expect(easy.every((x) => x.difficulty === "easy")).toBe(true);
    const late = Array.from({ length: 6 }, (_, i) => Object.values(player(40, T0 + i * DAY).sites)).flat();
    expect(late.some((x) => x.difficulty === "hard")).toBe(true);
    expect(late.some((x) => x.difficulty === "easy")).toBe(true);
  });

  it("любое место стоит одну энергию путешествий, вылазка идёт по id места", () => {
    const save = player(15);
    const params = travelEnergyParams({});
    for (const site of Object.values(save.sites)) {
      const r = startSortie(save, site.id, T0, "s1");
      if (!r.ok) throw new Error(r.error);
      expect(currentEnergy(save.travelEnergy, params, T0) - currentEnergy(r.save.travelEnergy, params, T0)).toBe(1);
      expect(r.sortie.siteId).toBe(site.id);
      expect(r.sortie.zoneId).toBe(site.zoneId);
    }
  });

  it("выкопанное место (все находки унесены) сразу сменяется новым, нетронутое остаётся", () => {
    const save = player(5);
    const [done, kept] = zoneSites(save, "surf_line", T0);
    const layout = siteLayout(done!);
    const carried = Object.fromEntries(layout.items.map((it, i) => [i, it.count]));
    const dug = { ...save, sites: { ...save.sites, [done!.id]: { ...done!, visits: 1, carried } } };
    const later = catchUp(dug, T0 + 1000);
    const now = zoneSites(later, "surf_line", T0 + 1000);
    expect(now.some((x) => x.id === done!.id)).toBe(false);
    expect(now.some((x) => x.id === kept!.id)).toBe(true);
    expect(now.length).toBe(zoneSlots(5));
  });

  it("в первые дни больших мест нет: размер large с site_sizes.large.unlock_level", () => {
    const from = eventsData.site_sizes.large.unlock_level ?? 1;
    expect(from).toBeGreaterThan(1);
    const early = Array.from({ length: 30 }, (_, i) => Object.values(player(from - 1, T0 + i * 7 * HOUR).sites)).flat();
    expect(early.every((x) => getEvent(x.eventId).size !== "large")).toBe(true);
    const later = Array.from({ length: 60 }, (_, i) => Object.values(player(from, T0 + i * 7 * HOUR).sites)).flat();
    expect(later.some((x) => getEvent(x.eventId).size === "large")).toBe(true);
  });

  it("место идущей вылазки не трогается, даже истёкшее", () => {
    const save = player(5);
    const site = Object.values(save.sites)[0]!;
    const r = startSortie(save, site.id, T0, "s1");
    if (!r.ok) throw new Error(r.error);
    const later = catchUp(r.save, site.expiresAt + HOUR);
    expect(later.sites[site.id]).toEqual(r.save.sites[site.id]);
    expect(zoneSites(later, site.zoneId, site.expiresAt + HOUR).length).toBe(zoneSlots(5));
  });
});

describe("мир догоняет время: торговцы", () => {
  it("новый игрок сразу получает книгу сделок на сегодняшний игровой день", () => {
    const save = newPlayer(T0, "UTC");
    expect(save.merchants.trade).toEqual({ day: "2026-07-01", byMerchant: {} });
  });

  it("на смене игрового дня книга обнуляется, дружба остаётся; в тот же день сохранение не меняется", () => {
    const save = newPlayer(T0, "UTC");
    const busy = {
      ...save,
      merchants: { friendship: { turtle: 120 }, trade: { day: save.merchants.trade.day, byMerchant: { turtle: { sold: { cork: 1 }, bought: {}, done: [] } } } },
    };
    expect(catchUp(busy, T0 + 1000).merchants).toBe(busy.merchants);
    const next = catchUp(busy, T0 + DAY);
    expect(next.merchants.trade).toEqual({ day: "2026-07-02", byMerchant: {} });
    expect(next.merchants.friendship).toEqual({ turtle: 120 });
  });
});

describe("удача в новых местах (rare_chance)", () => {
  it("без удачи у мест нет поля luck, с собранной коллекцией «Сокровища моря» новые места её помнят", () => {
    const plain = player(5);
    expect(Object.values(plain.sites).every((s) => s.luck === undefined)).toBe(true);
    const set = { sea_treasures: itemsData.sets.find((x) => x.id === "sea_treasures")!.items };
    const lucky = catchUp({ ...plain, collections: set, sites: {} }, T0);
    const sites = Object.values(lucky.sites);
    expect(sites.length).toBeGreaterThan(0);
    for (const s of sites) expect(s.luck).toBeCloseTo(0.05);
  });
});
