import { ApiPaths, type ApiErrorBody, type CraftResponse, type StateResponse } from "@scrab/shared/api";
import { craftMaster, getRecipe, recipeFee } from "@scrab/shared/crafting";
import { START_HOME_ID } from "@scrab/shared/home";
import { storageCount, storageCountOf } from "@scrab/shared/inventory";
import type { SaveData, StoredItem } from "@scrab/shared/save";
import type { PartPiece } from "@scrab/shared/traits";
import { describe, expect, it } from "vitest";
import { craftItem, newPlayer } from "./commands";
import { T0, testServer } from "./testing";

const SHOVEL = getRecipe("spoon_shovel")!;
const CROWN = getRecipe("bottle_cap_crown")!;

function player(items: Record<string, number> | StoredItem[] = {}, shells = 0, level = 1): SaveData {
  const save = newPlayer(T0, "UTC");
  return {
    ...save,
    crab: { ...save.crab, level },
    currencies: { ...save.currencies, shells },
    storage: Array.isArray(items) ? items : Object.entries(items).map(([itemId, count]) => ({ itemId, count })),
  };
}

const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  if (!r.ok) throw new Error(`команда отказала: ${JSON.stringify(r)}`);
  return r as Extract<T, { ok: true }>;
};

const cap = (tone: number, count = 1): StoredItem => ({ itemId: "bottle_cap", count, traits: { tone } });
const pick = (tone: number): PartPiece => ({ itemId: "bottle_cap", traits: { tone } });

describe("мастерская: craftItem", () => {
  it("делает вещь, берёт материалы и плату, знакомит с мастером", () => {
    const r = must(craftItem(player({ spoon: 1, rope_scrap: 1 }, 100), T0, SHOVEL.id, 1));
    expect(r.itemId).toBe(SHOVEL.result);
    expect(r.count).toBe(1);
    expect(r.shells).toBe(recipeFee(SHOVEL));
    expect(r.save.currencies.shells).toBe(100 - recipeFee(SHOVEL));
    expect(storageCount(r.save.storage, SHOVEL.result)).toBe(1);
    expect(storageCount(r.save.storage, "spoon")).toBe(0);
    expect(r.save.journal.npc).toContain(craftMaster().id);
  });

  it("несколько раз за заказ", () => {
    const snack = getRecipe("seaweed_snack")!;
    const r = must(craftItem(player({ seaweed: 7 }), T0, snack.id, 2));
    expect(r.count).toBe(2);
    expect(storageCount(r.save.storage, "seaweed")).toBe(1);
  });

  it("отказы: нет материалов, нет блёсток, рецепт не открыт, неизвестный рецепт, мусор в count, вылазка", () => {
    expect(craftItem(player({ spoon: 0, rope_scrap: 1 }, 100), T0, SHOVEL.id, 1)).toEqual({ ok: false, error: "not_enough" });
    expect(craftItem(player({ spoon: 1, rope_scrap: 1 }, 0), T0, SHOVEL.id, 1)).toEqual({ ok: false, error: "no_shells" });
    expect(craftItem(player([cap(1, 9), { itemId: "copper_wire", count: 4 }], 9999), T0, CROWN.id, 1, Array(5).fill(pick(1)))).toEqual({ ok: false, error: "recipe_locked" });
    expect(craftItem(player(), T0, "no_such_recipe", 1)).toEqual({ ok: false, error: "bad_request" });
    expect(craftItem(player({ seaweed: 9 }), T0, "seaweed_snack", 0)).toEqual({ ok: false, error: "bad_request" });
    expect(craftItem(player({ seaweed: 9 }), T0, "seaweed_snack", 1.5)).toEqual({ ok: false, error: "bad_request" });
    const onSortie = { ...player({ seaweed: 9 }), sortie: {} as SaveData["sortie"] };
    expect(craftItem(onSortie, T0, "seaweed_snack", 1)).toEqual({ ok: false, error: "sortie_active" });
  });

  it("надетое в клешнях на материалы не уходит", () => {
    const worn = { ...player({ spoon: 1, rope_scrap: 1 }, 100), gear: { slots: ["rope_scrap"] } };
    expect(craftItem(worn, T0, SHOVEL.id, 1)).toEqual({ ok: false, error: "not_enough" });
  });
});

describe("мастерская: материалы на выбор", () => {
  const rich = () => player([cap(1, 3), cap(2, 3), { itemId: "copper_wire", count: 2 }], 500, CROWN.level);

  it("берёт ровно выбранные крышечки, корона запоминает состав", () => {
    const picks = [pick(2), pick(1), pick(2), pick(1), pick(2)];
    const r = must(craftItem(rich(), T0, CROWN.id, 1, picks));
    expect(storageCountOf(r.save.storage, "bottle_cap", { tone: 1 })).toBe(1);
    expect(storageCountOf(r.save.storage, "bottle_cap", { tone: 2 })).toBe(0);
    expect(r.save.storage.find((s) => s.itemId === CROWN.result)).toEqual({ itemId: CROWN.result, count: 1, traits: { parts: picks } });
  });

  it("выбранной штуки нет на складе — not_enough; выбор не по слотам — bad_request", () => {
    expect(craftItem(rich(), T0, CROWN.id, 1, [pick(1), pick(1), pick(1), pick(1), pick(2)])).toEqual({ ok: false, error: "not_enough" });
    expect(craftItem(rich(), T0, CROWN.id, 1, [pick(9), pick(1), pick(1), pick(2), pick(2)])).toEqual({ ok: false, error: "not_enough" });
    expect(craftItem(rich(), T0, CROWN.id, 1)).toEqual({ ok: false, error: "bad_request" });
    expect(craftItem(rich(), T0, CROWN.id, 1, [pick(1), pick(2)])).toEqual({ ok: false, error: "bad_request" });
    expect(craftItem(rich(), T0, CROWN.id, 1, [pick(1), pick(2), pick(1), pick(2), { itemId: "copper_wire" }])).toEqual({ ok: false, error: "bad_request" });
    expect(craftItem(rich(), T0, CROWN.id, 2, [pick(1), pick(2), pick(1), pick(2), pick(1)])).toEqual({ ok: false, error: "bad_request" });
    expect(craftItem(player({ spoon: 1, rope_scrap: 1 }, 100), T0, SHOVEL.id, 1, [pick(1)])).toEqual({ ok: false, error: "bad_request" });
  });
});

describe("мастерская по HTTP", () => {
  it("заказ проходит и отказ приходит кодом", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    const empty = await d.call<ApiErrorBody>(ApiPaths.craft, { recipeId: SHOVEL.id, count: 1 });
    expect(empty.status).toBe(409);
    expect(empty.json.error).toBe("not_enough");

    await d.patch((s) => ({ ...s, currencies: { ...s.currencies, shells: 100 }, storage: [{ itemId: "spoon", count: 1 }, { itemId: "rope_scrap", count: 1 }] }));
    const ok = await d.call<CraftResponse>(ApiPaths.craft, { recipeId: SHOVEL.id, count: 1 });
    expect(ok.status).toBe(200);
    expect(ok.json.itemId).toBe(SHOVEL.result);
    expect(storageCount(ok.json.save.storage, SHOVEL.result)).toBe(1);

    const bad = await d.call<ApiErrorBody>(ApiPaths.craft, { recipeId: SHOVEL.id, count: 999 });
    expect(bad.status).toBe(400);
  });

  it("гирлянда из выбранных ракушек: заказ, цвета деталей в ответе, вещь из частей ставится в дом со своим составом", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    const shells: StoredItem[] = [
      { itemId: "scallop_shell", count: 3, traits: { tone: 11, size: "small", pattern: "plain" } },
      { itemId: "cowrie_shell", count: 2, traits: { tone: 22, size: "large", pattern: "spotted" } },
    ];
    await d.patch((s) => ({ ...s, currencies: { ...s.currencies, shells: 100 }, storage: [...shells, { itemId: "rope_scrap", count: 1 }] }));
    const picks = [0, 1, 0, 1, 0].map((i) => ({ itemId: shells[i]!.itemId, traits: shells[i]!.traits }));
    const made = await d.call<CraftResponse>(ApiPaths.craft, { recipeId: "shell_garland", count: 1, picks });
    expect(made.status).toBe(200);
    const garland = made.json.save.storage.find((s) => s.itemId === "decor_shell_garland")!;
    expect(garland.traits).toEqual({ parts: picks });
    expect(Object.keys(made.json.colors ?? {})).toEqual(expect.arrayContaining(["scallop:11", "cowrie:22"]));
    expect((await d.call<ApiErrorBody>(ApiPaths.craft, { recipeId: "shell_garland", count: 1, picks: [{ itemId: "x", traits: { glow: 1 } }] })).status).toBe(400);

    const target = { mode: "hang" as const, on: { kind: "wall" as const }, x: 20, y: 10, angle: 0, flip: false };
    const placed = await d.call<StateResponse>(ApiPaths.homeDecor, { op: "place", itemId: "decor_shell_garland", target, traits: garland.traits });
    expect(placed.status).toBe(200);
    expect(placed.json.save.home.layouts[START_HOME_ID]!.items[0]!.traits).toEqual({ parts: picks });
    expect(placed.json.save.storage.some((s) => s.itemId === "decor_shell_garland")).toBe(false);
  });
});
