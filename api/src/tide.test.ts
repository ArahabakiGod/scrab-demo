import { hitsToLayer } from "@scrab/shared/digsite";
import { zoneSites, zoneSlots } from "@scrab/shared/hub";
import { storageCount } from "@scrab/shared/inventory";
import { regionOfZone } from "@scrab/shared/journal";
import type { SaveData } from "@scrab/shared/save";
import { siteLayout } from "@scrab/shared/sortie";
import { describe, expect, it } from "vitest";
import { newPlayer, startSortie, useTideChart } from "./commands";
import { graduate, T0 } from "./testing";
import { catchUp } from "./world";

const CHART = "con_tide_chart";
const NOW = T0 + 1000;

function player(charts = 2): SaveData {
  const save = graduate(newPlayer(T0, "UTC"), T0);
  return catchUp({ ...save, crab: { ...save.crab, name: "Краб", level: 5 }, sites: {}, storage: [...save.storage, { itemId: CHART, count: charts }] }, T0);
}
const region = regionOfZone("surf_line")!;
const regionSites = (save: SaveData) => Object.values(save.sites).filter((s) => regionOfZone(s.zoneId) === region);

describe("Таблица приливов", () => {
  it("меняет все места региона на новые и тратит одну таблицу", () => {
    const save = player();
    const before = regionSites(save).map((s) => s.id);
    const r = useTideChart(save, CHART, region, "11111111-1111-4111-8111-111111111111", NOW);
    if (!r.ok) throw new Error(r.error);
    const after = regionSites(r.save);
    expect(after.length).toBe(before.length);
    expect(after.some((s) => before.includes(s.id))).toBe(false);
    expect(zoneSites(r.save, "surf_line", NOW).length).toBe(zoneSlots(5));
    expect(storageCount(r.save.storage, CHART)).toBe(1);
    for (const zone of new Set(regionSites(save).map((s) => s.zoneId))) {
      const was = regionSites(save).filter((s) => s.zoneId === zone).map((s) => `${s.eventId}#${s.spot}`).sort();
      const now = regionSites(r.save).filter((s) => s.zoneId === zone).map((s) => `${s.eventId}#${s.spot}`).sort();
      expect(now, zone).not.toEqual(was);
      const events = regionSites(r.save).filter((s) => s.zoneId === zone).map((s) => s.eventId);
      expect(new Set(events).size, zone).toBe(events.length);
    }
  });

  it("место с откопанной, но не унесённой находкой остаётся", () => {
    const save = player();
    const site = zoneSites(save, "surf_line", T0)[0]!;
    const layout = siteLayout(site);
    const item = layout.items[0]!;
    const hits = [...site.hits];
    for (const c of item.cells) hits[c] = hitsToLayer(layout, c, item.layer);
    const waiting = { ...save, sites: { ...save.sites, [site.id]: { ...site, hits, visits: 1 } } };
    const r = useTideChart(waiting, CHART, region, "22222222-2222-4222-8222-222222222222", NOW);
    if (!r.ok) throw new Error(r.error);
    expect(r.save.sites[site.id]).toEqual(waiting.sites[site.id]);
  });

  it("повтор того же запроса не тратит вторую таблицу", () => {
    const id = "33333333-3333-4333-8333-333333333333";
    const first = useTideChart(player(), CHART, region, id, NOW);
    if (!first.ok) throw new Error(first.error);
    const again = useTideChart(first.save, CHART, region, id, NOW + 1000);
    expect(again).toEqual({ ok: true, save: first.save });
  });

  it("без таблицы, во время вылазки и с чужим предметом отказ", () => {
    expect(useTideChart(player(0), CHART, region, "44444444-4444-4444-8444-444444444444", NOW)).toEqual({ ok: false, error: "not_enough" });
    expect(useTideChart(player(), "con_soda", region, "55555555-5555-4555-8555-555555555555", NOW)).toEqual({ ok: false, error: "bad_request" });
    const save = player();
    const started = startSortie(save, regionSites(save)[0]!.id, NOW, "s1");
    if (!started.ok) throw new Error(started.error);
    expect(useTideChart(started.save, CHART, region, "66666666-6666-4666-8666-666666666666", NOW)).toEqual({ ok: false, error: "sortie_active" });
  });
});
