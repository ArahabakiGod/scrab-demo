import { describe, expect, it } from "vitest";
import { getItem, itemsData, progressionData } from "./data";
import {
  applyHomeOp, applyHomeOps, compactOps, isFixed, isLit, layoutOf, placeDepth, reconcileHome, scaleOf, scaleRange, spinsFully, START_HOME_ID, storedAngle, storedScale,
  type DecorTarget, type HomeOp, type PlaceMode, type Placement,
} from "./home";
import { createNewSave, type SaveData } from "./save";

const HOME = START_HOME_ID;
const RUG = "decor_sail_rug";
const CARD = "decor_postcard";
const MAP = "treasure_map";
const STAR = "fallen_star";
const RING = "wedding_ring";
const PEARL = "pearl";

const { scale: SCALE, min_cm: MIN_CM, max_ops: MAX_OPS } = progressionData.home_edit;

const player = (items: Record<string, number>): SaveData => ({
  ...createNewSave(1, "UTC"),
  storage: Object.entries(items).map(([itemId, count]) => ({ itemId, count })),
});
const at = (mode: PlaceMode, on: DecorTarget["on"], x: number, y: number, angle = 0, extra: Partial<DecorTarget> = {}): DecorTarget => ({ mode, on, x, y, angle, flip: false, ...extra });
const floor = (x: number, y: number, angle = 0, extra: Partial<DecorTarget> = {}) => at("lay", { kind: "floor" }, x, y, angle, extra);
const stand = (x: number, y: number, angle = 0, extra: Partial<DecorTarget> = {}) => at("stand", { kind: "floor" }, x, y, angle, extra);
const wall = (x: number, y: number, angle = 0, extra: Partial<DecorTarget> = {}) => at("hang", { kind: "wall" }, x, y, angle, extra);

const items = (save: SaveData) => layoutOf(save, HOME).items;
const must = (r: ReturnType<typeof applyHomeOp> | ReturnType<typeof applyHomeOps>): SaveData => {
  if (!r.ok) throw new Error(`отказ: ${r.error}`);
  return r.save;
};
const place = (save: SaveData, itemId: string, target: DecorTarget) => must(applyHomeOp(save, HOME, { op: "place", itemId, target }));
const move = (save: SaveData, uid: string, target: DecorTarget) => must(applyHomeOp(save, HOME, { op: "move", uid, target }));

describe("размер: пределы и хранение", () => {
  it("общие пределы из home_edit.scale, у обычной вещи они одинаковы", () => {
    for (const id of [RUG, CARD, MAP]) expect(scaleRange(id), id).toEqual(SCALE);
    expect(SCALE).toEqual([0.6, 1.6]);
  });

  it("мелочь не бывает меньше min_cm на экране: нижний предел выше общего, а у вещи не больше min_cm размер не уменьшается", () => {
    expect(getItem(RING).cm).toBe(2);
    expect(scaleRange(RING)).toEqual([0.75, SCALE[1]]);
    expect(getItem(PEARL).cm).toBeLessThan(MIN_CM);
    expect(scaleRange(PEARL)).toEqual([1, SCALE[1]]);
    for (const item of itemsData.items) {
      const [lo, hi] = scaleRange(item.id);
      expect(lo, item.id).toBeGreaterThanOrEqual(SCALE[0]);
      expect(lo, item.id).toBeLessThanOrEqual(1);
      expect(hi, item.id).toBe(SCALE[1]);
      expect(item.cm * lo, item.id).toBeGreaterThanOrEqual(Math.min(item.cm, MIN_CM) - 1e-9);
    }
  });

  it("storedScale прижимает к пределам и округляет до сотой", () => {
    expect(storedScale(RUG, 1.234)).toBe(1.23);
    expect(storedScale(RUG, 1.236)).toBe(1.24);
    expect(storedScale(RUG, 0.1)).toBe(SCALE[0]);
    expect(storedScale(RUG, 99)).toBe(SCALE[1]);
    expect(storedScale(RING, 0.3)).toBe(0.75);
    expect(storedScale(PEARL, 0.5)).toBe(1);
    expect(storedScale(PEARL, 1.005)).toBe(1);
  });

  it("размер хранится у вещи только если не 1; scaleOf без поля отдаёт 1", () => {
    let save = place(player({ [RUG]: 1 }), RUG, floor(10, 10, 0, { scale: 1.5 }));
    expect(items(save)[0]!.scale).toBe(1.5);
    expect(scaleOf(items(save)[0]!)).toBe(1.5);
    save = move(save, "d1", floor(10, 10, 0, { scale: 1 }));
    expect("scale" in items(save)[0]!).toBe(false);
    expect(scaleOf(items(save)[0]!)).toBe(1);
    expect("scale" in items(place(player({ [CARD]: 1 }), CARD, floor(5, 5, 0, { scale: 1.004 })))[0]!).toBe(false);
    expect("scale" in items(place(player({ [CARD]: 1 }), CARD, floor(5, 5)))[0]!).toBe(false);
  });

  it("размер вне пределов при постановке и перестановке прижимается", () => {
    let save = place(player({ [RUG]: 1 }), RUG, floor(10, 10, 0, { scale: 50 }));
    expect(items(save)[0]!.scale).toBe(SCALE[1]);
    save = move(save, "d1", floor(10, 10, 0, { scale: 0.01 }));
    expect(items(save)[0]!.scale).toBe(SCALE[0]);
    expect(applyHomeOp(save, HOME, { op: "move", uid: "d1", target: floor(10, 10, 0, { scale: Number.NaN }) })).toEqual({ ok: false, error: "bad_request" });
  });

  it("move без scale сохраняет прежний размер", () => {
    let save = place(player({ [RUG]: 1 }), RUG, floor(10, 10, 0, { scale: 1.3 }));
    save = move(save, "d1", floor(20, 15, 45));
    expect(items(save)[0]).toMatchObject({ x: 20, y: 15, angle: 45, scale: 1.3 });
  });
});

describe("свет", () => {
  it("lit: false хранится у светящейся вещи и переживает move без lit; lit: true включает обратно", () => {
    let save = place(player({ [STAR]: 1 }), STAR, floor(10, 10, 0, { lit: false }));
    expect(items(save)[0]!.lit).toBe(false);
    expect(isLit(items(save)[0]!)).toBe(false);
    save = move(save, "d1", floor(30, 10, 0));
    expect(items(save)[0]).toMatchObject({ x: 30, lit: false });
    save = move(save, "d1", floor(30, 10, 0, { lit: true }));
    expect("lit" in items(save)[0]!).toBe(false);
    expect(isLit(items(save)[0]!)).toBe(true);
    expect("lit" in items(place(player({ [STAR]: 1 }), STAR, floor(5, 5)))[0]!).toBe(false);
  });

  it("у вещи без света lit: false не хранится, она всегда горит по умолчанию", () => {
    const save = place(player({ [RUG]: 1 }), RUG, floor(10, 10, 0, { lit: false }));
    expect("lit" in items(save)[0]!).toBe(false);
    expect(isLit(items(save)[0]!)).toBe(true);
    expect("lit" in items(place(player({ [CARD]: 1 }), CARD, floor(5, 5, 0, { lit: false })))[0]!).toBe(false);
  });

  it("мусор вместо lit — bad_request", () => {
    const save = player({ [RUG]: 1 });
    expect(applyHomeOp(save, HOME, { op: "place", itemId: RUG, target: { ...floor(1, 1), lit: 1 as unknown as boolean } })).toEqual({ ok: false, error: "bad_request" });
  });
});

describe("угол по режиму", () => {
  it("висящая вещь хранит угол 0..359", () => {
    expect(storedAngle(CARD, "hang", -10)).toBe(350);
    expect(storedAngle(CARD, "hang", 200)).toBe(200);
    expect(storedAngle(CARD, "hang", 360)).toBe(0);
    expect(storedAngle(CARD, "hang", 725.4)).toBe(5);
    let save = place(player({ [CARD]: 1 }), CARD, wall(20, 30, -10));
    expect(items(save)[0]!.angle).toBe(350);
    save = move(save, "d1", wall(20, 30, 200));
    expect(items(save)[0]!.angle).toBe(200);
  });

  it("лежачая, стоящая и висящая крутятся по кругу, деталь всегда 0", () => {
    expect(spinsFully("lay")).toBe(true);
    expect(spinsFully("hang")).toBe(true);
    expect(spinsFully("stand")).toBe(true);
    expect(spinsFully("part")).toBe(false);
    expect(storedAngle(RUG, "lay", 400)).toBe(40);
    expect(storedAngle(RUG, "lay", -90)).toBe(270);
    expect(storedAngle(CARD, "stand", 10)).toBe(10);
    expect(storedAngle(CARD, "stand", 50)).toBe(50);
    expect(storedAngle(CARD, "stand", 180)).toBe(180);
    expect(storedAngle(CARD, "stand", -10)).toBe(350);
    expect(storedAngle(CARD, "stand", 725)).toBe(5);
    expect(storedAngle(CARD, "part", 123)).toBe(0);
    const save = place(player({ [CARD]: 1 }), CARD, stand(10, 10, 80));
    expect(items(save)[0]!.angle).toBe(80);
  });

  const fixedItem = itemsData.items.find((i) => i.fixed === true && (i.place ?? []).includes("stand"));
  it.skipIf(!fixedItem)("неповоротная вещь (fixed): угол всегда 0, размер меняется, отражать можно", () => {
    const id = fixedItem!.id;
    expect(isFixed(id)).toBe(true);
    for (const mode of ["stand", "lay", "hang"] as const) expect(storedAngle(id, mode, 77), mode).toBe(0);
    const save = place(player({ [id]: 1 }), id, stand(10, 10, 20, { scale: 1.2, lit: false }));
    expect(items(save)[0]).toMatchObject({ angle: 0, scale: 1.2, lit: false });
    const flipped = move(save, "d1", { ...stand(10, 10, 25, { scale: 1.2 }), flip: true });
    expect(items(flipped)[0]).toMatchObject({ angle: 0, flip: true });
  });
  it("обычные вещи неповоротными не бывают по умолчанию", () => {
    expect(isFixed(RUG)).toBe(false);
    expect(isFixed(CARD)).toBe(false);
  });
});

describe("applyHomeOps: всё или ничего", () => {
  const draft: HomeOp[] = [
    { op: "place", itemId: RUG, target: floor(10, 10) },
    { op: "place", itemId: CARD, target: wall(20, 30, -10) },
    { op: "move", uid: "d1", target: floor(40, 20, 90, { scale: 1.2 }) },
    { op: "move", uid: "d2", target: wall(25, 35, 200, { scale: 0.8, lit: false }) },
    { op: "place", itemId: CARD, target: floor(5, 5) },
    { op: "remove", uid: "d3" },
  ];

  it("ходы применяются по порядку и дают то же, что поочерёдное применение", () => {
    const start = player({ [RUG]: 1, [CARD]: 2 });
    const all = must(applyHomeOps(start, HOME, draft));
    const oneByOne = draft.reduce((s, op) => must(applyHomeOp(s, HOME, op)), start);
    expect(all).toEqual(oneByOne);
    expect(items(all).map((p) => p.uid)).toEqual(["d1", "d2"]);
    expect(all.storage).toEqual([{ itemId: CARD, count: 1 }]);
  });

  it("отказ называет номер хода, сохранение на входе не меняется", () => {
    const start = player({ [RUG]: 1, [CARD]: 1 });
    const before = structuredClone(start);
    const bad: HomeOp[] = [
      { op: "place", itemId: RUG, target: floor(10, 10) },
      { op: "place", itemId: CARD, target: wall(20, 30) },
      { op: "move", uid: "d9", target: floor(1, 1) },
    ];
    expect(applyHomeOps(start, HOME, bad)).toEqual({ ok: false, error: "bad_request", at: 2 });
    expect(start).toEqual(before);
    expect(applyHomeOps(start, HOME, [bad[0]!, bad[0]!])).toEqual({ ok: false, error: "not_enough", at: 1 });
    expect(applyHomeOps(start, HOME, [bad[0]!, { op: "place", itemId: CARD, target: floor(900, 0) }])).toEqual({ ok: false, error: "no_room", at: 1 });
  });

  it("пустой черновик — то же сохранение; не-массив и больше max_ops ходов — bad_request", () => {
    const start = player({ [RUG]: 1 });
    expect(applyHomeOps(start, HOME, [])).toEqual({ ok: true, save: start });
    expect(applyHomeOps(start, HOME, undefined as unknown as HomeOp[])).toMatchObject({ ok: false, error: "bad_request" });
    const many = Array.from({ length: MAX_OPS + 1 }, (): HomeOp => ({ op: "remove", uid: "d1" }));
    expect(applyHomeOps(start, HOME, many)).toEqual({ ok: false, error: "bad_request", at: 0 });
  });

  it("мусорный ход не роняет, а отказывает", () => {
    const start = player({ [RUG]: 1 });
    expect(applyHomeOps(start, HOME, [null as unknown as HomeOp])).toMatchObject({ ok: false, error: "bad_request", at: 0 });
    expect(applyHomeOps(start, HOME, [{ op: "teleport" } as unknown as HomeOp])).toMatchObject({ ok: false, error: "bad_request", at: 0 });
  });
});

describe("compactOps: склейка черновика", () => {
  const full = (uid: string, x: number, extra: Partial<DecorTarget> = {}): HomeOp => ({ op: "move", uid, target: floor(x, 10, 0, { z: 10, scale: 1, lit: true, ...extra }) });
  const partial = (uid: string, x: number): HomeOp => ({ op: "move", uid, target: floor(x, 10) });

  it("подряд идущие полные move одной вещи становятся последним", () => {
    expect(compactOps([full("d1", 1), full("d1", 2), full("d1", 3)])).toEqual([full("d1", 3)]);
  });

  it("неполные, чужие и разделённые другим ходом не склеиваются", () => {
    expect(compactOps([full("d1", 1), partial("d1", 2)])).toHaveLength(2);
    expect(compactOps([partial("d1", 1), partial("d1", 2)])).toHaveLength(2);
    expect(compactOps([full("d1", 1), full("d2", 2), full("d1", 3)])).toHaveLength(3);
    const place: HomeOp = { op: "place", itemId: CARD, target: floor(5, 5) };
    expect(compactOps([full("d1", 1), place, full("d1", 3)])).toHaveLength(3);
    expect(compactOps([full("d1", 1), { op: "remove", uid: "d1" }])).toHaveLength(2);
    expect(compactOps([full("d1", 1), { op: "move", uid: "d1", target: floor(2, 10, 0, { z: 10, scale: 1 }) }])).toHaveLength(2);
  });

  it("исходный список не меняется, пустой остаётся пустым", () => {
    const ops = [full("d1", 1), full("d1", 2)];
    compactOps(ops);
    expect(ops).toHaveLength(2);
    expect(compactOps([])).toEqual([]);
  });

  it("после склейки сервер приходит к тому же сохранению, что и без неё (для полных ходов)", () => {
    const start = player({ [RUG]: 1, [CARD]: 1 });
    const base = place(place(start, RUG, floor(10, 10)), CARD, floor(30, 30));
    const ops: HomeOp[] = [
      full("d1", 12, { scale: 1.1 }),
      full("d1", 20, { scale: 1.3, angle: 30 }),
      full("d1", 25, { scale: 1.3, angle: 75, lit: false }),
      full("d2", 40),
      full("d2", 41, { z: 41 }),
      { op: "remove", uid: "d2" },
      { op: "place", itemId: CARD, target: floor(8, 8) },
      full("d3", 9, { z: 9 }),
      full("d3", 10, { z: 10, scale: 0.9 }),
    ];
    const compact = compactOps(ops);
    expect(compact.length).toBeLessThan(ops.length);
    expect(must(applyHomeOps(base, HOME, compact))).toEqual(must(applyHomeOps(base, HOME, ops)));
  });
});

describe("reconcileHome: угол и размер по нынешним данным", () => {
  const stored = (p: Partial<Placement> & Pick<Placement, "uid" | "itemId">): Placement => ({
    mode: "lay", on: { kind: "floor" }, x: 20, y: 20, angle: 0, flip: false, z: 20, ...p,
  });
  const withItems = (...list: Placement[]): SaveData => ({ ...createNewSave(1, "UTC"), home: { seq: list.length, layouts: { [HOME]: { items: list } } } });

  it("размер вне пределов прижимается, в пределах и без размера остаётся как есть", () => {
    const save = withItems(
      stored({ uid: "d1", itemId: RUG, scale: 5 }),
      stored({ uid: "d2", itemId: RUG, scale: 0.2, x: 60 }),
      stored({ uid: "d3", itemId: RING, scale: 0.3, x: 80 }),
      stored({ uid: "d4", itemId: RUG, scale: 1.25, x: 100 }),
      stored({ uid: "d5", itemId: MAP, x: 110, y: 40 }),
    );
    const out = items(reconcileHome(save));
    expect(out.map((p) => p.scale)).toEqual([SCALE[1], SCALE[0], 0.75, 1.25, undefined]);
    expect("scale" in out[4]!).toBe(false);
  });

  it("держатель с грузом после сверки стоит прямо (старый наклон выпрямляется), груз остаётся", () => {
    const save = withItems(
      stored({ uid: "d1", itemId: "decor_wooden_spool", mode: "stand", angle: 350 }),
      stored({ uid: "d2", itemId: "sand_dollar", mode: "lay", on: { kind: "item", uid: "d1" }, x: 1, y: 1 }),
    );
    const out = items(reconcileHome(save));
    expect(out).toHaveLength(2);
    expect(out[0]!.angle).toBe(0);
    expect(out[1]).toMatchObject({ uid: "d2", on: { kind: "item", uid: "d1" } });
  });

  it("вещь пола в откушенной зоне подтягивается к её краю вместе со слоем, остальное не трогается", () => {
    const depth = placeDepth(HOME);
    const save = withItems(
      stored({ uid: "d1", itemId: CARD, mode: "lay", x: 20, y: 55, z: 60 }),
      stored({ uid: "d2", itemId: CARD, mode: "lay", x: 40, y: 10, z: 10 }),
    );
    const out = items(reconcileHome(save));
    expect(out[0]!.y).toBeLessThanOrEqual(depth);
    expect(out[0]!.y).toBeGreaterThan(depth - 0.2);
    expect(out[0]!.z - out[0]!.y).toBeCloseTo(5, 1);
    expect(out[1]).toMatchObject({ y: 10, z: 10 });
  });

  it("лишний угол сводится к 0..359 в любом режиме", () => {
    const save = withItems(
      stored({ uid: "d1", itemId: CARD, mode: "stand", angle: 75 }),
      stored({ uid: "d2", itemId: CARD, mode: "hang", on: { kind: "wall" }, angle: 400, x: 30, y: 30 }),
    );
    const out = items(reconcileHome(save));
    expect(out[0]!.angle).toBe(75);
    expect(out[1]!.angle).toBe(40);
  });

  it("сверка идемпотентна и ничего не меняет в порядочной расстановке", () => {
    const start = place(place(player({ [RUG]: 1, [CARD]: 1 }), RUG, floor(10, 10, 33, { scale: 1.4, lit: false })), CARD, wall(20, 30, 200));
    expect(reconcileHome(start)).toEqual(start);
    const once = reconcileHome(withItems(stored({ uid: "d1", itemId: RUG, scale: 9 })));
    expect(reconcileHome(once)).toEqual(once);
  });
});
