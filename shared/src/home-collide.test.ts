import { describe, expect, it } from "vitest";
import { getItem } from "./data";
import type { Placement } from "./home";
import { FOOTPRINT, floorObstacles, floorPath, hitAt, nearestFree, obstacleOf, segmentClear, slideStep, type FloorBody, type FloorBounds, type FloorObstacle } from "./home-collide";

const body: FloorBody = { half: 4, depth: 4 };
const bounds: FloorBounds = { x0: 5, x1: 115, y0: 3, y1: 60 };

function place(itemId: string, x: number, y: number, extra: Partial<Placement> = {}): Placement {
  return { uid: `u_${itemId}_${x}_${y}`, itemId, mode: "stand", on: { kind: "floor" }, x, y, angle: 0, flip: false, z: y, ...extra };
}

const box = (uid: string, x0: number, x1: number, y0: number, y1: number): FloorObstacle => ({ uid, x0, x1, y0, y1 });

describe("основание вещи", () => {
  it("стоящая на полу вещь — препятствие от переднего края назад к стене", () => {
    const o = obstacleOf(place("decor_anchor", 50, 30), 20)!;
    expect(o.x1 - o.x0).toBeCloseTo(20 * FOOTPRINT.widthShare);
    expect(o.y1).toBe(30);
    expect(o.y0).toBeLessThan(30);
  });

  it("глубина мебели — по её площадке, с размером вещи", () => {
    const table = getItem("decor_driftwood_table");
    const o = obstacleOf(place("decor_driftwood_table", 50, 30, { scale: 1.5 }), 30)!;
    expect(o.y1 - o.y0).toBeCloseTo(table.surface![1] * 1.5);
  });

  it("лежачие, висящие, на полке и мелкие вещи не мешают", () => {
    expect(obstacleOf(place("decor_anchor", 50, 30, { mode: "lay" }), 20)).toBeNull();
    expect(obstacleOf(place("decor_anchor", 50, 30, { on: { kind: "wall" }, mode: "hang" }), 20)).toBeNull();
    expect(obstacleOf(place("decor_anchor", 50, 30, { on: { kind: "shelf", shelf: 0 } }), 20)).toBeNull();
    expect(obstacleOf(place("glass_marble", 50, 30), 1.6)).toBeNull();
  });

  it("без ширины картинки — по длинной стороне вещи", () => {
    const o = obstacleOf(place("decor_anchor", 50, 30))!;
    expect(o.x1 - o.x0).toBeCloseTo(getItem("decor_anchor").cm * FOOTPRINT.widthShare);
  });

  it("вещи могут перекрываться: препятствия просто складываются", () => {
    const items = [place("decor_anchor", 50, 30), place("decor_bottle_lamp", 55, 32)];
    expect(floorObstacles(items, () => 20)).toHaveLength(2);
  });
});

describe("джойстик: краб упирается и скользит", () => {
  const wall = [box("w", 40, 60, 20, 30)];

  it("в свободном месте шаг проходит целиком", () => {
    expect(slideStep(wall, body, bounds, { x: 10, y: 40 }, { x: 15, y: 42 })).toEqual({ x: 15, y: 42 });
  });

  it("лоб в лоб — краб останавливается у края вещи", () => {
    const to = slideStep(wall, body, bounds, { x: 30, y: 25 }, { x: 45, y: 25 });
    expect(to.x).toBeLessThanOrEqual(40 - body.half);
    expect(to.x).toBeGreaterThan(30);
    expect(hitAt(wall, body, to)).toBeNull();
  });

  it("наискосок — скользит вдоль вещи по свободной оси", () => {
    const to = slideStep(wall, body, bounds, { x: 30, y: 25 }, { x: 40, y: 28 });
    expect(to).toEqual({ x: 30, y: 28 });
  });

  it("большим шагом сквозь тонкую вещь не проскочить", () => {
    const thin = [box("t", 50, 51, 0, 60)];
    const to = slideStep(thin, body, bounds, { x: 40, y: 30 }, { x: 70, y: 30 });
    expect(to.x).toBeLessThan(50);
  });

  it("из вещи, в которой краб уже стоит, он выходит", () => {
    const to = slideStep(wall, body, bounds, { x: 50, y: 25 }, { x: 50, y: 40 });
    expect(to).toEqual({ x: 50, y: 40 });
  });

  it("пол ограничивает шаг", () => {
    expect(slideStep([], body, bounds, { x: 10, y: 10 }, { x: -20, y: 100 })).toEqual({ x: bounds.x0, y: bounds.y1 });
  });
});

describe("тап: краб обходит вещи", () => {
  const isClear = (obs: FloorObstacle[], from: { x: number; y: number }, path: { x: number; y: number }[]) => {
    let a = from;
    for (const b of path) {
      if (!segmentClear(obs, body, a, b)) return false;
      a = b;
    }
    return true;
  };

  it("по прямой, если ничего не мешает", () => {
    expect(floorPath([], body, bounds, { x: 10, y: 40 }, { x: 100, y: 50 })).toEqual([{ x: 100, y: 50 }]);
  });

  it("за вещь — в обход, ни один отрезок её не задевает", () => {
    const table = [box("t", 40, 80, 15, 45)];
    const from = { x: 20, y: 30 }, to = { x: 100, y: 30 };
    const path = floorPath(table, body, bounds, from, to);
    expect(path.length).toBeGreaterThan(1);
    expect(path[path.length - 1]).toEqual(to);
    expect(isClear(table, from, path)).toBe(true);
  });

  it("цель внутри вещи — к ближайшему свободному месту рядом", () => {
    const table = [box("t", 40, 80, 15, 45)];
    const path = floorPath(table, body, bounds, { x: 20, y: 30 }, { x: 60, y: 30 });
    const end = path[path.length - 1]!;
    expect(hitAt(table, body, end)).toBeNull();
    expect(Math.hypot(end.x - 60, end.y - 30)).toBeLessThan(30);
  });

  it("к вещи из ignore идёт вплотную", () => {
    const bed = [box("bed", 40, 80, 15, 45)];
    expect(floorPath(bed, body, bounds, { x: 20, y: 50 }, { x: 60, y: 45 }, new Set(["bed"]))).toEqual([{ x: 60, y: 45 }]);
  });

  it("за стеной из вещей во всю ширину — только до неё", () => {
    const fence = [box("f1", 0, 60, 25, 30), box("f2", 55, 120, 25, 30)];
    const from = { x: 50, y: 55 };
    const path = floorPath(fence, body, bounds, from, { x: 50, y: 5 });
    const end = path[path.length - 1]!;
    expect(end.y).toBeGreaterThanOrEqual(30);
    expect(isClear(fence, from, path)).toBe(true);
  });

  it("большой пол считается быстро", () => {
    const big: FloorBounds = { x0: 0, x1: 200, y0: 0, y1: 110 };
    const many = Array.from({ length: 40 }, (_, i) => box(`b${i}`, (i % 10) * 20 + 3, (i % 10) * 20 + 12, Math.floor(i / 10) * 25 + 5, Math.floor(i / 10) * 25 + 15));
    const t0 = performance.now();
    floorPath(many, body, big, { x: 1, y: 108 }, { x: 199, y: 1 });
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe("свободное место рядом", () => {
  it("свободная точка — она же, занятая — ближайшая свободная", () => {
    const table = [box("t", 40, 80, 15, 45)];
    expect(nearestFree(table, body, bounds, { x: 20, y: 30 })).toEqual({ x: 20, y: 30 });
    const q = nearestFree(table, body, bounds, { x: 42, y: 30 });
    expect(hitAt(table, body, q)).toBeNull();
    expect(Math.abs(q.x - 42)).toBeLessThanOrEqual(8);
  });
});
