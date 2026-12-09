import { defaultAppearance } from "./appearance";
import { describe, expect, it } from "vitest";
import { eventsData, itemsData, statBase, statValue } from "./data";
import { createSiteState, generateLayout, hitsToLayer } from "./digsite";
import { parseShape } from "./grid-pack";
import { isRevealed, LAYOUT_GEN, remainingCount } from "./digsite";
import { createNewSave, migrateSave, parseSave, serializeSave, SAVE_VERSION } from "./save";

describe("реальные данные", () => {
  it("все фигуры предметов корректны", () => {
    for (const it of itemsData.items) expect(() => parseShape(it.shape), it.id).not.toThrow();
  });

  it("фигура любого предмета влезает в самое маленькое поле раскопок 3x3", () => {
    for (const it of itemsData.items) {
      const cells = parseShape(it.shape);
      const w = Math.max(...cells.map((c) => c.x)) + 1;
      const h = Math.max(...cells.map((c) => c.y)) + 1;
      expect(Math.max(w, h), it.id).toBeLessThanOrEqual(3);
    }
  });

  it("любая находка содержит одну штуку, в том числе мелочь и ракушки", () => {
    for (const it of itemsData.items) expect(it.stack, it.id).toBe(1);
    for (const ev of eventsData.events) for (const loot of ev.loot) expect(loot.stack, `${ev.id}: ${loot.item}`).toBeUndefined();
  });
});

describe("статы с прокачкой", () => {
  it("per_level треков прибавляется к базе, но не выше max_level", () => {
    expect(statValue("dig_hints", {})).toBe(statBase<number>("dig_hints"));
    expect(statValue("dig_hints", { upgrades: { sharp_eyes: 3 } })).toBe(statBase<number>("dig_hints") + 3);
    expect(statValue("dig_hints", { upgrades: { sharp_eyes: 99 } })).toBe(statBase<number>("dig_hints") + 5);
    expect(statValue("travel_regen_minutes", { upgrades: { travel_regen: 2 } })).toBe(statBase<number>("travel_regen_minutes") - 4);
  });

  it("перки прибавляются к тому же стату, что и треки", () => {
    const base = statBase<number>("sortie_stamina");
    expect(statValue("sortie_stamina", { upgrades: { stamina: 2 }, perks: { ranks: { second_wind: 1 } } })).toBe(base + 2 * 2 + 10);
    expect(statValue("sell_price_pct", { perks: { ranks: { haggler: 3 } } })).toBe(0.15);
    expect(statValue("sell_price_pct", { perks: { ranks: { haggler: 9 } } })).toBe(0.15);
  });
});

describe("сохранение", () => {
  it("новое сохранение переживает сериализацию", () => {
    const save = createNewSave(123, "Europe/Moscow");
    expect(parseSave(serializeSave(save))).toEqual(save);
  });

  it("мигрирует сохранение v1 в текущую версию", () => {
    const { sites: _x, sortie: _s, lastSortie: _l, ...v1 } = { ...createNewSave(1, "UTC"), version: 1 };
    const migrated = migrateSave(v1);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated).not.toHaveProperty("settings");
    expect(migrated.sites).toEqual({});
  });

  it("v4 → v5 сбрасывает места раскопок со старыми слоями", () => {
    const v4 = { ...createNewSave(1, "UTC"), version: 4, sites: { dunes: { eventId: "gull_heist", dug: [1] } } };
    expect(migrateSave(v4).sites).toEqual({});
  });

  it("v2 → v3 сбрасывает старые места раскопок", () => {
    const v2 = { ...createNewSave(1, "UTC"), version: 2, sites: { dunes: { eventId: "gull_heist" } } };
    expect(migrateSave(v2).sites).toEqual({});
  });

  it("v6 → v7 убирает настройки устройства и добавляет пустую вылазку", () => {
    const { sortie: _s, lastSortie: _l, ...rest } = createNewSave(1, "UTC");
    const v6 = { ...rest, version: 6, settings: { controls: "joystick", language: "en" } };
    const migrated = migrateSave(v6);
    expect(migrated).not.toHaveProperty("settings");
    expect(migrated.sortie).toBeNull();
    expect(migrated.lastSortie).toBeNull();
  });

  it("v7 → v8: места получают clean, идущая вылазка закрывается, итоги переводятся в предметы", () => {
    const { journal, ...rest } = createNewSave(1, "UTC");
    const sortie = { id: "s1", zoneId: "surf_line", siteId: "x", stamina: 5, maxStamina: 10, hints: 0, found: [] };
    const v7 = {
      ...rest,
      version: 7,
      journal: { ground: journal.ground, npc: journal.npc, claimed: journal.claimed },
      sortie,
      lastSortie: { id: "old", summary: { carried: [{ itemId: "cork", count: 2 }], leftCount: 1 } },
    };
    const migrated = migrateSave(v7);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.sortie).toBeNull();
    expect(migrated.journal.cleared).toEqual({});
    expect(migrated.lastSortie).toEqual({ id: "old", summary: { items: [{ itemId: "cork", count: 2, fate: "carried" }] } });
  });

  it("v7 → v8: откопанные, но не унесённые предметы доставляет чайка, даже если склад полон", () => {
    const layout = generateLayout("storm", "gull-test");
    const { gen: _gen, ...site } = createSiteState("storm", "surf_line", "gull-test", 1_000_000);
    const hits = layout.cells.map((_, c) => hitsToLayer(layout, c, layout.layers));
    const dug = { ...site, hits };
    const { journal, ...rest } = createNewSave(1, "UTC");
    const v7 = {
      ...rest,
      version: 7,
      journal: { ground: journal.ground, npc: journal.npc, claimed: journal.claimed },
      sites: { surf_line: dug },
      sortie: null,
      lastSortie: null,
      storage: Array.from({ length: 30 }, (_, i) => ({ itemId: `filler_${i}`, count: 1 })),
    };
    const migrated = migrateSave(v7);
    const delivered = migrated.lastSortie!.summary.items;
    expect(delivered.length).toBe(new Set(layout.items.map((i) => i.itemId)).size);
    expect(delivered.every((i) => i.fate === "gull")).toBe(true);
    const total = (items: { count: number }[]) => items.reduce((n, i) => n + i.count, 0);
    expect(total(migrated.storage) - 30).toBe(total(layout.items));
    expect(migrated.sites[site.id]!.carried).toEqual(Object.fromEntries(layout.items.map((it, i) => [i, it.count])));
    expect(migrated.lastSortie!.id).toBe("gull-v8");
  });

  it("v8 → v9: расчистка в процентах, счётчик посещений, сетки в идущей вылазке", () => {
    const layout = generateLayout("storm", "v9-test");
    const { gen: _gen, ...site } = createSiteState("storm", "surf_line", "v9-test", 1_000_000);
    const needed = 2 + layout.items[0]!.cells.length;
    const dug = { ...site, hits: site.hits.map((_, i) => (i === 0 ? 1 : 0)), clean: { 0: needed - 1, 1: needed } } as unknown as Record<string, unknown>;
    const fresh = { ...site, id: "dunes:storm:1", zoneId: "dunes", clean: { 0: 1 } } as unknown as Record<string, unknown>;
    const sortie = { id: "s1", zoneId: "surf_line", siteId: "x", stamina: 5, maxStamina: 10, hints: 0, found: [0] };
    const v8 = { ...createNewSave(1, "UTC"), version: 8, sites: { surf_line: dug, dunes: fresh }, sortie };
    const migrated = migrateSave(v8);
    const m = migrated.sites[site.id]!;
    expect(m.clean[0]).toBe(Math.floor(((needed - 1) / needed) * 100));
    expect(m.clean[1]).toBeGreaterThanOrEqual(0);
    expect(Math.max(...Object.values(m.clean))).toBeLessThanOrEqual(100);
    expect(m.visits).toBe(1);
    expect(migrated.sortie).toMatchObject({ id: "s1", found: [0] });
  });

  it("v9 → v10: клешни стали слотами снаряжения, клешневые сетки убраны из идущей вылазки", () => {
    const sortie = {
      id: "s1", zoneId: "surf_line", siteId: "x", stamina: 5, maxStamina: 10, hints: 0, found: [0], uidSeq: 3,
      grids: [{ id: "claw_left", w: 2, h: 1, placements: [] }, { id: "claw_right", w: 2, h: 1, placements: [] }, { id: "backpack", w: 3, h: 3, placements: [] }],
    };
    const v9 = { ...createNewSave(1, "UTC"), version: 9, sortie } as unknown as Record<string, unknown>;
    delete v9.gear;
    const migrated = migrateSave(v9);
    expect(migrated.gear).toEqual({ slots: [] });
    expect(migrated.sortie!.gear).toEqual({ slots: [] });
    expect(migrated.sortie).toMatchObject({ id: "s1", found: [0] });
    expect(migrated.sortie).not.toHaveProperty("grids");
  });

  it("v10 → v11: спутники в массиве слотов, мешок из клешни получил номер слота", () => {
    const sortie = {
      id: "s1", zoneId: "surf_line", siteId: "x", stamina: 5, maxStamina: 10, hints: 0, found: [], uidSeq: 1,
      gear: { tool: "upg_spoon_shovel", gadget: "upg_net_bag" },
      grids: [{ id: "backpack", w: 3, h: 3, placements: [] }, { id: "pocket_gear", w: 2, h: 2, placements: [] }],
    };
    const v10 = { ...createNewSave(1, "UTC"), version: 10, gear: { tool: "upg_spoon_shovel", gadget: null }, sortie } as unknown as Record<string, unknown>;
    const migrated = migrateSave(v10);
    expect(migrated.gear).toEqual({ slots: ["upg_spoon_shovel"] });
    expect(migrated.sortie!.gear).toEqual({ slots: ["upg_spoon_shovel", "upg_net_bag"] });
  });

  it("v11 → v12: рюкзака и вызовов пеликана нет, оставленное расчищенное доставляет чайка, место идущей вылазки не трогает", () => {
    const layout = generateLayout("storm", "v12-test", LAYOUT_GEN);
    const clean = Object.fromEntries(layout.items.map((_, i) => [i, 100]));
    const open = (zone: string) => ({ ...createSiteState("storm", zone, "v12-test", 1_000_000), hits: layout.cells.map((_, c) => hitsToLayer(layout, c, layout.layers)), clean });
    const sortie = { id: "s1", zoneId: "dunes", siteId: open("dunes").id, stamina: 5, maxStamina: 10, hints: 0, found: [0], uidSeq: 4, grids: [{ id: "backpack", w: 3, h: 3, placements: [] }], gear: { tool: null, gadgets: [] } };
    const v11 = {
      ...createNewSave(1, "UTC"),
      version: 11,
      carry: { backpack: [3, 3], pockets: [] },
      currencies: { shells: 5, pearls: 2, pelicanCalls: 3 },
      sites: { surf_line: open("surf_line"), dunes: open("dunes") },
      sortie,
    } as unknown as Record<string, unknown>;
    const migrated = migrateSave(v11);
    expect(migrated).not.toHaveProperty("carry");
    expect(migrated.currencies).toEqual({ shells: 305, pearls: 2 });
    expect(migrated.sortie).toMatchObject({ id: "s1", found: [0] });
    expect(migrated.sortie).not.toHaveProperty("grids");
    expect(migrated.sortie).not.toHaveProperty("uidSeq");
    const idle = migrated.sites[open("surf_line").id]!;
    expect(layout.items.every((_, i) => remainingCount(idle, layout, i) === 0)).toBe(true);
    expect(layout.items.some((_, i) => isRevealed(layout, migrated.sites[open("dunes").id]!, i))).toBe(true);
    expect(migrated.lastSortie!.summary.items.every((i) => i.fate === "gull")).toBe(true);
    expect(migrated.storage.reduce((n, s) => n + s.count, 0)).toBe(layout.items.reduce((n, it) => n + it.count, 0));
  });

  it("v24 → v25: места по id, а не по зоне; идущая вылазка находит своё место", () => {
    const { gen: _g, difficulty: _d, ...a } = createSiteState("storm", "surf_line", "v25a", 1_000_000);
    const b = createSiteState("gull_heist", "dunes", "v25b", 1_000_000);
    const sortie = { id: "s1", zoneId: "dunes", siteId: b.id, stamina: 5, maxStamina: 10, hints: 0, found: [], gear: { tool: null, gadgets: [] } };
    const v24 = { ...createNewSave(1, "UTC"), version: 24, sites: { surf_line: a, dunes: b }, sortie };
    const migrated = migrateSave(v24);
    expect(Object.keys(migrated.sites).sort()).toEqual([a.id, b.id].sort());
    expect(migrated.sites[a.id]).toEqual(a);
    expect(migrated.sites[migrated.sortie!.siteId]).toEqual(b);
  });

  it("v12 → v13: появляется публичная личность игрока, пустая до выдачи сервером, остальное не трогается", () => {
    const { player: _p, ...rest } = createNewSave(1, "UTC");
    const v12 = { ...rest, version: 12, crab: { name: "Клешня", level: 4, xp: 10 }, storage: [{ itemId: "cork", count: 2 }] };
    const migrated = migrateSave(v12);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.player).toEqual({ uuid: "", friendCode: "", linked: { google: null }, homePrivacy: "friends" });
    expect(migrated.crab).toEqual({ ...v12.crab, appearance: defaultAppearance() });
    expect(migrated.storage).toEqual(v12.storage);
  });

  it("новое сохранение получает личность, переданную сервером, и не делит её объект с вызывающим", () => {
    const identity = { uuid: "0b6f6f0e-1c7a-4c1e-9a8e-2f1f1f1f1f1f", friendCode: "ABCDEFGH", linked: { google: null }, homePrivacy: "friends" as const };
    const save = createNewSave(1, "UTC", identity);
    expect(save.player).toEqual(identity);
    expect(save.player.linked).not.toBe(identity.linked);
  });

  it("v23 → v24: у личности появляется приватность дома, по умолчанию «друзья», остальное не трогается", () => {
    const base = createNewSave(1, "UTC");
    const { homePrivacy: _h, ...player } = base.player;
    const v23 = { ...base, version: 23, player: { ...player, uuid: "0b6f6f0e-1c7a-4c1e-9a8e-2f1f1f1f1f1f", friendCode: "ABCDEFGH" } };
    const migrated = migrateSave(v23);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.player.homePrivacy).toBe("friends");
    expect(migrated.player.uuid).toBe(v23.player.uuid);
    expect(migrated.player.friendCode).toBe("ABCDEFGH");
  });

  it("отказывается загружать сохранение из будущей версии", () => {
    expect(() => migrateSave({ version: SAVE_VERSION + 1 })).toThrow();
  });
});
