import { describe, expect, it } from "vitest";
import { eventsData, hubData } from "./data";
import { createSiteState, markCarried } from "./digsite";
import { currentHubNode, getHubNode, getHubRegion, homeRegion, hubNodes, hubNodeState, hubPaths, hubRegions, hubRegionState, isSiteEmpty, regionNodes, regionOpenSiteCount, regionZones, zoneArea, zoneSites, zoneSlots, zoneSpotPoints, zoneSpots } from "./hub";
import { createNewSave } from "./save";
import { siteLayout } from "./sortie";

const T0 = Date.UTC(2026, 6, 1, 12);
const fresh = () => createNewSave(T0, "UTC");

describe("карта-хаб: состав", () => {
  it("на карте есть каждая зона из events.json и хотя бы один дом", () => {
    for (const loc of eventsData.locations) expect(hubNodes().some((n) => n.kind === "zone" && n.ref === loc.id)).toBe(true);
    expect(hubNodes().some((n) => n.kind === "home")).toBe(true);
  });

  it("тропы без повторов и ведут к существующим точкам", () => {
    const paths = hubPaths();
    const keys = paths.map(([a, b]) => [a, b].sort().join("|"));
    expect(new Set(keys).size).toBe(keys.length);
    for (const [a, b] of paths) {
      expect(() => getHubNode(a)).not.toThrow();
      expect(() => getHubNode(b)).not.toThrow();
    }
    expect(paths.length).toBeGreaterThan(0);
    expect(() => getHubNode("nope")).toThrow();
  });
});

describe("карта-хаб: состояние точек", () => {
  const save = fresh();

  it("дом первого уровня доступен, краб стоит в нём", () => {
    const home = currentHubNode(save);
    expect(home.kind).toBe("home");
    expect(hubNodeState(save, home, T0)).toMatchObject({ kind: "home", locked: false });
  });

  it("регион: закрыт по уровню, открыт со списком живых мест по порядку точек маркеров", () => {
    const far = getHubNode("far_cape");
    expect(hubNodeState(save, far, T0)).toMatchObject({ kind: "zone", status: "locked", unlockLevel: 12 });

    const meadow = getHubNode("picnic_meadow");
    expect(hubNodeState({ ...save, sites: {} }, meadow, T0)).toMatchObject({ kind: "zone", status: "open", sites: [] });

    const ev = eventsData.events.find((e) => e.location === "picnic_meadow" && !e.dev)!;
    const a = createSiteState(ev.id, "picnic_meadow", "a", T0, { spot: 3 });
    const b = createSiteState(ev.id, "picnic_meadow", "b", T0, { spot: 1, lifetime: 0.5 });
    const elsewhere = createSiteState("high_tide", "surf_line", "c", T0, { spot: 0 });
    const sites = { [a.id]: a, [b.id]: b, [elsewhere.id]: elsewhere };
    expect(hubNodeState({ ...save, sites }, meadow, T0)).toMatchObject({ kind: "zone", status: "open", sites: [b, a] });
    expect(zoneSites({ ...save, sites }, "picnic_meadow", b.expiresAt + 1)).toEqual([a]);
  });

  it("мест в регионе больше с уровнем, точек маркеров хватает на все", () => {
    expect(zoneSlots(1)).toBe(2);
    expect(zoneSlots(10)).toBe(3);
    expect(zoneSlots(50)).toBe(4);
    for (const loc of eventsData.locations) expect(zoneSpots(loc.id).length).toBeGreaterThanOrEqual(zoneSlots(50));
  });

  it("ярмарка пока «скоро»", () => {
    const fair = hubData.nodes.find((n) => n.kind === "fair")!;
    expect(hubNodeState(save, fair, T0)).toEqual({ kind: "soon" });
  });
});

describe("остров: регионы (GDD 6.1.0)", () => {
  const save = fresh();

  it("каждая точка в регионе из списка, игра начинается в регионе дома", () => {
    const ids = new Set(hubRegions().map((r) => r.id));
    for (const n of hubNodes()) expect(ids.has(n.region)).toBe(true);
    expect(homeRegion(save).id).toBe("beach");
    expect(regionNodes("beach").some((n) => n.kind === "home")).toBe(true);
    expect(() => getHubRegion("nope")).toThrow();
  });

  it("регион открыт по уровню, закрыт до него, «скоро» без уровня", () => {
    expect(hubRegionState(save, getHubRegion("beach"))).toEqual({ status: "open" });
    expect(hubRegionState(save, getHubRegion("rocky_shore"))).toEqual({ status: "locked", unlockLevel: 3 });
    expect(hubRegionState({ ...save, crab: { ...save.crab, level: 3 } }, getHubRegion("rocky_shore"))).toEqual({ status: "open" });
    expect(hubRegionState(save, getHubRegion("town"))).toEqual({ status: "soon" });
  });
});

describe("карта региона: зоны на одной карте", () => {
  it("у каждой зоны есть территория, а точки маркеров лежат внутри её рамки", () => {
    for (const node of hubNodes().filter((n) => n.kind === "zone")) {
      const area = zoneArea(node.ref!);
      expect(area.length).toBeGreaterThanOrEqual(3);
      const xs = area.map((p) => p[0]), ys = area.map((p) => p[1]);
      const points = zoneSpotPoints(node.ref!);
      expect(points.length).toBe(zoneSpots(node.ref!).length);
      for (const [x, y] of points) {
        expect(x).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-9);
        expect(x).toBeLessThanOrEqual(Math.max(...xs) + 1e-9);
        expect(y).toBeGreaterThanOrEqual(Math.min(...ys) - 1e-9);
        expect(y).toBeLessThanOrEqual(Math.max(...ys) + 1e-9);
      }
    }
  });

  it("число доступных вылазок региона: только открытые по уровню зоны и места, которые ещё не выкопаны", () => {
    const save = fresh();
    const beach = regionZones("beach").map((n) => n.ref!);
    expect(beach.length).toBeGreaterThan(0);
    expect(regionOpenSiteCount(save, "beach", T0)).toBe(0);
    const zone = eventsData.locations.find((l) => beach.includes(l.id) && l.unlock_level <= 1)!;
    const site = createSiteState("high_tide", zone.id, "s1", T0, { spot: 0 });
    const withSite = { ...save, sites: { [site.id]: site } };
    expect(regionOpenSiteCount(withSite, "beach", T0)).toBe(1);
    expect(isSiteEmpty(site)).toBe(false);
    const layout = siteLayout(site);
    const emptied = markCarried(site, Object.fromEntries(layout.items.map((it, idx) => [idx, it.count])));
    expect(isSiteEmpty(emptied)).toBe(true);
    expect(regionOpenSiteCount({ ...save, sites: { [site.id]: emptied } }, "beach", T0)).toBe(0);
    const locked = eventsData.locations.find((l) => l.unlock_level > save.crab.level)!;
    const lockedSite = createSiteState("high_tide", locked.id, "s2", T0, { spot: 0 });
    const lockedRegion = hubNodes().find((n) => n.ref === locked.id)!.region;
    expect(regionOpenSiteCount({ ...save, sites: { [lockedSite.id]: lockedSite } }, lockedRegion, T0)).toBe(0);
  });
});
