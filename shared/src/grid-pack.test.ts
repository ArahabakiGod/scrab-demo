import { describe, expect, it } from "vitest";
import {
  addToStacks, autoPack, canPlace, createGrid, findFit, freeCells, parseShape, place, placementAt,
  nextRotation, rotateCells, shapeCells, uniqueRotations, type ItemInfoOf,
} from "./grid-pack";

const ITEMS: Record<string, { shape: string[]; stack: number; value: number }> = {
  pebble: { shape: ["#"], stack: 5, value: 1 },
  stick: { shape: ["###"], stack: 1, value: 10 },
  box: { shape: ["##", "##"], stack: 1, value: 50 },
  corner: { shape: ["##", "#."], stack: 1, value: 30 },
  gem: { shape: ["#"], stack: 1, value: 500 },
};
const info: ItemInfoOf = (id) => {
  const it = ITEMS[id];
  if (!it) throw new Error(id);
  return it;
};
let n = 0;
const uid = () => `u${++n}`;

describe("фигуры", () => {
  it("парсит фигуру с пустыми клетками", () => {
    expect(parseShape(["##", "#."])).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }]);
  });

  it("поворачивает полоску 3x1 в 1x3", () => {
    expect(shapeCells(["###"], 1)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }]);
  });

  it("два поворота на 180° возвращают исходную фигуру", () => {
    const base = shapeCells(["##", "#."], 0);
    expect(rotateCells(shapeCells(["##", "#."], 2), 2)).toEqual(base);
    expect(uniqueRotations(["##", "#."])).toHaveLength(4);
  });

  it("считает уникальные повороты", () => {
    expect(uniqueRotations(["#"])).toEqual([0]);
    expect(uniqueRotations(["##", "##"])).toEqual([0]);
    expect(uniqueRotations(["###"])).toEqual([0, 1]);
  });

  it("следующий поворот пропускает совпадающие фигуры", () => {
    expect(nextRotation(["###"], 0)).toBe(1);
    expect(nextRotation(["###"], 1)).toBe(0);
    expect(nextRotation(["###"], 2)).toBe(1);
    expect(nextRotation(["##", "#."], 3)).toBe(0);
  });

  it("у симметричной фигуры вращать нечего", () => {
    expect(nextRotation(["#"], 0)).toBe(0);
    expect(nextRotation(["##", "##"], 2)).toBe(2);
  });
});

describe("размещение", () => {
  it("кладёт предмет и запрещает пересечение", () => {
    let g = createGrid("bag", 3, 3);
    g = place(g, { uid: "a", itemId: "stick", count: 1, x: 0, y: 0, rot: 0 }, info);
    expect(canPlace(g, "box", 0, 0, 0, info)).toBe(false);
    expect(canPlace(g, "box", 0, 1, 0, info)).toBe(true);
    expect(placementAt(g, 2, 0, info)?.uid).toBe("a");
    expect(freeCells(g, info)).toBe(6);
  });

  it("не выпускает за границы", () => {
    const g = createGrid("claw", 2, 1);
    expect(canPlace(g, "stick", 0, 0, 0, info)).toBe(false);
    expect(canPlace(g, "pebble", 1, 0, 0, info)).toBe(true);
    expect(canPlace(g, "pebble", 2, 0, 0, info)).toBe(false);
  });

  it("повёрнутая полоска влезает вертикально", () => {
    const g = createGrid("tall", 1, 3);
    expect(canPlace(g, "stick", 0, 0, 0, info)).toBe(false);
    expect(canPlace(g, "stick", 0, 0, 1, info)).toBe(true);
  });

  it("перемещение того же предмета не конфликтует с самим собой", () => {
    let g = createGrid("bag", 3, 3);
    g = place(g, { uid: "a", itemId: "box", count: 1, x: 0, y: 0, rot: 0 }, info);
    g = place(g, { uid: "a", itemId: "box", count: 1, x: 1, y: 0, rot: 0 }, info);
    expect(g.placements).toHaveLength(1);
    expect(g.placements[0]!.x).toBe(1);
  });

  it("уголок оставляет дырку, куда влезает камешек", () => {
    let g = createGrid("bag", 2, 2);
    g = place(g, { uid: "c", itemId: "corner", count: 1, x: 0, y: 0, rot: 0 }, info);
    expect(findFit(g, "pebble", info)).toEqual({ x: 1, y: 1, rot: 0 });
  });

  it("не даёт превысить размер стопки", () => {
    const g = createGrid("bag", 3, 3);
    expect(() => place(g, { uid: "p", itemId: "pebble", count: 6, x: 0, y: 0, rot: 0 }, info)).toThrow();
  });
});

describe("стопки", () => {
  it("досыпает в существующую стопку до лимита", () => {
    let g = createGrid("bag", 3, 3);
    g = place(g, { uid: "p", itemId: "pebble", count: 3, x: 0, y: 0, rot: 0 }, info);
    const r = addToStacks(g, "pebble", 4, info);
    expect(r.grid.placements[0]!.count).toBe(5);
    expect(r.rest).toBe(2);
  });
});

describe("автоукладка", () => {
  it("кладёт самое ценное первым, остальное — в leftover", () => {
    const claws = [createGrid("clawL", 2, 1), createGrid("clawR", 2, 1)];
    const bag = createGrid("bag", 2, 2);
    const res = autoPack(
      [...claws, bag],
      [
        { uid: "s", itemId: "stick", count: 1 },
        { uid: "b", itemId: "box", count: 1 },
        { uid: "g", itemId: "gem", count: 1 },
        { uid: "p", itemId: "pebble", count: 7 },
      ],
      info,
      uid,
    );
    expect(res.leftover.map((p) => p.itemId)).toContain("stick");
    const all = res.grids.flatMap((g) => g.placements);
    expect(all.some((p) => p.itemId === "gem")).toBe(true);
    expect(all.some((p) => p.itemId === "box")).toBe(true);
    const pebbles = all.filter((p) => p.itemId === "pebble").reduce((s, p) => s + p.count, 0);
    const leftPebbles = res.leftover.find((p) => p.itemId === "pebble")?.count ?? 0;
    expect(pebbles + leftPebbles).toBe(7);
  });

  it("сначала досыпает в имеющиеся стопки", () => {
    let bag = createGrid("bag", 1, 1);
    bag = place(bag, { uid: "p", itemId: "pebble", count: 2, x: 0, y: 0, rot: 0 }, info);
    const res = autoPack([bag], [{ uid: "x", itemId: "pebble", count: 3 }], info, uid);
    expect(res.leftover).toEqual([]);
    expect(res.grids[0]!.placements[0]!.count).toBe(5);
  });
});
