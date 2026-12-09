import { describe, expect, it } from "vitest";
import { progressionData } from "./data";
import { homeLabFor } from "./home-lab";
import { createHomeSpace, type LabPose } from "./home-space";
import { walkPath, type WalkPoint } from "./home-walk";

const home = progressionData.homes.find((h) => h.id === "dune_burrow")!;
const space = createHomeSpace(homeLabFor(home));
const { radius, height } = space.data.walk;
const layout = space.initialHomeLab();
const clear = (p: WalkPoint, poses = layout) =>
  space.canWalk(poses, p.x, p.z, radius, height);

describe("объёмная проба в текущем доме", () => {
  it("использует реальные размеры и полки каждого дома, не меняя самостоятельный макет", () => {
    for (const def of progressionData.homes) {
      const room = createHomeSpace(homeLabFor(def));
      expect(room.data.room).toEqual({
        width: def.floor[0],
        depth: def.floor[1],
        height: def.wall_cm,
      });
      expect(room.shelves).toHaveLength(def.shelves.length);
      expect(room.validateHomeLab(room.initialHomeLab())).toEqual({ ok: true });
      if (!def.shelves.length)
        expect(room.availableSurfaces("bottle", "stand")).toEqual([
          "floor",
          "table",
        ]);
    }
    expect(createHomeSpace().data.room.width).toBe(76);
  });

  it("каждая настоящая полка держит бутылку на своей высоте и ограничивает её краями", () => {
    for (const surface of ["shelf", "shelf:1", "shelf:2"] as const) {
      const next = space.switchLabSurface(layout, "bottle", surface)!;
      expect(next).not.toBeNull();
      expect(space.validateHomeLab(next)).toEqual({ ok: true });
      const bottle = next.find((p) => p.id === "bottle")!;
      expect(space.worldPose(bottle, next).position[1]).toBe(
        space.shelfFor(surface)!.y,
      );
      expect(
        space.validateHomeLab(space.replacePose(next, { ...bottle, z: 10 })).ok,
      ).toBe(false);
    }
    const bottle = layout.find((p) => p.id === "bottle")!;
    expect(
      space.validateHomeLab(
        space.replacePose(layout, { ...bottle, surface: "shelf:99" }),
      ).ok,
    ).toBe(false);
  });

  it("краб проходит под столешницей и по ковру, но не сквозь повёрнутые ножки", () => {
    const table = layout.find((p) => p.id === "table")!;
    expect(clear(table)).toBe(true);
    const leg = space.worldPose(
      { id: "bottle", surface: "table", mode: "stand", x: 13, z: 7, angle: 0 },
      layout,
    ).position;
    expect(clear({ x: leg[0], z: leg[2] })).toBe(false);
    expect(clear({ x: 0, z: 16 })).toBe(true);
    expect(space.canWalk(layout, table.x, table.z, radius, 20)).toBe(false);
  });

  it("низкая полка и все границы комнаты останавливают краба", () => {
    const low = createHomeSpace({
      ...space.data,
      shelves: [{ x: 40, y: 6, z: 0, width: 12, depth: 8 }],
    });
    expect(low.canWalk(layout, 40, 0, radius, height)).toBe(false);
    for (const p of [
      { x: 60, z: 0 },
      { x: -60, z: 0 },
      { x: 0, z: 30 },
      { x: 0, z: -30 },
    ])
      expect(clear(p)).toBe(false);
    expect(clear({ x: NaN, z: 0 })).toBe(false);
  });

  it("маршрут огибает кресло и остаётся свободным на всей длине", () => {
    const from = { x: 20.3, z: 25.1 },
      to = { x: 20.7, z: -15.2 };
    const path = walkPath(space, layout, from, to, radius, height);
    expect(path.length).toBeGreaterThan(1);
    expect(path.at(-1)).toEqual(to);
    let previous = from;
    for (const next of path) {
      const steps = Math.ceil(
        Math.hypot(next.x - previous.x, next.z - previous.z) / 0.2,
      );
      for (let i = 0; i <= steps; i++)
        expect(
          clear({
            x: previous.x + ((next.x - previous.x) * i) / steps,
            z: previous.z + ((next.z - previous.z) * i) / steps,
          }),
        ).toBe(true);
      previous = next;
    }
  });

  it("свободная конечная точка не округляется; путь внутрь мебели или за стену запрещён", () => {
    const from = { x: 40, z: 20 },
      to = { x: 40.37, z: -10.29 };
    expect(walkPath(space, layout, from, to, radius, height)).toEqual([to]);
    expect(
      walkPath(space, layout, from, { x: 20, z: 9 }, radius, height),
    ).toEqual([]);
    expect(
      walkPath(space, layout, from, { x: 80, z: 0 }, radius, height),
    ).toEqual([]);
  });

  it("после перестановки мебели маршрут учитывает новое препятствие", () => {
    const from = { x: 40, z: 20 },
      to = { x: 40, z: -20 };
    const chair = layout.find((p) => p.id === "chair")!;
    const moved: LabPose[] = space.replacePose(layout, {
      ...chair,
      x: 40,
      z: 0,
    });
    expect(walkPath(space, layout, from, to, radius, height)).toEqual([to]);
    expect(
      walkPath(space, moved, from, to, radius, height).length,
    ).toBeGreaterThan(1);
  });
});
