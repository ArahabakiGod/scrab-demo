import type { HomeSpace, LabPose } from "./home-space";

export interface WalkPoint {
  x: number;
  z: number;
}
const NAV_STEP = 2;
const SEGMENT_STEP = 0.7;

export function walkPath(
  space: HomeSpace,
  layout: LabPose[],
  from: WalkPoint,
  to: WalkPoint,
  radius: number,
  height: number,
): WalkPoint[] {
  const clear = (p: WalkPoint) =>
    space.canWalk(layout, p.x, p.z, radius, height);
  const line = (a: WalkPoint, b: WalkPoint) => {
    const n = Math.max(
      1,
      Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / SEGMENT_STEP),
    );
    for (let i = 1; i <= n; i++)
      if (
        !clear({
          x: a.x + ((b.x - a.x) * i) / n,
          z: a.z + ((b.z - a.z) * i) / n,
        })
      )
        return false;
    return true;
  };
  if (!clear(from) || !clear(to)) return [];
  if (line(from, to)) return [to];
  const { width, depth } = space.data.room;
  const cols = Math.ceil(width / NAV_STEP),
    rows = Math.ceil(depth / NAV_STEP);
  const point = (key: number): WalkPoint => ({
    x: -width / 2 + ((key % cols) + 0.5) * NAV_STEP,
    z: -depth / 2 + (Math.floor(key / cols) + 0.5) * NAV_STEP,
  });
  const keyOf = (p: WalkPoint) =>
    Math.floor((p.z + depth / 2) / NAV_STEP) * cols +
    Math.floor((p.x + width / 2) / NAV_STEP);
  const usable = new Map<number, boolean>();
  const free = (key: number) => {
    if (!usable.has(key)) usable.set(key, clear(point(key)));
    return usable.get(key)!;
  };
  const start = keyOf(from),
    goal = keyOf(to);
  if (
    !free(start) ||
    !free(goal) ||
    !line(from, point(start)) ||
    !line(point(goal), to)
  )
    return [];
  const open = new Set([start]),
    cost = new Map([[start, 0]]),
    parent = new Map<number, number>();
  const distance = (a: WalkPoint, b: WalkPoint) =>
    Math.hypot(a.x - b.x, a.z - b.z);
  while (open.size) {
    let current = -1,
      best = Infinity;
    for (const key of open) {
      const f = cost.get(key)! + distance(point(key), to);
      if (f < best) {
        best = f;
        current = key;
      }
    }
    if (current === goal) {
      const path: WalkPoint[] = [to];
      for (
        let key: number | undefined = goal;
        key !== undefined;
        key = parent.get(key)
      )
        path.unshift(point(key));
      const smooth: WalkPoint[] = [];
      let anchor = from;
      for (let i = 0; i < path.length;) {
        let j = path.length - 1;
        while (j > i && !line(anchor, path[j]!)) j--;
        smooth.push(path[j]!);
        anchor = path[j]!;
        i = j + 1;
      }
      return smooth;
    }
    open.delete(current);
    const cx = current % cols,
      cz = Math.floor(current / cols);
    for (const [dx, dz] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ]) {
      const x = cx + dx!,
        z = cz + dz!;
      if (x < 0 || z < 0 || x >= cols || z >= rows) continue;
      const next = z * cols + x;
      if (!free(next) || !line(point(current), point(next))) continue;
      const g = cost.get(current)! + Math.hypot(dx!, dz!) * NAV_STEP;
      if (g >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, g);
      parent.set(next, current);
      open.add(next);
    }
  }
  return [];
}
