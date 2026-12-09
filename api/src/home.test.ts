import { ApiPaths, type ApiErrorBody, type StateResponse } from "@scrab/shared/api";
import { START_HOME_ID } from "@scrab/shared/home";
import type { SaveData } from "@scrab/shared/save";
import { describe, expect, it } from "vitest";
import { arrangeHome, newPlayer, sellToMerchant } from "./commands";
import { T0, testServer } from "./testing";

const RUG = "decor_sail_rug";
const CARD = "decor_postcard";

const floor = (x: number, y: number, angle = 0) => ({ mode: "lay" as const, on: { kind: "floor" as const }, x, y, angle, flip: false });
const wall = (x: number, y: number) => ({ mode: "hang" as const, on: { kind: "wall" as const }, x, y, angle: 0, flip: false });

function player(items: Record<string, number>): SaveData {
  return { ...newPlayer(T0, "UTC"), storage: Object.entries(items).map(([itemId, count]) => ({ itemId, count })) };
}

describe("расстановка дома (команда)", () => {
  it("ставит, переставляет и убирает; склад и дом согласованы", () => {
    const r1 = arrangeHome(player({ [RUG]: 1, [CARD]: 1 }), { op: "place", itemId: RUG, target: floor(1, 1, 0) });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.save.storage).toEqual([{ itemId: CARD, count: 1 }]);
    const r2 = arrangeHome(r1.save, { op: "place", itemId: CARD, target: wall(10, 20) });
    if (!r2.ok) throw new Error(r2.error);
    const layout = r2.save.home.layouts[START_HOME_ID]!;
    expect(layout.items.map((p) => p.mode)).toEqual(["lay", "hang"]);
    const r3 = arrangeHome(r2.save, { op: "move", uid: "d1", target: floor(33.3, 12.5, 90) });
    if (!r3.ok) throw new Error(r3.error);
    expect(r3.save.home.layouts[START_HOME_ID]!.items[0]).toMatchObject(floor(33.3, 12.5, 90));
    const r4 = arrangeHome(r3.save, { op: "remove", uid: "d1" });
    if (!r4.ok) throw new Error(r4.error);
    expect(r4.save.storage).toEqual([{ itemId: RUG, count: 1 }]);
  });

  it("на вылазке дом не трогаем", () => {
    const save = { ...player({ [RUG]: 1 }), sortie: { id: "s", zoneId: "z" } as SaveData["sortie"] };
    expect(arrangeHome(save, { op: "place", itemId: RUG, target: floor(0, 0, 0) })).toEqual({ ok: false, error: "sortie_active" });
  });

  it("отказы сервера: нет на складе, за полом, неверная цель, снаряжение", () => {
    const save = player({ [RUG]: 1, upg_pickaxe: 1 });
    expect(arrangeHome(save, { op: "place", itemId: CARD, target: wall(10, 20) })).toEqual({ ok: false, error: "not_enough" });
    expect(arrangeHome(save, { op: "place", itemId: RUG, target: floor(121, 0, 0) })).toEqual({ ok: false, error: "no_room" });
    expect(arrangeHome(save, { op: "place", itemId: "upg_pickaxe", target: floor(10, 10, 0) })).toEqual({ ok: false, error: "bad_request" });
    expect(arrangeHome(save, { op: "place", itemId: RUG, target: wall(10, 20) })).toEqual({ ok: false, error: "bad_request" });
    expect(arrangeHome(save, { op: "remove", uid: "d1" })).toEqual({ ok: false, error: "bad_request" });
  });

  it("расставленный декор нельзя продать торговцу: со склада он ушёл в дом", () => {
    const placed = arrangeHome(player({ [RUG]: 1 }), { op: "place", itemId: RUG, target: floor(0, 0, 0) });
    if (!placed.ok) throw new Error(placed.error);
    expect(sellToMerchant(placed.save, T0, "turtle", RUG, 1)).toEqual({ ok: false, error: "not_enough" });
    const back = arrangeHome(placed.save, { op: "remove", uid: "d1" });
    if (!back.ok) throw new Error(back.error);
    expect(sellToMerchant(back.save, T0, "turtle", RUG, 1).ok).toBe(true);
  });
});

describe("расстановка дома по HTTP", () => {
  it("проходит через маршрут, мусор в теле отклоняется", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    await d.patch((s) => ({ ...s, storage: [{ itemId: RUG, count: 1 }] }));

    const ok = await d.call<StateResponse>(ApiPaths.homeDecor, { op: "place", itemId: RUG, target: floor(2, 2, 0) });
    expect(ok.status).toBe(200);
    expect(ok.json.save.storage).toEqual([]);
    expect(ok.json.save.home.layouts[START_HOME_ID]!.items).toEqual([{ uid: "d1", itemId: RUG, mode: "lay", on: { kind: "floor" }, x: 2, y: 2, angle: 0, flip: false, z: 2 }]);
    expect((await d.save()).home.seq).toBe(1);

    const busy = await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "place", itemId: RUG, target: floor(2, 2, 0) });
    expect(busy).toEqual({ status: 409, json: { error: "not_enough" } });
    const bad = await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "place", itemId: RUG, target: { ...floor(0, 0), x: "1.5" } });
    expect(bad.status).toBe(400);
    const bad2 = await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "teleport" });
    expect(bad2.status).toBe(400);
    expect((await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "place", itemId: RUG, target: { ...floor(1, 1), on: { kind: "ceiling" } } })).status).toBe(400);
    expect((await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "place", itemId: RUG, target: { ...floor(1, 1), mode: "fly" } })).status).toBe(400);

    await d.patch((s) => ({ ...s, storage: [{ itemId: RUG, count: 1 }] }));
    const outside = await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "place", itemId: RUG, target: floor(3, 250, 0) });
    expect(outside).toEqual({ status: 409, json: { error: "no_room" } });

    const removed = await d.call<StateResponse>(ApiPaths.homeDecor, { op: "remove", uid: "d1" });
    expect(removed.json.save.storage).toEqual([{ itemId: RUG, count: 2 }]);
  });

  it("приметы: ставится штука с нужными приметами, мусор в приметах отклоняется, при уборке приметы возвращаются", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    const SHELL = "scallop_shell";
    const blue = { tone: 120, size: "large" };
    const green = { tone: 640, size: "small" };
    await d.patch((s) => ({ ...s, storage: [{ itemId: SHELL, count: 1, traits: green }, { itemId: SHELL, count: 1, traits: blue }] }));
    const target = floor(5, 5, 0);

    const placed = await d.call<StateResponse>(ApiPaths.homeDecor, { op: "place", itemId: SHELL, target, traits: blue });
    expect(placed.status).toBe(200);
    expect(placed.json.save.home.layouts[START_HOME_ID]!.items[0]!.traits).toEqual(blue);
    expect(placed.json.save.storage).toEqual([{ itemId: SHELL, count: 1, traits: green }]);
    expect(await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "place", itemId: SHELL, target, traits: blue })).toEqual({ status: 409, json: { error: "not_enough" } });
    expect((await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "place", itemId: SHELL, target, traits: { tone: "5" } })).status).toBe(400);
    expect((await d.call<ApiErrorBody>(ApiPaths.homeDecor, { op: "place", itemId: SHELL, target, traits: { glow: "x" } })).status).toBe(400);

    const removed = await d.call<StateResponse>(ApiPaths.homeDecor, { op: "remove", uid: "d1" });
    expect(removed.json.save.storage).toEqual([
      { itemId: SHELL, count: 1, traits: green },
      { itemId: SHELL, count: 1, traits: blue },
    ]);
    expect((await d.save()).storage).toEqual(removed.json.save.storage);
  });

  it("вещь, которая по нынешним данным в доме не ставится, при заходе возвращается на склад", async () => {
    const { device } = testServer();
    const d = device();
    await d.guest();
    const nail = { uid: "d1", itemId: "rusty_nail", mode: "lay" as const, on: { kind: "floor" as const }, x: 10, y: 10, angle: 0, flip: false, z: 10 };
    await d.patch((s) => ({ ...s, home: { seq: 1, layouts: { [START_HOME_ID]: { items: [nail] } } } }));
    const r = await d.call<StateResponse>(ApiPaths.state);
    expect(r.json.save.home.layouts[START_HOME_ID]!.items).toEqual([]);
    expect(r.json.save.storage).toEqual([{ itemId: "rusty_nail", count: 1 }]);
  });

  it("без токена нельзя", async () => {
    const { device } = testServer();
    const r = await device().call(ApiPaths.homeDecor, { op: "remove", uid: "d1" });
    expect(r.status).toBe(401);
  });
});
