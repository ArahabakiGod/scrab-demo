import {
  homeLabData as defaultData,
  type HomeLabData,
  type LabItem,
  type LabMode,
  type LabPose,
  type LabSurface,
  type Vec3,
} from "./data";
export type { LabItem, LabMode, LabPose, LabSurface, Vec3 };

const CONTACT_EPS = 0.025;
const RAD = Math.PI / 180;
type Axes = [Vec3, Vec3, Vec3];
export interface WorldPose {
  position: Vec3;
  yaw: number;
  roll: number;
}
interface Box {
  center: Vec3;
  half: Vec3;
  axes: Axes;
}
export type SpaceError = "outside" | "collision" | "unsupported";
export type SpaceResult = { ok: true } | { ok: false; error: SpaceError };

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit: Axes = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
function axes(yaw: number, roll = 0): Axes {
  if (roll) {
    const c = Math.cos(roll * RAD),
      s = Math.sin(roll * RAD);
    return [
      [c, s, 0],
      [-s, c, 0],
      [0, 0, 1],
    ];
  }
  const c = Math.cos(yaw * RAD),
    s = Math.sin(yaw * RAD);
  return [
    [c, 0, -s],
    [0, 1, 0],
    [s, 0, c],
  ];
}
function transform(p: Vec3, a: Axes): Vec3 {
  return [0, 1, 2].map(
    (i) => a[0][i]! * p[0] + a[1][i]! * p[1] + a[2][i]! * p[2],
  ) as Vec3;
}

export function createHomeSpace(data: HomeLabData = defaultData) {
  const shelves = data.shelves ?? [data.shelf];
  const isShelf = (s: LabSurface) => s === "shelf" || s.startsWith("shelf:");
  const shelfFor = (s: LabSurface) =>
    shelves[s === "shelf" ? 0 : Number(s.slice(6))];
  const shelfBoxes = (): Box[] =>
    shelves.map((s) => ({
      center: [s.x, s.y - 1.1, s.z],
      half: [s.width / 2, 1.1, s.depth / 2],
      axes: unit,
    }));

  function initialHomeLab(): LabPose[] {
    return data.initial.map((p) => ({ ...p }));
  }
  function worldPose(p: LabPose, layout: LabPose[]): WorldPose {
    if (p.surface === "wall")
      return {
        position: [p.x, p.z, -data.room.depth / 2],
        yaw: 0,
        roll: p.angle,
      };
    if (isShelf(p.surface)) {
      const shelf = shelfFor(p.surface)!;
      return {
        position: [shelf.x + p.x, shelf.y, shelf.z + p.z],
        yaw: p.angle,
        roll: 0,
      };
    }
    if (p.surface === "table") {
      const host = layout.find((q) => q.id === "table")!;
      const at = transform(
        [p.x, data.items.table.top!.height, p.z],
        axes(host.angle),
      );
      return {
        position: add([host.x, 0, host.z], at),
        yaw: p.angle + host.angle,
        roll: 0,
      };
    }
    return { position: [p.x, 0, p.z], yaw: p.angle, roll: 0 };
  }

  function surfacePoint(
    surface: LabSurface,
    at: Vec3,
    layout: LabPose[],
  ): { x: number; z: number } {
    if (surface === "wall") return { x: at[0], z: at[1] };
    if (isShelf(surface)) {
      const shelf = shelfFor(surface)!;
      return { x: at[0] - shelf.x, z: at[2] - shelf.z };
    }
    if (surface === "table") {
      const table = layout.find((p) => p.id === "table")!;
      const local = transform(
        sub(at, [table.x, 0, table.z]),
        axes(-table.angle),
      );
      return { x: local[0], z: local[2] };
    }
    return { x: at[0], z: at[2] };
  }

  function surfaceHeight(surface: LabSurface): number {
    return surface === "table"
      ? data.items.table.top!.height
      : isShelf(surface)
        ? shelfFor(surface)!.y
        : 0;
  }

  function availableSurfaces(id: LabItem, mode: LabMode): LabSurface[] {
    return data.items[id].surfaces
      .flatMap((s): LabSurface[] =>
        s === "shelf"
          ? shelves.map((_, i): LabSurface =>
              i === 0 ? "shelf" : `shelf:${i}`,
            )
          : [s],
      )
      .filter((s) => (mode === "hang" ? s === "wall" : s !== "wall"));
  }

  function footprint(p: LabPose): [number, number] {
    const [w, d] = data.items[p.id].support[p.mode]!;
    const c = Math.abs(Math.cos(p.angle * RAD)),
      s = Math.abs(Math.sin(p.angle * RAD));
    return [(w * c + d * s) / 2, (w * s + d * c) / 2];
  }
  function onSupport(p: LabPose): boolean {
    const [hw, hd] = footprint(p);
    if (p.surface === "wall")
      return (
        Math.abs(p.x) + hw <= data.room.width / 2 + CONTACT_EPS &&
        p.z - hd >= 0 &&
        p.z + hd <= data.room.height
      );
    const size =
      p.surface === "table"
        ? data.items.table.top!
        : isShelf(p.surface)
          ? shelfFor(p.surface)!
          : data.room;
    return (
      Math.abs(p.x) + hw <= size.width / 2 + CONTACT_EPS &&
      Math.abs(p.z) + hd <= size.depth / 2 + CONTACT_EPS
    );
  }
  function boxes(p: LabPose, layout: LabPose[]): Box[] {
    const w = worldPose(p, layout),
      a = axes(w.yaw, w.roll);
    return (data.items[p.id].bodies[p.mode] ?? []).map((b) => ({
      center: add(w.position, transform(b.center, a)),
      half: b.size.map((n) => n / 2) as Vec3,
      axes: a,
    }));
  }
  function overlap(a: Box, b: Box): boolean {
    const delta = sub(a.center, b.center);
    const directions = [
      ...a.axes,
      ...b.axes,
      ...a.axes.flatMap((x) => b.axes.map((y) => cross(x, y))),
    ];
    for (const v of directions) {
      const length = Math.sqrt(dot(v, v));
      if (length < 1e-8) continue;
      const n = v.map((x) => x / length) as Vec3;
      const radius = (box: Box) =>
        box.axes.reduce(
          (sum, axis, i) => sum + Math.abs(dot(axis, n)) * box.half[i]!,
          0,
        );
      if (Math.abs(dot(delta, n)) >= radius(a) + radius(b) - CONTACT_EPS)
        return false;
    }
    return true;
  }
  function insideRoom(b: Box): boolean {
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        for (const z of [-1, 1]) {
          const p = add(
            b.center,
            transform([x * b.half[0], y * b.half[1], z * b.half[2]], b.axes),
          );
          if (
            Math.abs(p[0]) > data.room.width / 2 + CONTACT_EPS ||
            Math.abs(p[2]) > data.room.depth / 2 + CONTACT_EPS ||
            p[1] < -CONTACT_EPS ||
            p[1] > data.room.height + CONTACT_EPS
          )
            return false;
        }
    return true;
  }

  function validateHomeLab(layout: LabPose[]): SpaceResult {
    if (
      layout.length !== Object.keys(data.items).length ||
      new Set(layout.map((p) => p.id)).size !== layout.length
    )
      return { ok: false, error: "unsupported" };
    for (const p of layout) {
      const def = data.items[p.id];
      if (
        !def ||
        ![p.x, p.z, p.angle].every(Number.isFinite) ||
        !def.modes.includes(p.mode) ||
        !availableSurfaces(p.id, p.mode).includes(p.surface) ||
        (p.mode === "hang" && Math.abs(p.angle) > 30)
      )
        return { ok: false, error: "unsupported" };
      if (!onSupport(p)) return { ok: false, error: "outside" };
    }
    const bodies = layout.map((p) => boxes(p, layout));
    const shelfBodies = shelfBoxes();
    for (let i = 0; i < bodies.length; i++)
      for (const a of bodies[i]!) {
        if (!insideRoom(a)) return { ok: false, error: "outside" };
        if (shelfBodies.some((shelf) => overlap(a, shelf)))
          return { ok: false, error: "collision" };
        for (let j = i + 1; j < bodies.length; j++)
          if (bodies[j]!.some((b) => overlap(a, b)))
            return { ok: false, error: "collision" };
      }
    return { ok: true };
  }

  function replacePose(layout: LabPose[], pose: LabPose): LabPose[] {
    return layout.map((p) => (p.id === pose.id ? { ...pose } : p));
  }

  function switchLabSurface(
    layout: LabPose[],
    id: LabItem,
    surface: LabSurface,
    mode?: LabMode,
  ): LabPose[] | null {
    const p = layout.find((q) => q.id === id)!;
    const nextMode =
      mode ??
      (surface === "wall" ? "hang" : p.mode === "hang" ? "stand" : p.mode);
    if (!availableSurfaces(id, nextMode).includes(surface)) return null;
    const local = surfacePoint(surface, worldPose(p, layout).position, layout);
    const angle = nextMode === "hang" ? 0 : p.angle;
    const center = {
      x: 0,
      z: surface === "wall" ? data.room.height * 0.65 : 0,
    };
    const candidates = [local, center];
    for (const r of [5, 10, 15, 20, 25])
      for (let i = 0; i < 12; i++)
        candidates.push({
          x: Math.cos((i * Math.PI) / 6) * r,
          z: center.z + Math.sin((i * Math.PI) / 6) * r,
        });
    for (const pos of candidates) {
      const next = replacePose(layout, {
        ...p,
        ...pos,
        surface,
        mode: nextMode,
        angle,
      });
      if (validateHomeLab(next).ok) return next;
    }
    return null;
  }

  function canWalk(
    layout: LabPose[],
    x: number,
    z: number,
    radius: number,
    height: number,
  ): boolean {
    if (
      ![x, z, radius, height].every(Number.isFinite) ||
      radius <= 0 ||
      height <= 0
    )
      return false;
    const body: Box = {
      center: [x, height / 2, z],
      half: [radius, height / 2, radius],
      axes: unit,
    };
    return (
      insideRoom(body) &&
      !shelfBoxes().some((s) => overlap(body, s)) &&
      !layout.some((p) => boxes(p, layout).some((b) => overlap(body, b)))
    );
  }
  return {
    data,
    shelves,
    shelfFor,
    initialHomeLab,
    worldPose,
    surfacePoint,
    surfaceHeight,
    availableSurfaces,
    validateHomeLab,
    replacePose,
    switchLabSurface,
    canWalk,
  };
}

export type HomeSpace = ReturnType<typeof createHomeSpace>;
export const {
  initialHomeLab,
  worldPose,
  surfacePoint,
  surfaceHeight,
  availableSurfaces,
  validateHomeLab,
  replacePose,
  switchLabSurface,
} = createHomeSpace();
