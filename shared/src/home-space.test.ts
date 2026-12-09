import { describe, expect, it } from "vitest";
import { getItem, homeLabData as DATA } from "./data";
import {
  initialHomeLab,
  replacePose,
  surfacePoint,
  switchLabSurface,
  validateHomeLab,
  worldPose,
  type LabItem,
  type LabPose,
} from "./home-space";

function change(
  layout: LabPose[],
  id: LabItem,
  patch: Partial<LabPose>,
): LabPose[] {
  return replacePose(layout, { ...layout.find((p) => p.id === id)!, ...patch });
}

describe("проба объёмной расстановки", () => {
  it("начальная композиция допустима, ссылки и геометрия предметов согласованы", () => {
    expect(validateHomeLab(initialHomeLab())).toEqual({ ok: true });
    for (const def of Object.values(DATA.items)) {
      expect(getItem(def.itemId)).toBeDefined();
      for (const mode of def.modes) {
        expect(
          def.support[mode]?.every((n) => Number.isFinite(n) && n > 0),
        ).toBe(true);
        expect(def.bodies[mode]).toBeDefined();
        for (const body of def.bodies[mode]!) {
          expect(body.size.every((n) => Number.isFinite(n) && n > 0)).toBe(
            true,
          );
          expect(body.center.every(Number.isFinite)).toBe(true);
        }
      }
    }
  });

  it("ведёрко проходит между ножками под столешницей, но не сквозь ножку", () => {
    let layout = change(initialHomeLab(), "table", { x: 0, z: -8, angle: 0 });
    layout = change(layout, "bucket", { x: 0, z: -8, angle: 0 });
    expect(validateHomeLab(layout)).toEqual({ ok: true });
    expect(validateHomeLab(change(layout, "bucket", { x: 13, z: -1 }))).toEqual(
      { ok: false, error: "collision" },
    );
  });

  it("стол и коврик могут перекрываться, твёрдые предметы — нет", () => {
    const layout = change(initialHomeLab(), "bucket", {
      surface: "table",
      x: -5,
      z: -2,
      angle: 0,
    });
    expect(validateHomeLab(layout)).toEqual({ ok: false, error: "collision" });
  });

  it("проверяет целую опору у края стола, в том числе при повороте", () => {
    const layout = change(initialHomeLab(), "bottle", {
      mode: "lay",
      x: 14,
      z: 0,
      angle: 0,
    });
    expect(validateHomeLab(layout)).toEqual({ ok: false, error: "outside" });
    expect(
      validateHomeLab(change(layout, "bottle", { x: 10, angle: 40 })),
    ).toEqual({ ok: true });
  });

  it("предмет на повёрнутом столе сохраняет относительные координаты и высоту", () => {
    const layout = change(initialHomeLab(), "table", { x: 0, z: 0, angle: 90 });
    const bottle = layout.find((p) => p.id === "bottle")!;
    const world = worldPose(bottle, layout);
    expect(world.position[0]).toBeCloseTo(-2);
    expect(world.position[1]).toBe(18);
    expect(world.position[2]).toBeCloseTo(5);
    expect(world.yaw).toBe(90);
    const local = surfacePoint("table", world.position, layout);
    expect(local.x).toBeCloseTo(bottle.x);
    expect(local.z).toBeCloseTo(bottle.z);
  });

  it("проверяет вещи на столе при движении самого стола", () => {
    let layout = change(initialHomeLab(), "frame", {
      mode: "stand",
      surface: "table",
      x: -9,
      z: -3,
      angle: 0,
    });
    layout = change(layout, "bottle", { x: 8, z: 2 });
    layout = change(layout, "table", { x: -17, z: -21, angle: 0 });
    expect(validateHomeLab(layout)).toEqual({ ok: false, error: "collision" });
  });

  it("полка действительно держит предмет и мешает проходить сквозь неё", () => {
    const layout = change(initialHomeLab(), "bottle", {
      surface: "shelf",
      x: 0,
      z: 0,
      angle: 0,
    });
    expect(
      worldPose(
        layout.find((p) => p.id === "bottle")!,
        layout,
      ).position[1],
    ).toBe(DATA.shelf.y);
    expect(validateHomeLab(layout)).toEqual({ ok: true });
    expect(
      validateHomeLab(change(layout, "frame", { x: -18, z: 26, angle: 0 })),
    ).toEqual({ ok: false, error: "collision" });
  });

  it("рамку можно повесить, бутылочку — нельзя; при смене поверхности находится допустимое место", () => {
    const layout = initialHomeLab();
    expect(switchLabSurface(layout, "bottle", "wall")).toBeNull();
    const next = switchLabSurface(layout, "frame", "table");
    expect(next).not.toBeNull();
    expect(validateHomeLab(next!)).toEqual({ ok: true });
    expect(next!.find((p) => p.id === "frame")?.mode).toBe("stand");
  });

  it("отклоняет неверный состав, бесконечные координаты и неподходящие позы", () => {
    expect(validateHomeLab(initialHomeLab().slice(1)).ok).toBe(false);
    expect(
      validateHomeLab(change(initialHomeLab(), "bucket", { x: Infinity })).ok,
    ).toBe(false);
    expect(
      validateHomeLab(
        change(initialHomeLab(), "bottle", { mode: "hang", surface: "wall" }),
      ).ok,
    ).toBe(false);
  });
});
