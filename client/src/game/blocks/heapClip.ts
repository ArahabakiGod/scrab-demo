import type { BlockModel, Column, Projection, Pt } from "./blockModel";

export const HEAP_CLIP = { backHeight: 0.9 };
const EPSILON = 1e-7;

interface Rect { x: number; y: number; w: number; h: number }

const cross = ([ax, ay]: Pt, [bx, by]: Pt, [x, y]: Pt) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);

function cut(poly: Pt[], a: Pt, b: Pt, inside: Pt): Pt[] {
  const sign = Math.sign(cross(a, b, inside));
  const distance = (p: Pt) => cross(a, b, p) * sign;
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i]!;
    const v = poly[(i + 1) % poly.length]!;
    const du = distance(u), dv = distance(v);
    if (du >= -EPSILON) out.push(u);
    if ((du < -EPSILON) !== (dv < -EPSILON)) {
      const t = du / (du - dv);
      out.push([u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t]);
    }
  }
  return out;
}

function backWall(model: BlockModel, x: number, y: number, dx: number, dy: number, z: number): Column | null {
  for (let col = model.at(x + dx, y + dy); col; col = model.at(col.x + dx, col.y + dy)) {
    if (col.height > z) return col;
  }
  return null;
}

export function heapCellClip(model: BlockModel, p: Projection, col: Column, z: number, rect: Rect): Pt[] {
  const { x, y } = col;
  let poly: Pt[] = [[rect.x, rect.y], [rect.x + rect.w, rect.y], [rect.x + rect.w, rect.y + rect.h], [rect.x, rect.y + rect.h]];
  const south = model.at(x, y + 1)?.height ?? z;
  const east = model.at(x + 1, y)?.height ?? z;
  poly = cut(poly, p.pt(x, y + 1, south), p.pt(x + 1, y + 1, south), p.pt(x + 0.5, y + 0.5, south));
  poly = cut(poly, p.pt(x + 1, y, east), p.pt(x + 1, y + 1, east), p.pt(x + 0.5, y + 0.5, east));
  const north = backWall(model, x, y, 0, -1, z);
  if (north) {
    const h = z + (north.height - z) * HEAP_CLIP.backHeight;
    poly = cut(poly, p.pt(x, north.y + 1, h), p.pt(x + 1, north.y + 1, h), p.pt(x + 0.5, north.y + 1.5, h));
  }
  const west = backWall(model, x, y, -1, 0, z);
  if (west) {
    const h = z + (west.height - z) * HEAP_CLIP.backHeight;
    poly = cut(poly, p.pt(west.x + 1, y, h), p.pt(west.x + 1, y + 1, h), p.pt(west.x + 1.5, y + 0.5, h));
  }
  return poly;
}

export function inHeapClip(poly: Pt[], px: number, py: number): boolean {
  if (poly.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const c = cross(poly[i]!, poly[(i + 1) % poly.length]!, [px, py]);
    if (Math.abs(c) <= EPSILON) continue;
    if (!sign) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return sign !== 0;
}
