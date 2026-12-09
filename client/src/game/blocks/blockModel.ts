import type { SiteLayout, SiteState } from "@scrab/shared/digsite";
import { isCellActive, tileState } from "@scrab/shared/digsite";

export const BLOCK_VIEW = { elevation: 60, yaw: 15, layer: 0.5, cell: 120, margin: 14 };

export const RIM_GROUND = "sand";

export interface Column {
  cell: number;
  x: number;
  y: number;
  height: number;
  strata: string[];
  rim: boolean;
  deck?: boolean;
}

export interface BlockModel {
  w: number;
  h: number;
  k: number;
  ring: number;
  rows: Column[][];
  byCell: Map<number, Column>;
  at(x: number, y: number): Column | undefined;
}

export function buildModel(layout: SiteLayout, site: SiteState): BlockModel {
  const { w, h, layers: k } = layout;
  const grid = new Map<string, Column>();
  const byCell = new Map<number, Column>();
  const ring = 1;
  const rows: Column[][] = [];
  for (let y = -ring; y < h + ring; y++) {
    const row: Column[] = [];
    for (let x = -ring; x < w + ring; x++) {
      const inside = x >= 0 && y >= 0 && x < w && y < h;
      const cell = inside ? y * w + x : -1;
      let col: Column | null = null;
      if (inside && isCellActive(layout, cell)) {
        col = { cell, x, y, height: k - tileState(layout, site, cell).cleared, strata: layout.cells[cell]!.ground, rim: false };
        byCell.set(cell, col);
      } else if (inside && layout.deck?.[cell] === 1) {
        col = { cell: -1, x, y, height: k, strata: new Array<string>(k).fill("planks"), rim: true, deck: true };
      } else {
        col = { cell: -1, x, y, height: k, strata: new Array<string>(k).fill(RIM_GROUND), rim: true };
      }
      if (col) {
        row.push(col);
        grid.set(`${x},${y}`, col);
      }
    }
    rows.push(row);
  }
  return { w, h, k, ring, rows, byCell, at: (x, y) => grid.get(`${x},${y}`) };
}

export type Pt = [number, number];

export interface Projection {
  C: number;
  top: number;
  front: number;
  layer: number;
  sides: boolean;
  width: number;
  height: number;
  pt(x: number, y: number, z: number): Pt;
}

export function projection(model: BlockModel, view = BLOCK_VIEW): Projection {
  const C = view.cell;
  const el = (view.elevation * Math.PI) / 180;
  const yaw = (view.yaw * Math.PI) / 180;
  const sa = Math.sin(el);
  const ca = Math.cos(el);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const k = model.k;
  const lh = view.layer;
  const raw = (x: number, y: number, z: number): Pt => [C * (x * cy - y * sy), C * ((x * sy + y * cy) * sa + (k - z) * lh * ca)];
  const r = model.ring;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const x of [-r, model.w + r]) for (const y of [-r, model.h + r]) for (const z of [0, k]) {
    const [px, py] = raw(x, y, z);
    x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
  }
  const ox = view.margin - x0;
  const oy = view.margin - y0;
  return {
    C, top: C * sa, front: C * ca * lh, layer: lh, sides: sy > 0.01,
    width: Math.ceil(x1 - x0 + 2 * view.margin),
    height: Math.ceil(y1 - y0 + 2 * view.margin),
    pt: (x, y, z) => {
      const [px, py] = raw(x, y, z);
      return [Math.round(ox + px), Math.round(oy + py)];
    },
  };
}

export function frontFoot(model: BlockModel, col: Column): number {
  const s = model.at(col.x, col.y + 1);
  return s ? Math.min(s.height, col.height) : col.height;
}

export function sideFoot(model: BlockModel, col: Column, p: Projection): number {
  if (!p.sides) return col.height;
  const e = model.at(col.x + 1, col.y);
  return e ? Math.min(e.height, col.height) : col.height;
}

export function apronDepth(model: BlockModel, p: Projection): number {
  return Math.min(model.k + 1.5, 1.5 + (model.k * p.front) / p.top);
}

export function topQuad(model: BlockModel, p: Projection, col: Column): Pt[] {
  const ext = col.rim && !model.at(col.x, col.y + 1) ? apronDepth(model, p) : 1;
  const { x, y, height: H } = col;
  return [p.pt(x, y, H), p.pt(x + 1, y, H), p.pt(x + 1, y + ext, H), p.pt(x, y + ext, H)];
}

export function faceQuads(model: BlockModel, p: Projection, col: Column) {
  const { x, y, height: H } = col;
  const top: Pt[] = [p.pt(x, y, H), p.pt(x + 1, y, H), p.pt(x + 1, y + 1, H), p.pt(x, y + 1, H)];
  const ff = frontFoot(model, col);
  const front: Pt[] | null = ff < H ? [p.pt(x, y + 1, H), p.pt(x + 1, y + 1, H), p.pt(x + 1, y + 1, ff), p.pt(x, y + 1, ff)] : null;
  const sf = sideFoot(model, col, p);
  const side: Pt[] | null = sf < H ? [p.pt(x + 1, y + 1, H), p.pt(x + 1, y, H), p.pt(x + 1, y, sf), p.pt(x + 1, y + 1, sf)] : null;
  return { top, front, side };
}

export function inQuad(q: Pt[], px: number, py: number): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i]!;
    const [bx, by] = q[(i + 1) % 4]!;
    const c = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (c === 0) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return sign !== 0;
}

export interface Hit {
  col: Column;
  face: "top" | "front" | "side";
}

export function hitTest(model: BlockModel, p: Projection, px: number, py: number): Hit | null {
  for (let r = model.rows.length - 1; r >= 0; r--) {
    const row = model.rows[r]!;
    for (let i = row.length - 1; i >= 0; i--) {
      const col = row[i]!;
      const q = faceQuads(model, p, col);
      if (q.side && inQuad(q.side, px, py)) return { col, face: "side" };
      if (q.front && inQuad(q.front, px, py)) return { col, face: "front" };
      if (inQuad(q.top, px, py)) return { col, face: "top" };
    }
  }
  return null;
}
