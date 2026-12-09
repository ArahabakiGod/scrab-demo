import { describe, expect, it } from "vitest";
import { craftingData, getItem, progressionData } from "./data";
import {
  applyCraft, autoPicks, cleanPicks, craftBlock, craftMaster, getRecipe, materialNeeds, maxCraftable, recipeFee, recipes, recipeSlots, recipeTab,
  recipeYield, slotNeeds, slotOptions, WORKSHOP_TABS,
} from "./crafting";
import { storageCount, storageCountOf } from "./inventory";
import { createNewSave, type SaveData, type StoredItem } from "./save";
import { cleanTraits, traitsKey, type PartPiece } from "./traits";

const T0 = Date.UTC(2026, 6, 1, 12);

function player(items: Record<string, number> | StoredItem[], shells = 0, level = 1): SaveData {
  const save = createNewSave(T0, "UTC");
  return {
    ...save,
    crab: { ...save.crab, level },
    currencies: { ...save.currencies, shells },
    storage: Array.isArray(items) ? items : Object.entries(items).map(([itemId, count]) => ({ itemId, count })),
  };
}

const SHOVEL = getRecipe("spoon_shovel")!;
const CROWN = getRecipe("bottle_cap_crown")!;
const HAT = getRecipe("bottle_cap_hat")!;
const GARLAND = getRecipe("shell_garland")!;

const cap = (tone: number, count = 1): StoredItem => ({ itemId: "bottle_cap", count, traits: { tone } });
const pick = (tone: number): PartPiece => ({ itemId: "bottle_cap", traits: { tone } });

describe("рецепты мастерской", () => {
  it("мастер — NPC дневника с репликой", () => {
    const master = craftMaster();
    expect(progressionData.journal.npcs.some((n) => n.id === master.id)).toBe(true);
    expect(master.greeting).toBeTruthy();
  });

  it("у каждого рецепта есть вкладка, id рецептов не повторяются", () => {
    const ids = recipes().map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of recipes()) expect(WORKSHOP_TABS).toContain(recipeTab(r));
    expect(recipeTab(SHOVEL)).toBe(getItem(SHOVEL.result).category);
  });

  it("рецепты логичны: совок из ложки, фляга из одной бутылки", () => {
    expect(SHOVEL.materials).toEqual({ spoon: 1, rope_scrap: 1 });
    expect(getRecipe("bottle_canteen")!.materials.plastic_bottle).toBe(1);
  });

  it("вещи с приметами только в слотах, в слотах только вещи с приметами", () => {
    for (const r of recipes()) {
      for (const id of Object.keys(r.materials)) expect(getItem(id).traits, `${r.id}: ${id}`).toBeUndefined();
      for (const accepts of recipeSlots(r)) for (const id of accepts) expect(getItem(id).traits, `${r.id}: ${id}`).toBeDefined();
    }
  });

  it("у вещи из частей точек столько же, сколько слотов у её рецепта", () => {
    for (const r of recipes()) {
      const at = getItem(r.result).parts?.at;
      if (at) expect(at.length, r.id).toBe(recipeSlots(r).length);
    }
  });

  it("материалы: есть / нужно, надетое в клешнях не считается", () => {
    const save = { ...player({ spoon: 2, rope_scrap: 3 }), gear: { slots: ["rope_scrap"] } };
    expect(materialNeeds(save, SHOVEL)).toEqual([
      { itemId: "spoon", need: 1, have: 2 },
      { itemId: "rope_scrap", need: 1, have: 2 },
    ]);
    expect(materialNeeds(save, SHOVEL, 2).map((m) => m.need)).toEqual([2, 2]);
  });
});

describe("можно ли смастерить", () => {
  it("хватает всего — можно", () => {
    expect(craftBlock(player({ spoon: 1, rope_scrap: 1 }, recipeFee(SHOVEL)), SHOVEL)).toBeNull();
  });

  it("не хватает материалов, блёсток или уровня — причина", () => {
    expect(craftBlock(player({ spoon: 0, rope_scrap: 1 }, 100), SHOVEL)).toBe("not_enough");
    expect(craftBlock(player({ spoon: 1, rope_scrap: 1 }, recipeFee(SHOVEL) - 1), SHOVEL)).toBe("no_shells");
    expect(CROWN.level).toBeGreaterThan(1);
    const rich = [cap(1, 9), { itemId: "copper_wire", count: 9 }];
    expect(craftBlock(player(rich, 9999, 1), CROWN)).toBe("recipe_locked");
    expect(craftBlock(player(rich, 9999, CROWN.level), CROWN)).toBeNull();
  });

  it("без выбора: подходящих штук в слоты должно хватать на все слоты", () => {
    const four = player([cap(1, 2), cap(2, 2), { itemId: "copper_wire", count: 2 }], 9999, 9);
    expect(craftBlock(four, CROWN)).toBe("not_enough");
    expect(slotNeeds(four, CROWN)).toEqual([{ accepts: ["bottle_cap"], need: 5, have: 4 }]);
    const five = player([cap(1, 2), cap(2, 3), { itemId: "copper_wire", count: 2 }], 9999, 9);
    expect(craftBlock(five, CROWN)).toBeNull();
  });

  it("сколько раз хватит: по самому редкому материалу, по слотам и по блёсткам, не больше max_batch", () => {
    expect(maxCraftable(player({ spoon: 2, rope_scrap: 9 }, 1000), SHOVEL)).toBe(2);
    expect(maxCraftable(player({ spoon: 9, rope_scrap: 9 }, recipeFee(SHOVEL) * 3), SHOVEL)).toBe(3);
    expect(maxCraftable(player([cap(1, 11), { itemId: "copper_wire", count: 9 }], 9999, 9), CROWN)).toBe(2);
    const snack = getRecipe("seaweed_snack")!;
    expect(maxCraftable(player({ seaweed: 9999 }), snack)).toBe(craftingData.max_batch);
  });
});

describe("материалы на выбор", () => {
  it("слоты подряд по группам; штуки склада каждая разновидность отдельно", () => {
    expect(recipeSlots(CROWN)).toEqual(Array(5).fill(["bottle_cap"]));
    expect(recipeSlots(SHOVEL)).toEqual([]);
    const save = player([cap(7, 2), { itemId: "scallop_shell", count: 1, traits: { tone: 3, size: "small", pattern: "plain" } }, cap(9, 1), { itemId: "rope_scrap", count: 1 }]);
    expect(slotOptions(save, CROWN)).toEqual([
      { itemId: "bottle_cap", traits: { tone: 7 }, count: 2 },
      { itemId: "bottle_cap", traits: { tone: 9 }, count: 1 },
    ]);
    expect(slotOptions(save, GARLAND).map((o) => o.itemId)).toEqual(["scallop_shell"]);
  });

  it("выбор по слотам: ровно по штуке на слот, только то, что слот принимает; лишние поля примет отбрасываются", () => {
    expect(cleanPicks(CROWN, [pick(1), pick(2)])).toBeNull();
    expect(cleanPicks(CROWN, [pick(1), pick(2), pick(3), pick(4), { itemId: "sea_glass", traits: { tone: 5 } }])).toBeNull();
    expect(cleanPicks(CROWN, [pick(1), pick(2), pick(3), pick(4), null])).toBeNull();
    const dirty = [pick(1), pick(2), pick(3), pick(4), { itemId: "bottle_cap", traits: { tone: 5, size: "big", hack: 1 } }];
    expect(cleanPicks(CROWN, dirty)).toEqual([pick(1), pick(2), pick(3), pick(4), pick(5)]);
    const shells = [
      { itemId: "scallop_shell", traits: { tone: 1, size: "small", pattern: "plain" } },
      { itemId: "cowrie_shell", traits: { tone: 2, size: "small", pattern: "plain" } },
      { itemId: "starfish", traits: { tone: 3, size: "small" } },
      { itemId: "sand_dollar", traits: { size: "small", pattern: "star" } },
      { itemId: "scallop_shell", traits: { tone: 4, size: "small", pattern: "plain" } },
    ];
    expect(cleanPicks(GARLAND, shells)).toEqual(shells);
  });

  it("выбранные штуки должны лежать на складе, одинаковые в нескольких слотах считаются вместе", () => {
    const save = player([cap(1, 4), cap(2, 1), { itemId: "copper_wire", count: 2 }], 9999, 9);
    expect(craftBlock(save, CROWN, 1, [pick(1), pick(1), pick(1), pick(1), pick(2)])).toBeNull();
    expect(craftBlock(save, CROWN, 1, [pick(1), pick(1), pick(2), pick(2), pick(1)])).toBe("not_enough");
    expect(craftBlock(save, CROWN, 1, [pick(1), pick(1), pick(1), pick(1), pick(3)])).toBe("not_enough");
  });

  it("одинаковые строки склада складываются: одна плитка, наличие по всем строкам", () => {
    const save = player([cap(1, 2), cap(2, 1), cap(1, 3), { itemId: "copper_wire", count: 2 }], 999, 9);
    expect(slotOptions(save, CROWN)).toEqual([
      { itemId: "bottle_cap", traits: { tone: 1 }, count: 5 },
      { itemId: "bottle_cap", traits: { tone: 2 }, count: 1 },
    ]);
    expect(craftBlock(save, CROWN, 1, [pick(1), pick(1), pick(1), pick(1), pick(1)])).toBeNull();
  });

  it("«Заполнить»: в пустые слоты сначала штуки, которых больше, выбранное не трогается, не хватило — пусто", () => {
    const save = player([cap(1, 1), cap(2, 3), cap(3, 2)]);
    expect(autoPicks(save, CROWN)).toEqual([pick(2), pick(2), pick(3), pick(1), pick(2)]);
    expect(autoPicks(save, CROWN, [pick(1), null, null, null, null])).toEqual([pick(1), pick(2), pick(2), pick(3), pick(2)]);
    expect(autoPicks(player([cap(4, 2)]), CROWN)).toEqual([pick(4), pick(4), null, null, null]);
  });
});

describe("заказ", () => {
  it("списывает материалы и плату, кладёт результат на склад и открывает его в дневнике", () => {
    const save = player({ spoon: 2, rope_scrap: 1, cork: 1 }, 50);
    const next = applyCraft(save, SHOVEL, 1, "seed");
    expect(storageCount(next.storage, "spoon")).toBe(1);
    expect(storageCount(next.storage, "rope_scrap")).toBe(0);
    expect(storageCount(next.storage, "cork")).toBe(1);
    expect(storageCount(next.storage, SHOVEL.result)).toBe(recipeYield(SHOVEL));
    expect(next.currencies.shells).toBe(50 - recipeFee(SHOVEL));
    expect(next.discovered).toContain(SHOVEL.result);
  });

  it("одинаковый seed — одинаковые приметы готовых штук", () => {
    const snack = getRecipe("seaweed_snack")!;
    const save = player({ seaweed: 9 });
    expect(applyCraft(save, snack, 3, "x").storage).toEqual(applyCraft(save, snack, 3, "x").storage);
  });

  it("уходят ровно выбранные штуки, вещь запоминает состав; разный состав — разные строки склада", () => {
    const save = player([cap(1, 3), cap(2, 3), { itemId: "copper_wire", count: 4 }], 500, 9);
    const first = [pick(2), pick(1), pick(2), pick(1), pick(2)];
    const a = applyCraft(save, CROWN, 1, "s", first);
    expect(storageCountOf(a.storage, "bottle_cap", { tone: 1 })).toBe(1);
    expect(storageCountOf(a.storage, "bottle_cap", { tone: 2 })).toBe(0);
    expect(storageCount(a.storage, "copper_wire")).toBe(2);
    expect(a.currencies.shells).toBe(500 - recipeFee(CROWN));
    const crown = a.storage.find((s) => s.itemId === CROWN.result)!;
    expect(crown).toEqual({ itemId: CROWN.result, count: 1, traits: { parts: first } });
    const b = applyCraft({ ...a, storage: [...a.storage, cap(3, 5)] }, CROWN, 1, "s", [pick(3), pick(3), pick(3), pick(3), pick(1)]);
    expect(b.storage.filter((s) => s.itemId === CROWN.result)).toHaveLength(2);
  });

  it("шляпка запоминает свою крышечку; вещь без parts состав не хранит", () => {
    const hat = applyCraft(player([cap(42), { itemId: "rope_scrap", count: 1 }]), HAT, 1, "s", [pick(42)]);
    expect(hat.storage.find((s) => s.itemId === HAT.result)?.traits).toEqual({ parts: [pick(42)] });
  });
});

describe("состав в приметах", () => {
  it("ключ примет различает составы, у обычных вещей ключ прежний", () => {
    expect(traitsKey({ tone: 3 })).toBe("t:3");
    expect(traitsKey({ parts: [pick(1), pick(2)] })).not.toBe(traitsKey({ parts: [pick(2), pick(1)] }));
  });

  it("присланный состав проверяется по слотам рецепта вещи", () => {
    const parts = [pick(1), pick(2), pick(3), pick(4), pick(5)];
    expect(cleanTraits(CROWN.result, { parts })).toEqual({ parts });
    expect(cleanTraits(CROWN.result, { parts: parts.slice(0, 4) })).toBeUndefined();
    expect(cleanTraits(CROWN.result, { parts: [...parts.slice(0, 4), { itemId: "sea_glass", traits: { tone: 1 } }] })).toBeUndefined();
    expect(cleanTraits("spoon", { parts })).toBeUndefined();
  });
});

describe("перк «Постоянный клиент»", () => {
  it("плата мастеру меньше на долю ранга, округление вниз, но не бесплатно", () => {
    const save = player({});
    const base = recipeFee(getRecipe("flashlight")!);
    expect(recipeFee(getRecipe("flashlight")!, save)).toBe(base);
    const ranked = { ...save, perks: { ranks: { regular_client: 2 }, resets: 0 } };
    expect(recipeFee(getRecipe("flashlight")!, ranked)).toBe(Math.floor(base * 0.8));
    expect(recipeFee(SHOVEL, ranked)).toBeGreaterThanOrEqual(1);
    expect(craftBlock({ ...ranked, storage: [{ itemId: "spoon", count: 1 }, { itemId: "rope_scrap", count: 1 }], currencies: { ...ranked.currencies, shells: recipeFee(SHOVEL, ranked) } }, SHOVEL)).toBeNull();
  });
});
