import { ApiPaths, type ApiErrorBody, type StateResponse } from "@scrab/shared/api";
import { progressionData } from "@scrab/shared/data";
import { START_HOME_ID, type DecorTarget, type HomeOp } from "@scrab/shared/home";
import type { SaveData } from "@scrab/shared/save";
import { describe, expect, it } from "vitest";
import { arrangeHome, arrangeHomeOps, newPlayer } from "./commands";
import { T0, testServer } from "./testing";

const RUG = "decor_sail_rug";
const CARD = "decor_postcard";
const LAMP = "fallen_star";

const floor = (x: number, y: number, angle = 0, extra: Partial<DecorTarget> = {}): DecorTarget => ({ mode: "lay", on: { kind: "floor" }, x, y, angle, flip: false, ...extra });
const wall = (x: number, y: number, angle = 0, extra: Partial<DecorTarget> = {}): DecorTarget => ({ mode: "hang", on: { kind: "wall" }, x, y, angle, flip: false, ...extra });

const player = (items: Record<string, number>): SaveData => ({
  ...newPlayer(T0, "UTC"),
  storage: Object.entries(items).map(([itemId, count]) => ({ itemId, count })),
});
const layoutOf = (save: SaveData) => save.home.layouts[START_HOME_ID]?.items ?? [];

const draft: HomeOp[] = [
  { op: "place", itemId: RUG, target: floor(10, 10) },
  { op: "place", itemId: LAMP, target: wall(20, 30, -10) },
  { op: "move", uid: "d1", target: floor(40, 20, 90, { scale: 1.2 }) },
  { op: "move", uid: "d2", target: wall(25, 35, 200, { scale: 0.8, lit: false }) },
  { op: "place", itemId: CARD, target: floor(5, 5) },
  { op: "remove", uid: "d3" },
];

describe("arrangeHomeOps (команда)", () => {
  it("весь черновик применяется целиком, склад и дом согласованы", () => {
    const r = arrangeHomeOps(player({ [RUG]: 1, [CARD]: 1, [LAMP]: 1 }), { ops: draft });
    if (!r.ok) throw new Error(r.error);
    expect(r.save.storage).toEqual([{ itemId: CARD, count: 1 }]);
    const items = layoutOf(r.save);
    expect(items.map((p) => p.uid)).toEqual(["d1", "d2"]);
    expect(items[0]).toMatchObject({ itemId: RUG, mode: "lay", x: 40, y: 20, angle: 90, scale: 1.2 });
    expect(items[1]).toMatchObject({ itemId: LAMP, mode: "hang", x: 25, y: 35, angle: 200, scale: 0.8, lit: false });
    expect(r.save.home.seq).toBe(3);
  });

  it("плохой ход в середине: отказ, сохранение не изменилось", () => {
    const save = player({ [RUG]: 1, [CARD]: 1 });
    const before = structuredClone(save);
    const ops: HomeOp[] = [
      { op: "place", itemId: RUG, target: floor(10, 10) },
      { op: "place", itemId: CARD, target: wall(20, 30) },
      { op: "move", uid: "d9", target: floor(1, 1) },
      { op: "remove", uid: "d1" },
    ];
    expect(arrangeHomeOps(save, { ops })).toEqual({ ok: false, error: "bad_request" });
    expect(save).toEqual(before);
    expect(arrangeHomeOps(save, { ops: [ops[0]!, ops[0]!] })).toEqual({ ok: false, error: "not_enough" });
    expect(arrangeHomeOps(save, { ops: [ops[0]!, { op: "place", itemId: CARD, target: floor(500, 0) }] })).toEqual({ ok: false, error: "no_room" });
    expect(save).toEqual(before);
  });

  it("пустой черновик ничего не меняет", () => {
    const save = player({ [RUG]: 1 });
    expect(arrangeHomeOps(save, { ops: [] })).toEqual({ ok: true, save });
  });

  it("на вылазке дом не трогаем", () => {
    const save = { ...player({ [RUG]: 1 }), sortie: { id: "s", zoneId: "z" } as SaveData["sortie"] };
    expect(arrangeHomeOps(save, { ops: [{ op: "place", itemId: RUG, target: floor(1, 1) }] })).toEqual({ ok: false, error: "sortie_active" });
  });

  it("больше home_edit.max_ops ходов не принимается", () => {
    const max = progressionData.home_edit.max_ops;
    const placed = arrangeHomeOps(player({ [RUG]: 1 }), { ops: [{ op: "place", itemId: RUG, target: floor(1, 1) }] });
    if (!placed.ok) throw new Error(placed.error);
    const move = (i: number): HomeOp => ({ op: "move", uid: "d1", target: floor(1 + (i % 10), 1) });
    expect(arrangeHomeOps(placed.save, { ops: Array.from({ length: max }, (_, i) => move(i)) }).ok).toBe(true);
    expect(arrangeHomeOps(placed.save, { ops: Array.from({ length: max + 1 }, (_, i) => move(i)) })).toEqual({ ok: false, error: "bad_request" });
  });

  it("прежняя arrangeHome по одному ходу идёт той же логикой (размер и свет тоже)", () => {
    const r1 = arrangeHome(player({ [LAMP]: 1 }), { op: "place", itemId: LAMP, target: wall(10, 20, -10, { scale: 5, lit: false }) });
    if (!r1.ok) throw new Error(r1.error);
    expect(layoutOf(r1.save)[0]).toMatchObject({ angle: 350, scale: progressionData.home_edit.scale[1], lit: false });
  });

  it("приметы в ходе place чистятся, как у одиночной команды", () => {
    const SHELL = "scallop_shell";
    const blue = { tone: 120, size: "large" };
    const green = { tone: 640, size: "small" };
    const save: SaveData = { ...newPlayer(T0, "UTC"), storage: [{ itemId: SHELL, count: 1, traits: green }, { itemId: SHELL, count: 1, traits: blue }] };
    const r = arrangeHomeOps(save, { ops: [{ op: "place", itemId: SHELL, target: floor(5, 5), traits: { ...blue, junk: 1 } as never }] });
    if (!r.ok) throw new Error(r.error);
    expect(layoutOf(r.save)[0]!.traits).toEqual(blue);
    expect(r.save.storage).toEqual([{ itemId: SHELL, count: 1, traits: green }]);
  });
});

describe("/home/arrange по HTTP", () => {
  it("черновик целиком отвечает состоянием; отказ ничего не меняет", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    await d.patch((s) => ({ ...s, storage: [{ itemId: RUG, count: 1 }, { itemId: CARD, count: 1 }, { itemId: LAMP, count: 1 }] }));

    const ok = await d.call<StateResponse>(ApiPaths.homeArrange, { ops: draft });
    expect(ok.status).toBe(200);
    expect(layoutOf(ok.json.save).map((p) => p.uid)).toEqual(["d1", "d2"]);
    expect(layoutOf(ok.json.save)[1]).toMatchObject({ scale: 0.8, lit: false, angle: 200 });
    expect(ok.json.save.storage).toEqual([{ itemId: CARD, count: 1 }]);
    const saved = await d.save();
    expect(layoutOf(saved)).toEqual(layoutOf(ok.json.save));

    const bad = await d.call<ApiErrorBody>(ApiPaths.homeArrange, {
      ops: [{ op: "place", itemId: CARD, target: floor(60, 20) }, { op: "move", uid: "d1", target: floor(70, 20) }, { op: "remove", uid: "d77" }],
    });
    expect(bad).toEqual({ status: 400, json: { error: "bad_request" } });
    expect(await d.save()).toEqual(saved);
    const poor = await d.call<ApiErrorBody>(ApiPaths.homeArrange, { ops: [{ op: "place", itemId: CARD, target: floor(60, 20) }, { op: "place", itemId: CARD, target: floor(61, 20) }] });
    expect(poor).toEqual({ status: 409, json: { error: "not_enough" } });
    expect(await d.save()).toEqual(saved);
  });

  it("мусор в теле и слишком длинный черновик: 400", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    const place = { op: "place", itemId: RUG, target: floor(1, 1) };
    const bodies = [
      {},
      { ops: "x" },
      { ops: [{ op: "teleport" }] },
      { ops: [{ ...place, target: { ...floor(1, 1), scale: "2" } }] },
      { ops: [{ ...place, target: { ...floor(1, 1), lit: 1 } }] },
      { ops: [{ ...place, target: { ...floor(1, 1), scale: 1000 } }] },
    ];
    for (const body of bodies) expect((await d.call<ApiErrorBody>(ApiPaths.homeArrange, body)).status).toBe(400);
    const tooMany = Array.from({ length: progressionData.home_edit.max_ops + 1 }, () => place);
    expect((await d.call<ApiErrorBody>(ApiPaths.homeArrange, { ops: tooMany })).status).toBe(400);
  });

  it("на вылазке 409 sortie_active, без токена 401", async () => {
    const { device } = testServer();
    const d = device();
    expect((await device().call(ApiPaths.homeArrange, { ops: [] })).status).toBe(401);
    await d.guest();
    await d.patch((s) => ({ ...s, storage: [{ itemId: RUG, count: 1 }], sortie: { id: "s", zoneId: "z" } as SaveData["sortie"] }));
    const r = await d.call<ApiErrorBody>(ApiPaths.homeArrange, { ops: [{ op: "place", itemId: RUG, target: floor(1, 1) }] });
    expect(r.json).toEqual({ error: "sortie_active" });
  });
});
