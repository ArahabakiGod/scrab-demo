import { describe, expect, it } from "vitest";
import { eventsData, itemsData } from "./data";
import { createSiteState, generateLayout, LAYOUT_GEN, type SiteLayout } from "./digsite";
import { deliverByGull } from "./gull";
import { layoutOf, placeDecor, removeDecor, START_HOME_ID } from "./home";
import { addToStorage, removeFromStorage, rolledPieces, storageCount, storageCountOf } from "./inventory";
import { createNewSave, migrateSave, SAVE_VERSION, type SaveData, type StoredItem } from "./save";
import { foundPieces, piecesOf, returnHome } from "./sortie";
import { cleanTraits, pieceTraits, rollTraits, TONES, traitScale, traitsKey } from "./traits";

const HOME = START_HOME_ID;
const ground = (x: number, y: number) => ({ mode: "lay" as const, on: { kind: "floor" as const }, x, y, angle: 0, flip: false });
const must = (r: ReturnType<typeof placeDecor>): SaveData => {
  if (!r.ok) throw new Error(`отказ: ${r.error}`);
  return r.save;
};

function siteWithTraits(gen = LAYOUT_GEN): { layout: SiteLayout; seed: string; eventId: string; idx: number; gen: number } {
  for (const ev of eventsData.events) {
    for (let n = 0; n < 40; n++) {
      const seed = `traits-${n}`;
      let layout: SiteLayout;
      try {
        layout = generateLayout(ev.id, seed, gen);
      } catch {
        continue;
      }
      const idx = layout.items.findIndex((it) => !!itemsData.items.find((d) => d.id === it.itemId)?.traits && (gen >= 9 || it.count > 1));
      if (idx >= 0) return { layout, seed, eventId: ev.id, idx, gen };
    }
  }
  throw new Error("нет места с предметами с приметами");
}

describe("приметы: бросок", () => {
  it("детерминирован: тот же seed — те же приметы, разные штуки — разные броски", () => {
    expect(rollTraits("sea_glass", "a")).toEqual(rollTraits("sea_glass", "a"));
    const seen = new Set(Array.from({ length: 40 }, (_, k) => traitsKey(pieceTraits("sea_glass", "site", 3, k))));
    expect(seen.size).toBeGreaterThan(3);
  });

  it("выпадает только то, что бывает у предмета; у предмета без примет — ничего", () => {
    for (let k = 0; k < 50; k++) {
      const t = rollTraits("scallop_shell", `s${k}`)!;
      const def = itemsData.items.find((i) => i.id === "scallop_shell")!.traits!;
      expect(def.palette).toBeTruthy();
      expect(Number.isInteger(t.tone) && t.tone! >= 0 && t.tone! < TONES).toBe(true);
      expect(def.patterns).toContain(t.pattern);
      expect(t.size && t.size in itemsData.trait_sizes).toBe(true);
      expect(traitScale(t)).toBeGreaterThan(0.5);
    }
    expect(rollTraits("cork", "x")).toBeUndefined();
    expect(rollTraits("lost_coins", "x")).toEqual({ pattern: expect.stringMatching(/^(heads|tails)$/) });
  });

  it("присланные клиентом приметы чистятся: чужие значения и поля отбрасываются", () => {
    expect(cleanTraits("sea_glass", { tone: 517, size: "large", pattern: "heads", junk: 1 })).toEqual({ tone: 517, size: "large" });
    expect(cleanTraits("sea_glass", { tone: 1000 })).toBeUndefined();
    expect(cleanTraits("sea_glass", { tone: 2.5 })).toBeUndefined();
    expect(cleanTraits("cork", { tone: 3 })).toBeUndefined();
  });
});

describe("приметы: склад", () => {
  it("строки складываются только при одинаковых приметах", () => {
    const blue = { tone: 120, size: "small" };
    let s: StoredItem[] = addToStorage([], [{ itemId: "sea_glass", count: 1, traits: blue }]);
    s = addToStorage(s, [{ itemId: "sea_glass", count: 2, traits: { size: "small", tone: 120 } }, { itemId: "sea_glass", count: 1, traits: { tone: 640, size: "small" } }]);
    expect(s).toHaveLength(2);
    expect(storageCount(s, "sea_glass")).toBe(4);
    expect(storageCountOf(s, "sea_glass", blue)).toBe(3);
  });

  it("убрать можно с нужными приметами или любые", () => {
    const s: StoredItem[] = [
      { itemId: "sea_glass", count: 1, traits: { tone: 640 } },
      { itemId: "sea_glass", count: 2, traits: { tone: 120 } },
    ];
    expect(removeFromStorage(s, "sea_glass", 1, { tone: 120 })).toEqual([
      { itemId: "sea_glass", count: 1, traits: { tone: 640 } },
      { itemId: "sea_glass", count: 1, traits: { tone: 120 } },
    ]);
    expect(removeFromStorage(s, "sea_glass", 2, { tone: 640 })).toBeNull();
    expect(removeFromStorage(s, "sea_glass", 2)).toEqual([{ itemId: "sea_glass", count: 1, traits: { tone: 120 } }]);
  });

  it("покупки и награды тоже со своими приметами", () => {
    const rows = rolledPieces("bottle_cap", 6, "buy|x");
    expect(rows.reduce((n, r) => n + r.count, 0)).toBe(6);
    expect(rows.every((r) => r.traits?.tone !== undefined)).toBe(true);
    expect(rolledPieces("cork", 3, "buy|x")).toEqual([{ itemId: "cork", count: 3 }]);
  });
});

describe("приметы: раскопки → склад → дом → склад", () => {
  it.each([8, LAYOUT_GEN])("раскладка %i: склад получает те же приметы, что видны на раскопках", (gen) => {
    const { layout, seed, eventId, idx } = siteWithTraits(gen);
    const site = { ...createSiteState(eventId, "surf_line", seed, 0), gen };
    const it = layout.items[idx]!;
    const r = returnHome(layout, site, [idx], []);
    expect(storageCount(r.storage, it.itemId)).toBe(it.count);
    expect(r.storage.every((s) => s.traits)).toBe(true);
    const expected = addToStorage([], Array.from({ length: it.count }, (_, k) => ({ itemId: it.itemId, count: 1, traits: pieceTraits(it.itemId, seed, idx, k) })));
    expect(r.storage).toEqual(expected);
    expect(piecesOf(layout, site, idx, it.count)).toEqual(expected);
    expect(foundPieces(layout, site, [idx])).toEqual(expected);
  });

  it("Найденное сохраняет разные экземпляры и в точности совпадает с доставкой на склад", () => {
    const site = createSiteState("cleanup_day", "picnic_meadow", "found-pieces", 0);
    const layout = generateLayout(site.eventId, site.seed, LAYOUT_GEN, site.difficulty);
    const found = layout.items.map((_, idx) => idx);
    expect(foundPieces(layout, site, found)).toEqual(returnHome(layout, site, found, []).storage);
    expect(foundPieces(layout, site, found).filter((p) => p.itemId === "bottle_cap").every((p) => p.count === 1 && p.traits?.tone !== undefined)).toBe(true);
  });

  it("чайка приносит штуки с теми же приметами, что унёс бы краб", () => {
    const { layout, seed, eventId, idx } = siteWithTraits();
    const site = createSiteState(eventId, "surf_line", seed, 0);
    const save: SaveData = { ...createNewSave(0, "UTC"), sites: { surf_line: site } };
    const g = deliverByGull(save, (_l, _s, i) => i === idx);
    expect(g.save.storage).toEqual(piecesOf(layout, site, idx, layout.items[idx]!.count));
  });

  it("в доме вещь хранит приметы и возвращается на склад с ними же", () => {
    const blue = { tone: 120, size: "large" };
    const green = { tone: 640, size: "small" };
    const SHELL = "scallop_shell";
    let save: SaveData = { ...createNewSave(1, "UTC"), storage: [{ itemId: SHELL, count: 1, traits: green }, { itemId: SHELL, count: 2, traits: blue }] };
    save = must(placeDecor(save, HOME, SHELL, ground(20, 20), blue));
    const placed = layoutOf(save, HOME).items[0]!;
    expect(placed.traits).toEqual(blue);
    expect(storageCountOf(save.storage, SHELL, blue)).toBe(1);
    expect(storageCountOf(save.storage, SHELL, green)).toBe(1);
    save = must(placeDecor(save, HOME, SHELL, ground(30, 30), green));
    expect(layoutOf(save, HOME).items.map((p) => p.traits)).toEqual([blue, green]);
    save = must(removeDecor(save, HOME, placed.uid));
    expect(storageCountOf(save.storage, SHELL, blue)).toBe(2);
    expect(layoutOf(save, HOME).items.map((p) => p.traits)).toEqual([green]);
    expect(placeDecor(save, HOME, SHELL, ground(10, 10), { tone: 9 })).toMatchObject({ ok: false, error: "not_enough" });
  });

  it("без указания примет берётся первая строка, и в доме у вещи её приметы", () => {
    const t = { tone: 999 };
    const save = must(placeDecor({ ...createNewSave(1, "UTC"), storage: [{ itemId: "scallop_shell", count: 1, traits: t }] }, HOME, "scallop_shell", ground(5, 5)));
    expect(layoutOf(save, HOME).items[0]!.traits).toEqual(t);
    expect(save.storage).toEqual([]);
  });
});

describe("приметы: миграции v17 → v18 → v19", () => {
  it("v18 → v19: цвет из списка становится номером тона у каждой штуки, размер и узор остаются", () => {
    const old = {
      ...createNewSave(5, "UTC"),
      version: 18,
      storage: [{ itemId: "sea_glass", count: 2, traits: { color: "blue", size: "large" } }, { itemId: "lost_coins", count: 1, traits: { pattern: "tails" } }],
      home: { layouts: { [HOME]: { ground: [{ uid: "d1", itemId: "toy_brick", x: 1, y: 1, angle: 0, flip: false, z: 1, traits: { color: "red" } }], hanging: [] } }, seq: 1 },
    };
    const save = migrateSave(old);
    expect(storageCount(save.storage, "sea_glass")).toBe(2);
    for (const r of save.storage.filter((s) => s.itemId === "sea_glass")) {
      expect(r.traits).toEqual({ size: "large", tone: expect.any(Number) });
    }
    expect(save.storage.find((s) => s.itemId === "lost_coins")!.traits).toEqual({ pattern: "tails" });
    expect(layoutOf(save, HOME).items[0]!.traits).toEqual({ tone: expect.any(Number) });
    expect(migrateSave(old)).toEqual(save);
  });

  it("старые вещи получают приметы по штуке, стопки делятся, вещи без примет не трогаются", () => {
    const old = {
      ...createNewSave(5, "UTC"),
      version: 17,
      storage: [{ itemId: "bottle_cap", count: 5 }, { itemId: "cork", count: 2 }],
      home: { layouts: { [HOME]: { ground: [{ uid: "d1", itemId: "sea_glass", x: 1, y: 1, angle: 0, flip: false, z: 1 }], hanging: [] } }, seq: 1 },
    };
    const save = migrateSave(old);
    expect(save.version).toBe(SAVE_VERSION);
    expect(storageCount(save.storage, "bottle_cap")).toBe(5);
    expect(save.storage.filter((s) => s.itemId === "bottle_cap").every((s) => s.traits?.tone !== undefined)).toBe(true);
    expect(save.storage.find((s) => s.itemId === "cork")).toEqual({ itemId: "cork", count: 2 });
    expect(layoutOf(save, HOME).items[0]!.traits?.tone).toBeTypeOf("number");
    expect(migrateSave(old)).toEqual(save);
  });
});
