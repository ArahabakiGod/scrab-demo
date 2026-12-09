import { describe, expect, it } from "vitest";
import { postcardData } from "./data";
import { applyHomeOps, dropPhoto, layoutOf, START_HOME_ID, type DecorTarget, type HomeOp } from "./home";
import { createNewSave, type SaveData } from "./save";

const HOME = START_HOME_ID;
const floor = (x: number, y: number): DecorTarget => ({ mode: "lay", on: { kind: "floor" }, x, y, angle: 0, flip: false });
const wall = (x: number, y: number): DecorTarget => ({ mode: "hang", on: { kind: "wall" }, x, y, angle: 0, flip: false });

function room(): SaveData {
  const save: SaveData = {
    ...createNewSave(1, "UTC"),
    storage: [
      { itemId: "decor_sail_rug", count: 1 },
      { itemId: "decor_postcard", count: 1 },
      { itemId: "decor_picture_frame", count: 1 },
    ],
    photos: ["p1"],
  };
  const r = applyHomeOps(save, HOME, [
    { op: "place", itemId: "decor_sail_rug", target: floor(40, 20) },
    { op: "place", itemId: "decor_postcard", target: wall(40, 40) },
    { op: "place", itemId: "decor_picture_frame", target: wall(70, 40) },
  ]);
  if (!r.ok) throw new Error(`отказ ${r.error}`);
  return r.save;
}
const run = (save: SaveData, ops: HomeOp[]) => applyHomeOps(save, HOME, ops);
const items = (save: SaveData) => layoutOf(save, HOME).items;

describe("группы (GDD 7.3.4)", () => {
  it("связывает вещи и снимает группу; группа едет с вещью при перестановке", () => {
    const r = run(room(), [{ op: "group", uids: ["d1", "d2"], group: "g1" }]);
    if (!r.ok) throw new Error(r.error);
    expect(items(r.save).filter((p) => p.group === "g1").map((p) => p.uid)).toEqual(["d1", "d2"]);
    const moved = run(r.save, [{ op: "move", uid: "d1", target: floor(50, 30) }]);
    if (!moved.ok) throw new Error(moved.error);
    expect(items(moved.save).find((p) => p.uid === "d1")?.group).toBe("g1");
    const off = run(r.save, [{ op: "group", uids: ["d1", "d2"], group: null }]);
    if (!off.ok) throw new Error(off.error);
    expect(items(off.save).some((p) => p.group)).toBe(false);
  });

  it("одна вещь, повтор uid, неизвестный uid и плохой id группы — отказ", () => {
    const save = room();
    expect(run(save, [{ op: "group", uids: ["d1"], group: "g1" }]).ok).toBe(false);
    expect(run(save, [{ op: "group", uids: ["d1", "d1"], group: "g1" }]).ok).toBe(false);
    expect(run(save, [{ op: "group", uids: ["d1", "d9"], group: "g1" }]).ok).toBe(false);
    expect(run(save, [{ op: "group", uids: ["d1", "d2"], group: "Плохой id" }]).ok).toBe(false);
  });

  it("сдвиг группы: пол по ширине и глубине, стена по ширине и высоте; не помещается одна — не двигается никто", () => {
    const save = room();
    const r = run(save, [{ op: "shift", uids: ["d1", "d2"], dx: 5, dd: 4, dh: -3 }]);
    if (!r.ok) throw new Error(r.error);
    const [rug, card] = items(r.save);
    expect([rug!.x, rug!.y]).toEqual([45, 24]);
    expect([card!.x, card!.y]).toEqual([45, 37]);
    expect(run(save, [{ op: "shift", uids: ["d1", "d2"], dx: 0, dd: 0, dh: 100 }]).ok).toBe(false);
  });
});

describe("надпись на открытке (GDD 7.3.6)", () => {
  const line = postcardData.phrases[0]!.id;
  const stamp = postcardData.stamps[0]!.id;

  it("пишется у открытки, стирается null и пустой надписью", () => {
    const r = run(room(), [{ op: "note", uid: "d2", note: { lines: [line], stamps: [stamp] } }]);
    if (!r.ok) throw new Error(r.error);
    expect(items(r.save)[1]!.note).toEqual({ lines: [line], stamps: [stamp] });
    const off = run(r.save, [{ op: "note", uid: "d2", note: { lines: [], stamps: [] } }]);
    if (!off.ok) throw new Error(off.error);
    expect(items(off.save)[1]!.note).toBeUndefined();
  });

  it("не у открытки, чужие фразы и лишние строки — отказ", () => {
    const save = room();
    expect(run(save, [{ op: "note", uid: "d1", note: { lines: [line], stamps: [] } }]).ok).toBe(false);
    expect(run(save, [{ op: "note", uid: "d2", note: { lines: ["free text"], stamps: [] } }]).ok).toBe(false);
    expect(run(save, [{ op: "note", uid: "d2", note: { lines: [line, line, line, line], stamps: [] } }]).ok).toBe(false);
  });
});

describe("сдвиг группы с держателем", () => {
  it("вещи на банке остаются на ней с прежним положением, а банка и коврик едут", () => {
    const save: SaveData = {
      ...createNewSave(1, "UTC"),
      storage: [
        { itemId: "decor_aquarium_jar", count: 1 },
        { itemId: "scallop_shell", count: 2 },
        { itemId: "decor_sail_rug", count: 1 },
      ],
    };
    const placed = run(save, [
      { op: "place", itemId: "decor_aquarium_jar", target: { mode: "stand", on: { kind: "floor" }, x: 50, y: 20, angle: 0, flip: false } },
      { op: "place", itemId: "scallop_shell", target: { mode: "lay", on: { kind: "item", uid: "d1" }, x: -3, y: 0, angle: 0, flip: false } },
      { op: "place", itemId: "scallop_shell", target: { mode: "lay", on: { kind: "item", uid: "d1" }, x: 3, y: 0, angle: 0, flip: false } },
      { op: "place", itemId: "decor_sail_rug", target: floor(90, 25) },
      { op: "group", uids: ["d1", "d4"], group: "g1" },
    ]);
    if (!placed.ok) throw new Error(placed.error);
    const moved = run(placed.save, [{ op: "shift", uids: ["d1", "d4"], dx: 6, dd: 3, dh: 0 }]);
    if (!moved.ok) throw new Error(moved.error);
    const by = (uid: string) => items(moved.save).find((p) => p.uid === uid)!;
    const was = (uid: string) => items(placed.save).find((p) => p.uid === uid)!;
    expect(by("d1").x).toBeCloseTo(was("d1").x + 6);
    expect(by("d4").x).toBeCloseTo(was("d4").x + 6);
    for (const uid of ["d2", "d3"]) {
      expect(by(uid).on).toEqual({ kind: "item", uid: "d1" });
      expect(by(uid).x).toBe(was(uid).x);
      expect(by(uid).y).toBe(was(uid).y);
    }
  });
});

describe("снимок в рамке (GDD 7.3.6)", () => {
  it("вставляется только свой снимок и только в рамку; удаление из альбома освобождает рамку", () => {
    const save = room();
    expect(run(save, [{ op: "photo", uid: "d3", photo: "p9" }]).ok).toBe(false);
    expect(run(save, [{ op: "photo", uid: "d2", photo: "p1" }]).ok).toBe(false);
    const r = run(save, [{ op: "photo", uid: "d3", photo: "p1" }]);
    if (!r.ok) throw new Error(r.error);
    expect(items(r.save)[2]!.photo).toBe("p1");
    const dropped = dropPhoto(r.save, "p1");
    expect(items(dropped)[2]!.photo).toBeUndefined();
    expect(dropped.photos).toEqual([]);
  });
});
