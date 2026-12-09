// Tile backpack: item shapes, rotation, placement in grids and auto-packing. Pure logic, all functions immutable.

export interface Cell {
  x: number;
  y: number;
}

export type Rotation = 0 | 1 | 2 | 3;

export interface Placement {
  uid: string;
  itemId: string;
  count: number;
  x: number;
  y: number;
  rot: Rotation;
}

export interface Grid {
  id: string;
  w: number;
  h: number;
  placements: Placement[];
}

export interface PackItemInfo {
  shape: string[];
  stack: number;
  value: number;
}

export type ItemInfoOf = (itemId: string) => PackItemInfo;

export interface Piece {
  uid: string;
  itemId: string;
  count: number;
}


export function parseShape(shape: readonly string[]): Cell[] {
  const cells: Cell[] = [];
  shape.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === "#") cells.push({ x, y });
  });
  if (cells.length === 0) throw new Error(`Empty shape: ${JSON.stringify(shape)}`);
  return cells;
}

function normalize(cells: Cell[]): Cell[] {
  const minX = Math.min(...cells.map((c) => c.x));
  const minY = Math.min(...cells.map((c) => c.y));
  return cells
    .map((c) => ({ x: c.x - minX, y: c.y - minY }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

export function rotateCells(cells: readonly Cell[], rot: Rotation): Cell[] {
  let out = cells.map((c) => ({ ...c }));
  for (let i = 0; i < rot; i++) out = out.map((c) => ({ x: -c.y, y: c.x }));
  return normalize(out);
}

export function shapeCells(shape: readonly string[], rot: Rotation = 0): Cell[] {
  return rotateCells(parseShape(shape), rot);
}

export function cellsSize(cells: readonly Cell[]): { w: number; h: number } {
  return {
    w: Math.max(...cells.map((c) => c.x)) + 1,
    h: Math.max(...cells.map((c) => c.y)) + 1,
  };
}

export function uniqueRotations(shape: readonly string[]): Rotation[] {
  const seen = new Set<string>();
  const out: Rotation[] = [];
  for (const rot of [0, 1, 2, 3] as Rotation[]) {
    const key = JSON.stringify(shapeCells(shape, rot));
    if (!seen.has(key)) {
      seen.add(key);
      out.push(rot);
    }
  }
  return out;
}

export function nextRotation(shape: readonly string[], rot: Rotation): Rotation {
  const key = (r: Rotation) => JSON.stringify(shapeCells(shape, r));
  const cur = key(rot);
  for (let i = 1; i <= 3; i++) {
    const next = ((rot + i) % 4) as Rotation;
    if (key(next) === cur) continue;
    return ([0, 1, 2, 3] as Rotation[]).find((r) => key(r) === key(next)) ?? next;
  }
  return rot;
}


export function createGrid(id: string, w: number, h: number): Grid {
  return { id, w, h, placements: [] };
}

export function placementCells(p: Placement, info: ItemInfoOf): Cell[] {
  return shapeCells(info(p.itemId).shape, p.rot).map((c) => ({ x: c.x + p.x, y: c.y + p.y }));
}

export function occupancy(grid: Grid, info: ItemInfoOf, ignoreUid?: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const p of grid.placements) {
    if (p.uid === ignoreUid) continue;
    for (const c of placementCells(p, info)) map.set(`${c.x},${c.y}`, p.uid);
  }
  return map;
}

export function canPlace(
  grid: Grid,
  itemId: string,
  x: number,
  y: number,
  rot: Rotation,
  info: ItemInfoOf,
  ignoreUid?: string,
): boolean {
  const occ = occupancy(grid, info, ignoreUid);
  return shapeCells(info(itemId).shape, rot).every((c) => {
    const cx = c.x + x, cy = c.y + y;
    return cx >= 0 && cy >= 0 && cx < grid.w && cy < grid.h && !occ.has(`${cx},${cy}`);
  });
}

export function place(grid: Grid, p: Placement, info: ItemInfoOf): Grid {
  if (p.count < 1 || p.count > info(p.itemId).stack) throw new Error(`Bad stack count ${p.count} for ${p.itemId}`);
  if (!canPlace(grid, p.itemId, p.x, p.y, p.rot, info, p.uid)) {
    throw new Error(`Cannot place ${p.itemId} at ${p.x},${p.y} rot ${p.rot} in ${grid.id}`);
  }
  return { ...grid, placements: [...grid.placements.filter((q) => q.uid !== p.uid), p] };
}

export function removePlacement(grid: Grid, uid: string): Grid {
  return { ...grid, placements: grid.placements.filter((p) => p.uid !== uid) };
}

export function placementAt(grid: Grid, x: number, y: number, info: ItemInfoOf): Placement | undefined {
  const uid = occupancy(grid, info).get(`${x},${y}`);
  return uid ? grid.placements.find((p) => p.uid === uid) : undefined;
}

export function findFit(grid: Grid, itemId: string, info: ItemInfoOf): { x: number; y: number; rot: Rotation } | null {
  for (const rot of uniqueRotations(info(itemId).shape)) {
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        if (canPlace(grid, itemId, x, y, rot, info)) return { x, y, rot };
      }
    }
  }
  return null;
}

export function addToStacks(grid: Grid, itemId: string, count: number, info: ItemInfoOf): { grid: Grid; rest: number } {
  const max = info(itemId).stack;
  let rest = count;
  const placements = grid.placements.map((p) => {
    if (rest === 0 || p.itemId !== itemId || p.count >= max) return p;
    const add = Math.min(rest, max - p.count);
    rest -= add;
    return { ...p, count: p.count + add };
  });
  return { grid: { ...grid, placements }, rest };
}


export interface AutoPackResult {
  grids: Grid[];
  leftover: Piece[];
}

export function autoPack(grids: Grid[], pieces: Piece[], info: ItemInfoOf, makeUid: () => string): AutoPackResult {
  let current = grids.slice();
  const leftover: Piece[] = [];

  const sorted = pieces.slice().sort((a, b) => {
    const ia = info(a.itemId), ib = info(b.itemId);
    const va = ia.value * a.count, vb = ib.value * b.count;
    if (vb !== va) return vb - va;
    return parseShape(ib.shape).length - parseShape(ia.shape).length;
  });

  for (const piece of sorted) {
    let rest = piece.count;
    const { stack } = info(piece.itemId);

    if (stack > 1) {
      current = current.map((g) => {
        if (rest === 0) return g;
        const r = addToStacks(g, piece.itemId, rest, info);
        rest = r.rest;
        return r.grid;
      });
    }

    while (rest > 0) {
      let placed = false;
      for (let i = 0; i < current.length && !placed; i++) {
        const g = current[i]!;
        const fit = findFit(g, piece.itemId, info);
        if (!fit) continue;
        const count = Math.min(rest, stack);
        current[i] = place(g, { uid: makeUid(), itemId: piece.itemId, count, ...fit }, info);
        rest -= count;
        placed = true;
      }
      if (!placed) break;
    }

    if (rest > 0) leftover.push({ ...piece, count: rest });
  }

  return { grids: current, leftover };
}

export function freeCells(grid: Grid, info: ItemInfoOf): number {
  return grid.w * grid.h - occupancy(grid, info).size;
}
