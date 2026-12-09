import { getItem } from "./data";
import type { Placement } from "./home";

export interface FloorObstacle {
  uid: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface FloorBody {
  half: number;
  depth: number;
}

export interface FloorPoint {
  x: number;
  y: number;
}

export interface FloorBounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export const FOOTPRINT = { minCm: 2.5, widthShare: 0.9, depthShare: 0.5, depthMin: 1.5, depthMax: 18 } as const;

const PATH_STEP = 2;
const LINE_STEP = 0.5;

export function obstacleOf(p: Placement, widthCm?: number): FloorObstacle | null {
  if (p.on.kind !== "floor" || p.mode !== "stand") return null;
  const item = getItem(p.itemId);
  if (item.walkable) return null;
  const scale = p.scale ?? 1;
  let w: number, d: number;
  if (item.footprint) {
    [w, d] = [item.footprint[0] * scale, item.footprint[1] * scale];
  } else {
    w = (widthCm ?? item.cm * scale) * FOOTPRINT.widthShare;
    d = item.surface ? item.surface[1] * scale : Math.min(FOOTPRINT.depthMax, Math.max(FOOTPRINT.depthMin, w * FOOTPRINT.depthShare));
  }
  if (!(w >= FOOTPRINT.minCm)) return null;
  return { uid: p.uid, x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - d, y1: p.y };
}

export function floorObstacles(items: readonly Placement[], widthOf: (p: Placement) => number | undefined = () => undefined): FloorObstacle[] {
  const out: FloorObstacle[] = [];
  for (const p of items) {
    const o = obstacleOf(p, widthOf(p));
    if (o) out.push(o);
  }
  return out;
}

export function hits(o: FloorObstacle, body: FloorBody, pt: FloorPoint): boolean {
  return pt.x > o.x0 - body.half && pt.x < o.x1 + body.half && pt.y > o.y0 && pt.y - body.depth < o.y1;
}

export function hitAt(obstacles: readonly FloorObstacle[], body: FloorBody, pt: FloorPoint, ignore?: ReadonlySet<string>): FloorObstacle | null {
  for (const o of obstacles) if (!ignore?.has(o.uid) && hits(o, body, pt)) return o;
  return null;
}

export function stuckIn(obstacles: readonly FloorObstacle[], body: FloorBody, pt: FloorPoint): Set<string> {
  return new Set(obstacles.filter((o) => hits(o, body, pt)).map((o) => o.uid));
}

const clampTo = (b: FloorBounds, pt: FloorPoint): FloorPoint => ({
  x: Math.min(b.x1, Math.max(b.x0, pt.x)),
  y: Math.min(b.y1, Math.max(b.y0, pt.y)),
});

export function slideStep(obstacles: readonly FloorObstacle[], body: FloorBody, bounds: FloorBounds, from: FloorPoint, to: FloorPoint): FloorPoint {
  const target = clampTo(bounds, to);
  const ignore = stuckIn(obstacles, body, from);
  const clear = (a: FloorPoint, b: FloorPoint) => segmentClear(obstacles, body, a, b, ignore);
  if (clear(from, target)) return target;
  const alongX = { x: target.x, y: from.y };
  if (alongX.x !== from.x && clear(from, alongX)) return alongX;
  const alongY = { x: from.x, y: target.y };
  if (alongY.y !== from.y && clear(from, alongY)) return alongY;
  return furthestClear(obstacles, body, from, target, ignore);
}

export function segmentClear(obstacles: readonly FloorObstacle[], body: FloorBody, a: FloorPoint, b: FloorPoint, ignore?: ReadonlySet<string>): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / LINE_STEP));
  for (let i = 1; i <= n; i++) {
    if (hitAt(obstacles, body, { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }, ignore)) return false;
  }
  return true;
}

function furthestClear(obstacles: readonly FloorObstacle[], body: FloorBody, a: FloorPoint, b: FloorPoint, ignore?: ReadonlySet<string>): FloorPoint {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / LINE_STEP));
  let last = a;
  for (let i = 1; i <= n; i++) {
    const pt = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n };
    if (hitAt(obstacles, body, pt, ignore)) break;
    last = pt;
  }
  return last;
}

export function floorPath(
  obstacles: readonly FloorObstacle[],
  body: FloorBody,
  bounds: FloorBounds,
  from: FloorPoint,
  to: FloorPoint,
  ignore: ReadonlySet<string> = new Set(),
): FloorPoint[] {
  const skip = new Set([...ignore, ...stuckIn(obstacles, body, from)]);
  const free = (pt: FloorPoint) => !hitAt(obstacles, body, pt, skip);
  const line = (a: FloorPoint, b: FloorPoint) => segmentClear(obstacles, body, a, b, skip);
  const goal = clampTo(bounds, to);
  if (free(goal) && line(from, goal)) return [goal];

  const cols = Math.max(1, Math.floor((bounds.x1 - bounds.x0) / PATH_STEP) + 1);
  const rows = Math.max(1, Math.floor((bounds.y1 - bounds.y0) / PATH_STEP) + 1);
  const at = (k: number): FloorPoint => ({ x: Math.min(bounds.x1, bounds.x0 + (k % cols) * PATH_STEP), y: Math.min(bounds.y1, bounds.y0 + Math.floor(k / cols) * PATH_STEP) });
  const keyOf = (pt: FloorPoint) =>
    Math.min(rows - 1, Math.max(0, Math.round((pt.y - bounds.y0) / PATH_STEP))) * cols + Math.min(cols - 1, Math.max(0, Math.round((pt.x - bounds.x0) / PATH_STEP)));
  const cache = new Map<number, boolean>();
  const open = (k: number) => {
    let v = cache.get(k);
    if (v === undefined) cache.set(k, (v = free(at(k))));
    return v;
  };

  const start = nearestCell(keyOf(from), cols, rows, (k) => open(k) && line(from, at(k)));
  if (start === null) return [];
  const dist = new Map<number, number>([[start, 0]]);
  const parent = new Map<number, number>();
  const heap = new MinHeap();
  heap.push(start, 0);
  const goalKey = keyOf(goal);
  let best = start;
  let bestD = Math.hypot(at(start).x - goal.x, at(start).y - goal.y);
  const done = new Set<number>();
  while (heap.size) {
    const cur = heap.pop()!;
    if (done.has(cur)) continue;
    done.add(cur);
    const cp = at(cur);
    const dGoal = Math.hypot(cp.x - goal.x, cp.y - goal.y);
    if (dGoal < bestD) [best, bestD] = [cur, dGoal];
    if (cur === goalKey) break;
    const cx = cur % cols, cy = Math.floor(cur / cols);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const nk = ny * cols + nx;
        if (!open(nk)) continue;
        if (dx && dy && (!open(cy * cols + nx) || !open(ny * cols + cx))) continue;
        const nd = dist.get(cur)! + Math.hypot(dx, dy);
        if (nd >= (dist.get(nk) ?? Infinity)) continue;
        dist.set(nk, nd);
        parent.set(nk, cur);
        heap.push(nk, nd);
      }
    }
  }

  const cells: FloorPoint[] = [];
  for (let k: number | undefined = best; k !== undefined; k = parent.get(k)) cells.unshift(at(k));
  const end = free(goal) && line(cells[cells.length - 1]!, goal) ? goal : cells[cells.length - 1]!;
  const raw = [...cells.slice(0, -1), end];
  if (raw.length > 1 && raw[raw.length - 2]!.x === end.x && raw[raw.length - 2]!.y === end.y) raw.pop();
  const out: FloorPoint[] = [];
  let anchor = from;
  for (let i = 0; i < raw.length; ) {
    let j = raw.length - 1;
    while (j > i && !line(anchor, raw[j]!)) j--;
    out.push(raw[j]!);
    anchor = raw[j]!;
    i = j + 1;
  }
  if (out.length === 1 && Math.hypot(out[0]!.x - from.x, out[0]!.y - from.y) < 0.01) return [];
  return out;
}

export function nearestFree(obstacles: readonly FloorObstacle[], body: FloorBody, bounds: FloorBounds, pt: FloorPoint): FloorPoint {
  const p0 = clampTo(bounds, pt);
  if (!hitAt(obstacles, body, p0)) return p0;
  const maxR = Math.ceil(Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0) / PATH_STEP);
  for (let r = 1; r <= maxR; r++) {
    let best: FloorPoint | null = null, bestD = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const q = { x: p0.x + dx * PATH_STEP, y: p0.y + dy * PATH_STEP };
        if (q.x < bounds.x0 || q.x > bounds.x1 || q.y < bounds.y0 || q.y > bounds.y1) continue;
        const d = Math.hypot(dx, dy);
        if (d < bestD && !hitAt(obstacles, body, q)) [best, bestD] = [q, d];
      }
    }
    if (best) return best;
  }
  return p0;
}

class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, val: number) {
    const { keys, vals } = this;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (vals[up]! <= val) break;
      keys[i] = keys[up]!;
      vals[i] = vals[up]!;
      i = up;
    }
    keys[i] = key;
    vals[i] = val;
  }
  pop(): number | undefined {
    const { keys, vals } = this;
    if (keys.length === 0) return undefined;
    const top = keys[0];
    const k = keys.pop()!, v = vals.pop()!;
    if (keys.length > 0) {
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        let mv = v;
        if (l < keys.length && vals[l]! < mv) [m, mv] = [l, vals[l]!];
        if (r < keys.length && vals[r]! < mv) m = r;
        if (m === i) break;
        keys[i] = keys[m]!;
        vals[i] = vals[m]!;
        i = m;
      }
      keys[i] = k;
      vals[i] = v;
    }
    return top;
  }
}

function nearestCell(k: number, cols: number, rows: number, ok: (k: number) => boolean): number | null {
  const kx = k % cols, ky = Math.floor(k / cols);
  const maxR = Math.max(cols, rows);
  for (let r = 0; r <= maxR; r++) {
    let best: number | null = null, bestD = Infinity;
    for (let y = ky - r; y <= ky + r; y++) {
      for (let x = kx - r; x <= kx + r; x++) {
        if (Math.max(Math.abs(x - kx), Math.abs(y - ky)) !== r || x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const c = y * cols + x;
        const d = Math.hypot(x - kx, y - ky);
        if (d < bestD && ok(c)) [best, bestD] = [c, d];
      }
    }
    if (best !== null) return best;
  }
  return null;
}
