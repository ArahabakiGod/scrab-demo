import { describe, expect, it } from "vitest";
import {
  canPlaceDecor, dependents, floorOrder, wallOrder, MAX_HOME_ITEMS, placeDepth, modeTarget, freeSlots, homeDef, homeItem, layerZ, layoutOf, moveDecor, placeDecor, placedCounts,
  placedTotal, reconcileHome, removeDecor, START_HOME_ID, type DecorTarget, type HomeLayout, type Placement, type PlaceMode, type Surface,
} from "./home";
import { progressionData } from "./data";
import { createNewSave, migrateSave, SAVE_VERSION, type SaveData } from "./save";

const HOME = START_HOME_ID;
const SHARD = "amphora_shard";
const DOLLAR = "sand_dollar";
const BOTTLE = "message_bottle";
const MAP = "treasure_map";
const AMMONITE = "ammonite";
const CARD = "decor_postcard";
const GARLAND = "decor_shell_garland";
const MOLD = "decor_sandcastle_mold";
const BASKET = "decor_cap_basket";
const CAP = "bottle_cap";
const JAR = "glass_jar";
const COWRIE = "cowrie_shell";

const player = (items: Record<string, number>): SaveData => ({
  ...createNewSave(1, "UTC"),
  storage: Object.entries(items).map(([itemId, count]) => ({ itemId, count })),
});
const at = (mode: PlaceMode, on: Surface, x: number, y: number, angle = 0, flip = false, z?: number): DecorTarget => ({
  mode, on, x, y, angle, flip, ...(z === undefined ? {} : { z }),
});
const floor = (x: number, y: number, angle = 0, flip = false, z?: number, mode: PlaceMode = "lay") => at(mode, { kind: "floor" }, x, y, angle, flip, z);
const wall = (x: number, y: number, angle = 0) => at("hang", { kind: "wall" }, x, y, angle);

const must = (r: ReturnType<typeof placeDecor>): SaveData => {
  if (!r.ok) throw new Error(`отказ: ${r.error}`);
  return r.save;
};
const items = (save: SaveData) => layoutOf(save, HOME).items;

describe("расстановка: что можно ставить", () => {
  it("ставится вещь с place: декор, коллекционное, цельные вещи из материалов и хлама; сырьё, мусор и снаряжение краба нельзя", () => {
    for (const id of [DOLLAR, "lonely_sock", "scallop_shell", SHARD, CAP, JAR, "driftwood"]) expect(homeItem(id), id).not.toBeNull();
    for (const id of ["rusty_nail", "rope_scrap", "copper_wire", "seaweed", "candy_wrapper", "upg_spoon_shovel", "upg_pickaxe", "cos_straw_hat", "con_soda", "нет_такого"])
      expect(homeItem(id), id).toBeNull();
    const save = player({ upg_crowbar: 1, cos_monocle: 1, rusty_nail: 1 });
    expect(placeDecor(save, HOME, "upg_crowbar", floor(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, "cos_monocle", floor(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, "rusty_nail", floor(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
  });

  it("крышечка ставится только в гнездо: на пол, полку и стену нельзя", () => {
    const save = player({ [CAP]: 1 });
    expect(placeDecor(save, HOME, CAP, floor(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, CAP, at("lay", { kind: "shelf", shelf: 0 }, 5, 1))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, CAP, wall(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
  });

  it("режим должен быть разрешён вещи и подходить поверхности", () => {
    const save = player({ [GARLAND]: 1, [SHARD]: 1, [BOTTLE]: 1 });
    expect(placeDecor(save, HOME, GARLAND, floor(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, SHARD, wall(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, SHARD, at("stand", { kind: "wall" }, 10, 10))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, BOTTLE, floor(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, BOTTLE, floor(10, 10, 0, false, undefined, "stand")).ok).toBe(true);
    expect(placeDecor(save, HOME, GARLAND, wall(10, 10)).ok).toBe(true);
  });
});

describe("расстановка: поставить на пол", () => {
  it("вещь уходит со склада на пол: точка до миллиметра, угол в целых градусах, отражение, глубина = y", () => {
    const save = must(placeDecor(player({ [DOLLAR]: 2 }), HOME, DOLLAR, floor(12.345, 7, -30.4, true)));
    expect(save.storage).toEqual([{ itemId: DOLLAR, count: 1 }]);
    expect(items(save)).toEqual([{ uid: "d1", itemId: DOLLAR, mode: "lay", on: { kind: "floor" }, x: 12.3, y: 7, angle: 330, flip: true, z: 7 }]);
  });

  it("стоящая вещь крутится по кругу: угол хранится как 0..359", () => {
    const save = must(placeDecor(player({ [SHARD]: 1 }), HOME, SHARD, floor(20, 10, 350, false, undefined, "stand")));
    expect(items(save)[0]).toMatchObject({ mode: "stand", angle: 350 });
    const upside = must(placeDecor(player({ [SHARD]: 1 }), HOME, SHARD, floor(20, 10, 180, false, undefined, "stand")));
    expect(items(upside)[0]).toMatchObject({ mode: "stand", angle: 180 });
  });

  it("вещи могут лежать внахлёст: в ту же точку встаёт ещё одна", () => {
    let save = must(placeDecor(player({ [DOLLAR]: 2 }), HOME, DOLLAR, floor(20, 20)));
    save = must(placeDecor(save, HOME, DOLLAR, floor(20, 20)));
    expect(items(save).map((p) => p.uid)).toEqual(["d1", "d2"]);
    expect(placedCounts(layoutOf(save, HOME))).toEqual({ [DOLLAR]: 2 });
  });

  it("точка не выходит за пол 120x60 норки (края можно)", () => {
    const [w, d] = homeDef(HOME).floor;
    expect([w, d]).toEqual([120, 60]);
    const save = player({ [SHARD]: 1 });
    expect(placeDecor(save, HOME, SHARD, floor(w + 0.5, 10))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, SHARD, floor(10, -1))).toMatchObject({ ok: false, error: "no_room" });
    const depth = placeDepth(HOME);
    expect(depth).toBe(d * (1 - progressionData.home_edit.floor_cut));
    expect(placeDecor(save, HOME, SHARD, floor(w, depth)).ok).toBe(true);
    expect(placeDecor(save, HOME, SHARD, floor(w, depth + 0.5))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, SHARD, floor(10, d))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, SHARD, floor(0, 0)).ok).toBe(true);
  });

  it("отказы: нет на складе, не числа, неверное отражение, неизвестная поверхность", () => {
    const save = player({ [SHARD]: 1 });
    expect(placeDecor(player({}), HOME, SHARD, floor(1, 1))).toMatchObject({ ok: false, error: "not_enough" });
    expect(placeDecor(save, HOME, SHARD, floor(Number.NaN, 1))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, SHARD, floor(1, 1, Number.POSITIVE_INFINITY))).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, SHARD, { ...floor(1, 1), flip: "да" as unknown as boolean })).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, SHARD, { ...floor(1, 1), on: { kind: "потолок" } as unknown as Surface })).toMatchObject({ ok: false, error: "bad_request" });
    expect(placeDecor(save, HOME, SHARD, { ...floor(1, 1), mode: "летает" as PlaceMode })).toMatchObject({ ok: false, error: "bad_request" });
  });

  it("последнюю штуку поставить можно, лишней со склада не возьмёшь", () => {
    let save = must(placeDecor(player({ [SHARD]: 1 }), HOME, SHARD, floor(5, 5)));
    expect(save.storage).toEqual([]);
    expect(placeDecor(save, HOME, SHARD, floor(6, 6))).toMatchObject({ ok: false, error: "not_enough" });
    expect(placedTotal(save)).toBe(1);
    save = must(removeDecor(save, HOME, "d1"));
    expect(placedTotal(save)).toBe(0);
  });

  it("uid не повторяются, даже когда предметы убирают", () => {
    let save = must(placeDecor(player({ [SHARD]: 3 }), HOME, SHARD, floor(1, 1)));
    save = must(removeDecor(save, HOME, "d1"));
    save = must(placeDecor(save, HOME, SHARD, floor(1, 1)));
    expect(items(save).map((p) => p.uid)).toEqual(["d2"]);
  });
});

describe("расстановка: стена и полки", () => {
  it("висит в любой точке стены: по ширине пола и до высоты wall_cm", () => {
    const home = homeDef(HOME);
    const save = player({ [CARD]: 3 });
    const one = must(placeDecor(save, HOME, CARD, wall(33.3, 20, 12)));
    expect(items(one)[0]).toEqual({ uid: "d1", itemId: CARD, mode: "hang", on: { kind: "wall" }, x: 33.3, y: 20, angle: 12, flip: false, z: 20 });
    expect(placeDecor(one, HOME, CARD, wall(33.3, 20)).ok).toBe(true);
    expect(placeDecor(save, HOME, CARD, wall(10, home.wall_cm + 1))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, CARD, wall(-1, 10))).toMatchObject({ ok: false, error: "no_room" });
  });

  it("на полку: только в её пределах, неизвестная полка — мусор", () => {
    const shelf = homeDef(HOME).shelves[2]!;
    const save = player({ [SHARD]: 2 });
    const on = { kind: "shelf", shelf: 2 } as const;
    expect(placeDecor(save, HOME, SHARD, at("stand", on, (shelf.x0 + shelf.x1) / 2, shelf.depth / 2)).ok).toBe(true);
    expect(placeDecor(save, HOME, SHARD, at("lay", on, shelf.x0 + 1, 0)).ok).toBe(true);
    expect(placeDecor(save, HOME, SHARD, at("stand", on, shelf.x1 + 1, 0))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, SHARD, at("stand", on, shelf.x0, shelf.depth + 1))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, SHARD, at("stand", { kind: "shelf", shelf: 99 }, 1, 0))).toMatchObject({ ok: false, error: "bad_request" });
  });
});

describe("расстановка: мебель и гнёзда", () => {
  const SPOOL = "decor_wooden_spool";
  const withSpool = () => {
    let save = must(placeDecor(player({ [SPOOL]: 1, [DOLLAR]: 2 }), HOME, SPOOL, floor(40, 30, 0, false, undefined, "stand")));
    save = must(placeDecor(save, HOME, DOLLAR, at("lay", { kind: "item", uid: "d1" }, 1, -1)));
    return save;
  };

  it("на площадку мебели: в её пределах и только пока мебель стоит", () => {
    const save = withSpool();
    expect(items(save)[1]).toMatchObject({ uid: "d2", on: { kind: "item", uid: "d1" }, x: 1, y: -1 });
    expect(placeDecor(save, HOME, DOLLAR, at("lay", { kind: "item", uid: "d1" }, 30, 0))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, DOLLAR, at("lay", { kind: "item", uid: "d2" }, 0, 0))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(player({ [SPOOL]: 1 }), HOME, SPOOL, floor(40, 30))).toMatchObject({ ok: false, error: "bad_request" });
  });

  it("мебель с вещами не поворачивается, пустая крутится, а на повёрнутую ничего не ставится", () => {
    const save = withSpool();
    expect(moveDecor(save, HOME, "d1", floor(40, 30, 90, false, undefined, "stand"))).toMatchObject({ ok: false, error: "no_room" });
    expect(moveDecor(save, HOME, "d1", floor(40, 30, 0, true, undefined, "stand")).ok).toBe(true);
    const bare = must(placeDecor(player({ [SPOOL]: 1, [DOLLAR]: 1 }), HOME, SPOOL, floor(40, 30, 0, false, undefined, "stand")));
    const turned = must(moveDecor(bare, HOME, "d1", floor(40, 30, 180, false, undefined, "stand")));
    expect(items(turned)[0]).toMatchObject({ uid: "d1", angle: 180 });
    const onIt = at("lay", { kind: "item", uid: "d1" }, 1, -1);
    expect(placeDecor(turned, HOME, DOLLAR, onIt)).toMatchObject({ ok: false, error: "no_room" });
    const straight = must(moveDecor(turned, HOME, "d1", floor(40, 30, 0, false, undefined, "stand")));
    expect(placeDecor(straight, HOME, DOLLAR, onIt).ok).toBe(true);
  });

  it("повёрнутый держатель не принимает детали в гнёзда", () => {
    let save = must(placeDecor(player({ [BASKET]: 1, [CAP]: 1 }), HOME, BASKET, floor(40, 30, 0, false, undefined, "stand")));
    const slot = freeSlots(layoutOf(save, HOME), CAP)[0]!;
    expect(slot.uid).toBe("d1");
    save = must(moveDecor(save, HOME, "d1", floor(40, 30, 90, false, undefined, "stand")));
    expect(freeSlots(layoutOf(save, HOME), CAP)).toEqual([]);
  });

  it("мебель с вещами режим не меняет и сама на себя не встаёт; уборка уносит и то, что на ней", () => {
    const save = withSpool();
    expect(dependents(layoutOf(save, HOME), "d1").map((p) => p.uid)).toEqual(["d2"]);
    expect(moveDecor(save, HOME, "d1", floor(40, 30))).toMatchObject({ ok: false, error: "bad_request" });
    expect(moveDecor(save, HOME, "d1", at("stand", { kind: "item", uid: "d1" }, 0, 0))).toMatchObject({ ok: false, error: "no_room" });
    const moved = must(moveDecor(save, HOME, "d1", floor(80, 10, 0, false, undefined, "stand")));
    expect(items(moved)[1]).toMatchObject({ uid: "d2", on: { kind: "item", uid: "d1" }, x: 1, y: -1 });
    const gone = must(removeDecor(save, HOME, "d1"));
    expect(items(gone)).toEqual([]);
    expect(gone.storage).toEqual([
      { itemId: DOLLAR, count: 2 },
      { itemId: SPOOL, count: 1 },
    ]);
  });

  it("деталь вставляется в свободное гнездо, которое её принимает", () => {
    let save = must(placeDecor(player({ [BASKET]: 1, [CAP]: 3, [DOLLAR]: 1 }), HOME, BASKET, floor(60, 20, 0, false, undefined, "stand")));
    const slot = (id: string) => at("part", { kind: "slot", uid: "d1", slot: id }, 7, 7, 40);
    save = must(placeDecor(save, HOME, CAP, slot("c1")));
    expect(items(save)[1]).toMatchObject({ mode: "part", on: { kind: "slot", uid: "d1", slot: "c1" }, x: 0, y: 0, angle: 0 });
    expect(placeDecor(save, HOME, CAP, slot("c1"))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, CAP, slot("нет"))).toMatchObject({ ok: false, error: "no_room" });
    expect(placeDecor(save, HOME, DOLLAR, slot("c2"))).toMatchObject({ ok: false, error: "bad_request" });
    expect(freeSlots(layoutOf(save, HOME), CAP).map((f) => f.slot.id)).toEqual(["c2", "c3", "c4", "c5", "c6"]);
    save = must(moveDecor(save, HOME, "d2", slot("c4")));
    expect(items(save)[1]!.on).toEqual({ kind: "slot", uid: "d1", slot: "c4" });
    expect(canPlaceDecor(HOME, layoutOf(save, HOME), CAP, slot("c4"), "d2")).toBe(true);
  });

  it("у банки гнёзда для мелких сокровищ", () => {
    const save = must(placeDecor(player({ [JAR]: 1, pearl: 1 }), HOME, JAR, floor(10, 10, 0, false, undefined, "stand")));
    expect(freeSlots(layoutOf(save, HOME), "pearl").length).toBe(3);
    expect(placeDecor(save, HOME, "pearl", at("part", { kind: "slot", uid: "d1", slot: "j1" }, 0, 0)).ok).toBe(true);
  });
});

describe("расстановка: смена режима кнопкой у кольца", () => {
  it("висит — на стену над тем же местом, стоит и лежит — на той же поверхности, со стены — на пол у стены", () => {
    let save = must(placeDecor(player({ [CARD]: 1 }), HOME, CARD, floor(70, 30, 15)));
    const l = () => layoutOf(save, HOME);
    const card = () => l().items[0]!;
    expect(modeTarget(HOME, l(), card(), "lay")).toBeNull();
    expect(modeTarget(HOME, l(), card(), "stand")).toEqual({ mode: "stand", on: { kind: "floor" }, x: 70, y: 30, angle: 0, flip: false });
    const hang = modeTarget(HOME, l(), card(), "hang")!;
    expect(hang).toMatchObject({ mode: "hang", on: { kind: "wall" }, x: 70 });
    save = must(moveDecor(save, HOME, "d1", hang));
    expect(modeTarget(HOME, l(), card(), "stand")).toMatchObject({ on: { kind: "floor" }, x: 70, y: 2 });
  });

  it("в гнездо — ближайшее свободное подходящее; некуда — null; держатель с вещами режим не меняет", () => {
    let save = player({ [JAR]: 2, [COWRIE]: 1 });
    save = must(placeDecor(save, HOME, JAR, floor(10, 10, 0, false, undefined, "stand")));
    save = must(placeDecor(save, HOME, JAR, floor(100, 10, 0, false, undefined, "stand")));
    save = must(placeDecor(save, HOME, COWRIE, floor(90, 25, 0, false, undefined, "stand")));
    const shell = layoutOf(save, HOME).items[2]!;
    expect(modeTarget(HOME, layoutOf(save, HOME), shell, "part")).toMatchObject({ on: { kind: "slot", uid: "d2", slot: "j1" } });
    save = must(moveDecor(save, HOME, "d3", modeTarget(HOME, layoutOf(save, HOME), shell, "part")!));
    expect(modeTarget(HOME, layoutOf(save, HOME), layoutOf(save, HOME).items[1]!, "lay")).toBeNull();
    const cork = must(placeDecor(player({ [DOLLAR]: 1 }), HOME, DOLLAR, floor(5, 5)));
    expect(modeTarget(HOME, layoutOf(cork, HOME), layoutOf(cork, HOME).items[0]!, "part")).toBeNull();
  });
});

describe("расстановка: переставить и убрать", () => {
  const base = () => must(placeDecor(must(placeDecor(player({ [SHARD]: 2 }), HOME, SHARD, floor(10, 10))), HOME, SHARD, floor(30, 20)));

  it("перестановка двигает предмет в любую точку пола, в том числе на другую вещь, но не за пол", () => {
    const save = base();
    const moved = must(moveDecor(save, HOME, "d1", floor(30, 20)));
    expect(items(moved).find((p) => p.uid === "d1")).toMatchObject({ x: 30, y: 20 });
    expect(moveDecor(save, HOME, "d1", floor(130, 0))).toMatchObject({ ok: false, error: "no_room" });
    expect(moveDecor(save, HOME, "d9", floor(3, 3))).toMatchObject({ ok: false, error: "bad_request" });
    expect(moved.storage).toEqual(save.storage);
  });

  it("смена режима: открытку со стены можно поставить на пол, черепок повесить нельзя", () => {
    const save = must(placeDecor(player({ [CARD]: 1, [SHARD]: 1 }), HOME, CARD, wall(20, 20)));
    expect(items(must(moveDecor(save, HOME, "d1", floor(20, 5, 0, false, undefined, "stand"))))[0]).toMatchObject({ mode: "stand", on: { kind: "floor" } });
    const shard = must(placeDecor(save, HOME, SHARD, floor(10, 10)));
    expect(moveDecor(shard, HOME, "d2", wall(10, 10))).toMatchObject({ ok: false, error: "bad_request" });
  });

  it("убранное возвращается на склад", () => {
    const save = must(removeDecor(base(), HOME, "d2"));
    expect(save.storage).toEqual([{ itemId: SHARD, count: 1 }]);
    expect(items(save).map((p) => p.uid)).toEqual(["d1"]);
    expect(removeDecor(save, HOME, "d2")).toMatchObject({ ok: false, error: "bad_request" });
  });

  it("перенос по той же поверхности сохраняет сдвиг слоя, поворот и отражение меняются тем же ходом", () => {
    let save = base();
    save = must(moveDecor(save, HOME, "d1", floor(10, 10, 45, true, 25)));
    save = must(moveDecor(save, HOME, "d1", floor(12, 28, 400, false)));
    expect(items(save).find((p) => p.uid === "d1")).toEqual({ uid: "d1", itemId: SHARD, mode: "lay", on: { kind: "floor" }, x: 12, y: 28, angle: 40, flip: false, z: 43 });
  });
});

describe("расстановка: слои пола", () => {
  const layout = (): HomeLayout => {
    let save = player({ [SHARD]: 3, [DOLLAR]: 1, [CARD]: 1 });
    save = must(placeDecor(save, HOME, SHARD, floor(20, 20)));
    save = must(placeDecor(save, HOME, SHARD, floor(25, 22)));
    save = must(placeDecor(save, HOME, SHARD, floor(30, 24)));
    save = must(placeDecor(save, HOME, DOLLAR, floor(110, 28)));
    save = must(placeDecor(save, HOME, CARD, wall(20, 20)));
    return layoutOf(save, HOME);
  };
  const order = (l: HomeLayout) => floorOrder(l).map((p) => p.uid);
  const withZ = (l: HomeLayout, uid: string, z: number): HomeLayout => ({ items: l.items.map((p) => (p.uid === uid ? { ...p, z } : p)) });

  it("по умолчанию порядок по положению на полу", () => {
    expect(order(layout())).toEqual(["d1", "d2", "d3", "d4"]);
  });

  it("на передний и задний план: перед всеми и за всеми; уже там или не на полу — null", () => {
    const l = layout();
    expect(order(withZ(l, "d1", layerZ(l, "d1", "front")!))).toEqual(["d2", "d3", "d4", "d1"]);
    expect(order(withZ(l, "d4", layerZ(l, "d4", "back")!))).toEqual(["d4", "d1", "d2", "d3"]);
    expect(layerZ(l, "d4", "front")).toBeNull();
    expect(layerZ(l, "d1", "back")).toBeNull();
    expect(layerZ(l, "d5", "front")).toBeNull();
    expect(layerZ(l, "нет", "front")).toBeNull();
  });

  it("на шаг вперёд и назад: встаёт сразу за ближайшую перекрывающую вещь, далёкие не в счёт", () => {
    const l = layout();
    expect(order(withZ(l, "d1", layerZ(l, "d1", "forward")!))).toEqual(["d2", "d1", "d3", "d4"]);
    expect(order(withZ(l, "d3", layerZ(l, "d3", "backward")!))).toEqual(["d1", "d3", "d2", "d4"]);
    expect(layerZ(l, "d4", "backward")).toBeNull();
    expect(layerZ(l, "d3", "forward")).toBeNull();
  });
});

describe("расстановка: предел вещей в доме", () => {
  it(`больше ${MAX_HOME_ITEMS} вещей не поставить (home_full), переставлять стоящие можно`, () => {
    let save = must(placeDecor(player({ [SHARD]: 2 }), HOME, SHARD, floor(20, 20)));
    const one = layoutOf(save, HOME).items[0]!;
    const items = Array.from({ length: MAX_HOME_ITEMS }, (_, i) => ({ ...one, uid: `d${i + 1}` }));
    save = { ...save, home: { ...save.home, seq: MAX_HOME_ITEMS, layouts: { ...save.home.layouts, [HOME]: { items } } } };
    expect(placeDecor(save, HOME, SHARD, floor(60, 20))).toEqual({ ok: false, error: "home_full" });
    expect(moveDecor(save, HOME, "d1", floor(30, 20)).ok).toBe(true);
    const fewer = { ...save, home: { ...save.home, layouts: { ...save.home.layouts, [HOME]: { items: items.slice(1) } } } };
    expect(placeDecor(fewer, HOME, SHARD, floor(60, 20)).ok).toBe(true);
  });
});

describe("расстановка: слои стены", () => {
  const layout = (): HomeLayout => {
    let save = player({ [CARD]: 2, [SHARD]: 1 });
    save = must(placeDecor(save, HOME, CARD, wall(30, 30)));
    save = must(placeDecor(save, HOME, CARD, wall(32, 26)));
    save = must(placeDecor(save, HOME, SHARD, floor(30, 20)));
    return layoutOf(save, HOME);
  };
  const order = (l: HomeLayout) => wallOrder(l).map((p) => p.uid);
  const withZ = (l: HomeLayout, uid: string, z: number): HomeLayout => ({ items: l.items.map((p) => (p.uid === uid ? { ...p, z } : p)) });

  it("по умолчанию выше висящая лежит поверх; слои меняют порядок только среди вещей стены", () => {
    const l = layout();
    expect(order(l)).toEqual(["d2", "d1"]);
    expect(order(withZ(l, "d2", layerZ(l, "d2", "front")!))).toEqual(["d1", "d2"]);
    expect(order(withZ(l, "d1", layerZ(l, "d1", "backward")!))).toEqual(["d1", "d2"]);
    expect(layerZ(l, "d1", "front")).toBeNull();
    expect(layerZ(l, "d3", "front")).toBeNull();
  });

  it("сдвиг слоя сохраняется, когда открытку перевешивают по стене", () => {
    const l = layout();
    const z = layerZ(l, "d2", "front")!;
    let save = player({ [CARD]: 2, [SHARD]: 1 });
    save = must(placeDecor(save, HOME, CARD, wall(30, 30)));
    save = must(placeDecor(save, HOME, CARD, wall(32, 26)));
    save = must(moveDecor(save, HOME, "d2", { ...wall(32, 26), z }));
    save = must(moveDecor(save, HOME, "d2", wall(34, 25)));
    expect(wallOrder(layoutOf(save, HOME)).map((p) => p.uid)).toEqual(["d1", "d2"]);
  });
});

describe("расстановка: сверка с данными (reconcileHome)", () => {
  const put = (uid: string, itemId: string, mode: PlaceMode, on: Surface, x: number, y: number, extra: Partial<Placement> = {}): Placement => ({
    uid, itemId, mode, on, x, y, angle: 0, flip: false, z: y, ...extra,
  });
  const homeOf = (list: Placement[], storage: Record<string, number> = {}): SaveData => ({
    ...player(storage),
    home: { seq: list.length, layouts: { [HOME]: { items: list } } },
  });
  const floorAt = { kind: "floor" } as const;

  it("формочка больше не площадка: старая вещь сверху переносится без потери примет", () => {
    const mold = put("d1", "decor_sandcastle_mold", "stand", floorAt, 30, 20, { traits: { pattern: "star", tone: 200 } });
    const shell = put("d2", "scallop_shell", "lay", { kind: "item", uid: mold.uid }, 0, 0, { traits: { tone: 120, pattern: "plain" } });
    const save = reconcileHome(homeOf([mold, shell]));
    expect(items(save)).toEqual([mold, { ...shell, mode: "hang", on: { kind: "wall" }, x: 30, y: 30, z: 30 }]);
    expect(save.storage).toEqual([]);
    expect(canPlaceDecor(HOME, layoutOf(save, HOME), shell.itemId, { mode: "lay", on: shell.on, x: 0, y: 0, angle: 0, flip: false })).toBe(false);
  });

  it("всё по правилам — то же самое сохранение, без копий", () => {
    const save = must(placeDecor(must(placeDecor(player({ [SHARD]: 1, [CARD]: 1 }), HOME, SHARD, floor(10, 10))), HOME, CARD, wall(20, 20)));
    expect(reconcileHome(save)).toBe(save);
  });

  it("сырьё, которое больше не ставится, уходит на склад со своими приметами; остальные вещи не трогаются", () => {
    const shard = put("d2", SHARD, "lay", floorAt, 30, 20, { angle: 45, z: 33 });
    const save = reconcileHome(homeOf([put("d1", "rusty_nail", "lay", floorAt, 10, 10), shard, put("d3", "rope_scrap", "hang", { kind: "wall" }, 50, 30)], { rusty_nail: 1 }));
    expect(items(save)).toEqual([shard]);
    expect(save.storage).toEqual([
      { itemId: "rusty_nail", count: 2 },
      { itemId: "rope_scrap", count: 1 },
    ]);
    expect(reconcileHome(save)).toBe(save);
  });

  it("режим больше не разрешён — вещь встаёт в свой режим на том же месте, сдвиг слоя сохраняется", () => {
    const save = reconcileHome(homeOf([put("d1", "tin_can", "lay", floorAt, 40, 20, { angle: 90, z: 25 })]));
    expect(items(save)).toEqual([{ uid: "d1", itemId: "tin_can", mode: "stand", on: floorAt, x: 40, y: 20, angle: 0, flip: false, z: 25 }]);
  });

  it("морское стекло с пола — в свободное гнездо банки, а нет гнезда — на склад с приметами", () => {
    const blue = { tone: 120, size: "large" };
    const jar = put("d1", JAR, "stand", floorAt, 80, 10);
    const tidy = reconcileHome(homeOf([jar, put("d2", "sea_glass", "lay", floorAt, 20, 40, { traits: blue })]));
    expect(items(tidy)[1]).toMatchObject({ uid: "d2", mode: "part", on: { kind: "slot", uid: "d1", slot: "j1" }, traits: blue });
    const alone = reconcileHome(homeOf([put("d1", "sea_glass", "lay", floorAt, 20, 40, { traits: blue })]));
    expect(items(alone)).toEqual([]);
    expect(alone.storage).toEqual([{ itemId: "sea_glass", count: 1, traits: blue }]);
  });

  it("держатель, которому не нашлось места, уносит на склад и то, что на нём стоит; неизвестные предметы не трогаются", () => {
    const save = reconcileHome(
      homeOf([put("d1", MOLD, "stand", floorAt, 500, 30), put("d2", DOLLAR, "lay", { kind: "item", uid: "d1" }, 1, 1), put("d3", "нет_такого", "lay", floorAt, 5, 5)]),
    );
    expect(items(save).map((p) => p.uid)).toEqual(["d3"]);
    expect(save.storage).toEqual([
      { itemId: MOLD, count: 1 },
      { itemId: DOLLAR, count: 1 },
    ]);
  });
});

describe("миграции дома", () => {
  it("v14 -> текущая: добавляет пустую расстановку", () => {
    const { home: _home, ...rest } = { ...createNewSave(1, "UTC"), version: 14 };
    const migrated = migrateSave(rest);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.home).toEqual({ layouts: {}, seq: 0 });
  });

  it("v15 -> текущая: «Кустик под пальмой» переезжает в норку, вещи пола лежат, подвеска висит на стене над своей точкой", () => {
    const old = {
      ...createNewSave(1, "UTC"),
      version: 15,
      home: {
        seq: 3,
        layouts: {
          palm_bush: {
            ground: [
              { uid: "d1", itemId: MAP, count: 1, x: 0, y: 0, rot: 0 },
              { uid: "d2", itemId: MOLD, count: 1, x: 4, y: 4, rot: 0 },
            ],
            hanging: [{ uid: "d3", itemId: CARD, point: 2 }],
          },
        },
      },
    };
    const save = migrateSave(old);
    expect(Object.keys(save.home.layouts)).toEqual([HOME]);
    expect(items(save)).toEqual([
      { uid: "d1", itemId: MAP, mode: "lay", on: { kind: "floor" }, x: 36.7, y: 5, angle: 0, flip: false, z: 5 },
      { uid: "d2", itemId: MOLD, mode: "stand", on: { kind: "floor" }, x: 83.3, y: 50, angle: 0, flip: false, z: 50, traits: { tone: expect.any(Number), pattern: expect.any(String) } },
      { uid: "d3", itemId: CARD, mode: "hang", on: { kind: "wall" }, x: 84, y: 40, angle: 0, flip: false, z: 40 },
    ]);
    expect(save.home.seq).toBe(3);
  });

  it("v16 -> текущая: rot шагами становится углом в градусах", () => {
    const old = {
      ...createNewSave(1, "UTC"),
      version: 16,
      home: { seq: 1, layouts: { [HOME]: { ground: [{ uid: "d1", itemId: MAP, x: 5, y: 6, rot: 3 }], hanging: [] } } },
    };
    expect(items(migrateSave(old))).toEqual([{ uid: "d1", itemId: MAP, mode: "lay", on: { kind: "floor" }, x: 30, y: 3.6, angle: 270, flip: false, z: 3.6 }]);
  });

  it("v19 -> текущая: норка 120x60, вещи в середину пола, глубина пропорционально, сдвиг слоя сохраняется", () => {
    const old = {
      ...createNewSave(1, "UTC"),
      version: 19,
      home: {
        seq: 3,
        layouts: {
          [HOME]: {
            ground: [
              { uid: "d1", itemId: MAP, x: 0, y: 100, angle: 90, flip: true, z: 100 },
              { uid: "d2", itemId: AMMONITE, x: 70, y: 50, angle: 0, flip: false, z: 65 },
            ],
            hanging: [{ uid: "d3", itemId: CARD, point: 0 }],
          },
        },
      },
    };
    expect(items(migrateSave(old))).toEqual([
      { uid: "d1", itemId: MAP, mode: "lay", on: { kind: "floor" }, x: 25, y: 60, angle: 90, flip: true, z: 60 },
      { uid: "d2", itemId: AMMONITE, mode: "lay", on: { kind: "floor" }, x: 95, y: 30, angle: 0, flip: false, z: 45 },
      { uid: "d3", itemId: CARD, mode: "hang", on: { kind: "wall" }, x: 36, y: 40, angle: 0, flip: false, z: 40 },
    ]);
  });
});
