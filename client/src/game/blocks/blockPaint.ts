import { apronDepth, faceQuads, frontFoot, sideFoot, topQuad, type BlockModel, type Column, type Projection, type Pt } from "./blockModel";
import { FLAT_SCALE, flatMaterial } from "../flatGround";
import { CELL_PX } from "../groundField";
import { SOIL } from "../soil";
import type { CrackDecal } from "./crackArt";

export const SHADE = { top: 0.1, side: 0.32, sideStep: 0.11, right: 0.1, warm: [0.8, 1, 1.3] as [number, number, number] };

export const LIP = { width: 0.07, alpha: 0.3 };

export const OUTLINE = {
  color: "59, 36, 24",
  outer: 0.06, crease: 0.06, seam: 0.035, strata: 0.025, grid: 0.016,
  alpha: { outer: 1, crease: 1, seam: 0.75, strata: 0.5, grid: 0.25 },
};


export const CRACK_ZOOM = { value: 1.3 };

const BLEED = 0.8;
const TEX = CELL_PX * FLAT_SCALE;
const FRONT_SHIFT = 3;

type Kind = "outer" | "crease" | "seam" | "strata" | "grid";
const KINDS: Kind[] = ["grid", "strata", "seam", "crease", "outer"];

export interface PaintOverlays {
  crack?(cell: number): CrackDecal | null;
  shine?(cell: number): boolean;
  alpha?(col: Column): number;
  after?(ctx: CanvasRenderingContext2D, col: Column, ink: CanvasRenderingContext2D): void;
  joined?(a: number, b: number): boolean;
  eraseRimTops?: boolean;
}

export class BlockMaterials {
  private readonly cache = new Map<string, HTMLCanvasElement>();
  readonly bandsAt: number;

  constructor(
    private readonly model: BlockModel,
    private readonly seed: string,
    private readonly colorOf: (ground: string) => string,
  ) {
    this.bandsAt = model.rows.length + 1;
  }

  get(ground: string): HTMLCanvasElement {
    let c = this.cache.get(ground);
    if (c) return c;
    const span = Math.max(this.model.rows.length, this.model.rows[0]?.length ?? 0);
    const wc = span + FRONT_SHIFT + 2;
    const hc = this.bandsAt + this.model.k + 2;
    const rgb = flatMaterial(ground, wc * CELL_PX, hc * CELL_PX, this.seed, this.colorOf(ground), FLAT_SCALE);
    const W = wc * TEX;
    const H = hc * TEX;
    const img = new ImageData(W, H);
    for (let i = 0, j = 0; i < W * H; i++, j += 3) {
      img.data[i * 4] = rgb[j]!;
      img.data[i * 4 + 1] = rgb[j + 1]!;
      img.data[i * 4 + 2] = rgb[j + 2]!;
      img.data[i * 4 + 3] = 255;
    }
    c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    c.getContext("2d")!.putImageData(img, 0, 0);
    this.cache.set(ground, c);
    return c;
  }

  warm(ground: string) {
    this.get(ground);
  }

  pending(): string[] {
    const need = new Set<string>(["dug"]);
    for (const row of this.model.rows) for (const col of row) for (const g of col.strata) need.add(g);
    return [...need].filter((g) => !this.cache.has(g));
  }
}

function shadeColor(s: number): string {
  const k = Math.max(0, Math.min(1, 1 - s));
  const [r, g, b] = SHADE.warm.map((w) => Math.round(255 * Math.pow(k, w)));
  return `rgb(${r},${g},${b})`;
}

export function topGround(model: BlockModel, col: Column): string {
  return col.height === 0 ? "dug" : col.strata[model.k - col.height]!;
}

export function quadPath(ctx: CanvasRenderingContext2D, q: Pt[]) {
  ctx.beginPath();
  ctx.moveTo(q[0]![0], q[0]![1]);
  for (let i = 1; i < q.length; i++) ctx.lineTo(q[i]![0], q[i]![1]);
  ctx.closePath();
}

function grow(q: Pt[], d: number): Pt[] {
  const cx = (q[0]![0] + q[1]![0] + q[2]![0] + q[3]![0]) / 4;
  const cy = (q[0]![1] + q[1]![1] + q[2]![1] + q[3]![1]) / 4;
  return q.map(([x, y]) => {
    const len = Math.hypot(x - cx, y - cy) || 1;
    return [x + ((x - cx) / len) * d, y + ((y - cy) / len) * d] as Pt;
  });
}

let inkLayer: HTMLCanvasElement | null = null;

export class BlockPainter {
  constructor(
    private readonly model: BlockModel,
    private readonly p: Projection,
    private readonly mats: BlockMaterials,
  ) {}

  paint(ctx: CanvasRenderingContext2D, over: PaintOverlays = {}) {
    const { model, p } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, p.width, p.height);
    const inkCanvas = (inkLayer ??= document.createElement("canvas"));
    if (inkCanvas.width !== p.width || inkCanvas.height !== p.height) {
      inkCanvas.width = p.width;
      inkCanvas.height = p.height;
    }
    const ink = inkCanvas.getContext("2d")!;
    ink.setTransform(1, 0, 0, 1, 0, 0);
    ink.clearRect(0, 0, p.width, p.height);
    ink.lineCap = "round";
    ink.lineJoin = "round";
    for (const row of model.rows) {
      for (const col of row) {
        const a = over.alpha?.(col) ?? 1;
        this.column(ctx, col, over, a);
        this.hideInk(ink, col, a);
        this.edges(ink, col, over);
        over.after?.(ctx, col, ink);
      }
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(inkCanvas, 0, 0);
  }

  private hideInk(ink: CanvasRenderingContext2D, col: Column, a: number) {
    const { model, p } = this;
    const q = faceQuads(model, p, col);
    ink.save();
    ink.globalCompositeOperation = "destination-out";
    ink.globalAlpha = a;
    ink.fillStyle = "#000";
    ink.beginPath();
    for (const f of [topQuad(model, p, col), q.front, q.side]) {
      if (!f) continue;
      ink.moveTo(f[0]![0], f[0]![1]);
      for (let i = 1; i < f.length; i++) ink.lineTo(f[i]![0], f[i]![1]);
      ink.closePath();
    }
    ink.fill("nonzero");
    ink.restore();
  }

  private column(ctx: CanvasRenderingContext2D, col: Column, over: PaintOverlays, a = 1) {
    ctx.globalAlpha = col.rim ? 1 : a;
    this.faces(ctx, col, !!over.eraseRimTops, a);
    if (!col.rim) {
      const crack = col.height > 0 ? over.crack?.(col.cell) : null;
      if (crack) this.cracks(ctx, col, crack);
      if (over.shine?.(col.cell)) this.shine(ctx, col);
    }
    ctx.globalAlpha = 1;
  }

  private face(ctx: CanvasRenderingContext2D, q: Pt[], mat: HTMLCanvasElement, sx: number, sy: number, sw: number, sh: number, s: number) {
    const g = grow(q, BLEED);
    const [x0, y0] = q[0]!;
    const ax = q[1]![0] - x0;
    const ay = q[1]![1] - y0;
    const bx = q[3]![0] - x0;
    const by = q[3]![1] - y0;
    const W = sw * TEX;
    const H = sh * TEX;
    const pad = 4;
    ctx.save();
    quadPath(ctx, g);
    ctx.clip();
    ctx.setTransform(ax / W, ay / W, bx / H, by / H, x0, y0);
    ctx.drawImage(mat, sx * TEX - pad, sy * TEX - pad, W + 2 * pad, H + 2 * pad, -pad, -pad, W + 2 * pad, H + 2 * pad);
    ctx.restore();
    if (s > 0) {
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = shadeColor(s);
      quadPath(ctx, g);
      ctx.fill();
      ctx.restore();
    }
  }

  private faces(ctx: CanvasRenderingContext2D, col: Column, eraseRim: boolean, eraseAlpha = 1) {
    const { model, p, mats } = this;
    const { x, y, height: H } = col;
    const ring = model.ring;
    const k = model.k;
    const solidRim = col.rim && !col.deck;
    const ff = frontFoot(model, col);
    const fShift = ((y + ring) * 7) % (FRONT_SHIFT + 1);
    if (solidRim && ff < H) {
      const q = [p.pt(x, y + 1, H), p.pt(x + 1, y + 1, H), p.pt(x + 1, y + 1, ff), p.pt(x, y + 1, ff)];
      this.face(ctx, q, mats.get(col.strata[0]!), x + ring + 1 + fShift, mats.bandsAt, 1, (H - ff) * p.layer, SHADE.side);
    }
    for (let z = H; !solidRim && z > ff; z--) {
      const l = k - z;
      const q = [p.pt(x, y + 1, z), p.pt(x + 1, y + 1, z), p.pt(x + 1, y + 1, z - 1), p.pt(x, y + 1, z - 1)];
      this.face(ctx, q, mats.get(col.strata[l]!), x + ring + 1 + fShift, mats.bandsAt + l * p.layer, 1, p.layer, SHADE.side + SHADE.sideStep * l);
    }
    const sf = sideFoot(model, col, p);
    const sShift = ((x + ring) * 5) % (FRONT_SHIFT + 1);
    if (solidRim && sf < H) {
      const q = [p.pt(x + 1, y, H), p.pt(x + 1, y + 1, H), p.pt(x + 1, y + 1, sf), p.pt(x + 1, y, sf)];
      this.face(ctx, q, mats.get(col.strata[0]!), y + ring + 1 + sShift, mats.bandsAt, 1, (H - sf) * p.layer, SHADE.side + SHADE.right);
    }
    for (let z = H; !solidRim && z > sf; z--) {
      const l = k - z;
      const q = [p.pt(x + 1, y, z), p.pt(x + 1, y + 1, z), p.pt(x + 1, y + 1, z - 1), p.pt(x + 1, y, z - 1)];
      this.face(ctx, q, mats.get(col.strata[l]!), y + ring + 1 + sShift, mats.bandsAt + l * p.layer, 1, p.layer, SHADE.side + SHADE.sideStep * l + SHADE.right);
    }
    const top = topQuad(model, p, col);
    const ext = col.rim && !model.at(x, y + 1) ? apronDepth(model, p) : 1;
    if (col.rim && !col.deck && eraseRim) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000";
      ctx.globalAlpha = eraseAlpha;
      quadPath(ctx, grow(top, BLEED));
      ctx.fill();
      ctx.restore();
    } else {
      this.face(ctx, top, mats.get(topGround(model, col)), x + ring + 1, y + ring + 1, 1, ext, (H === 0 ? SOIL.floorShade : SHADE.top) * (k - H));
    }
    const erased = col.rim && !col.deck && eraseRim;
    if (LIP.alpha > 0 && !erased && (ff < H || sf < H)) {
      const lw = LIP.width;
      ctx.fillStyle = `rgba(255, 248, 230, ${LIP.alpha})`;
      if (ff < H) {
        quadPath(ctx, [p.pt(x, y + 1 - lw, H), p.pt(x + 1 - (sf < H ? lw : 0), y + 1 - lw, H), p.pt(x + 1, y + 1, H), p.pt(x, y + 1, H)]);
        ctx.fill();
      }
      if (sf < H) {
        quadPath(ctx, [p.pt(x + 1 - lw, y, H), p.pt(x + 1, y, H), p.pt(x + 1, y + 1, H), p.pt(x + 1 - lw, y + 1 - (ff < H ? lw : 0), H)]);
        ctx.fill();
      }
    }
  }

  private cracks(ctx: CanvasRenderingContext2D, col: Column, d: CrackDecal) {
    const q = topQuad(this.model, this.p, col);
    const [q0, q1, , q3] = d.mirror ? [q[1]!, q[0]!, q[3]!, q[2]!] : q;
    const W = d.img.width;
    const H = d.img.height;
    const z = CRACK_ZOOM.value;
    ctx.save();
    quadPath(ctx, q);
    ctx.clip();
    ctx.setTransform((q1![0] - q0![0]) / W, (q1![1] - q0![1]) / W, (q3![0] - q0![0]) / H, (q3![1] - q0![1]) / H, q0![0], q0![1]);
    ctx.drawImage(d.img, (W * (1 - z)) / 2, (H * (1 - z)) / 2, W * z, H * z);
    ctx.restore();
  }

  private shine(ctx: CanvasRenderingContext2D, col: Column) {
    const { p } = this;
    const [cx, cy] = p.pt(col.x + 0.5, col.y + 0.5, col.height);
    const r = p.C * 0.45;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, "rgba(255, 250, 210, 0.85)");
    g.addColorStop(1, "rgba(255, 240, 180, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  }

  private edges(ctx: CanvasRenderingContext2D, col: Column, over: PaintOverlays) {
    const { model, p } = this;
    const k = model.k;
    const { x, y, height: H } = col;
    const at = (dx: number, dy: number) => model.at(x + dx, y + dy);
    const n = at(0, -1);
    const s = at(0, 1);
    const w = at(-1, 0);
    const e = at(1, 0);
    const ne = at(1, -1);
    const sw = at(-1, 1);
    const segs: Record<Kind, Pt[]> = { outer: [], crease: [], seam: [], strata: [], grid: [] };
    const add = (kind: Kind | null, a: Pt, b: Pt) => {
      if (kind) segs[kind].push(a, b);
    };
    const edgeOfField: Kind | null = col.rim && !col.deck ? null : "outer";
    const tg = topGround(model, col);
    const pair = (other: Column | undefined): Kind | null => {
      if (!other) return edgeOfField;
      if (col.rim && other.rim) return !!col.deck !== !!other.deck ? "outer" : col.deck ? "grid" : null;
      if (col.rim !== other.rim && other.height === H) return "outer";
      if (other.height !== H) return "crease";
      if (!col.rim && over.joined?.(col.cell, other.cell)) return null;
      if (topGround(model, other) !== tg) return "seam";
      return tg === "dug" ? null : "grid";
    };
    const coplanar = (other: Column, z: number): Kind | null => {
      if (col.rim && other.rim) return null;
      if (col.rim !== other.rim) return "seam";
      return other.strata[k - z] !== col.strata[k - z] ? "seam" : "grid";
    };
    const fVis = (c: Column | undefined, z: number) => !!c && c.height >= z && frontFoot(model, c) <= z - 1;
    const sVis = (c: Column | undefined, z: number) => !!c && p.sides && c.height >= z && sideFoot(model, c, p) <= z - 1;
    const ff = frontFoot(model, col);
    const sf = sideFoot(model, col, p);

    add(pair(n), p.pt(x, y, H), p.pt(x + 1, y, H));
    add(pair(w), p.pt(x, y, H), p.pt(x, y + 1, H));
    if (ff < H) add("crease", p.pt(x, y + 1, H), p.pt(x + 1, y + 1, H));
    else if (!s) add(edgeOfField, p.pt(x, y + 1, H), p.pt(x + 1, y + 1, H));
    if (sf < H) add("crease", p.pt(x + 1, y, H), p.pt(x + 1, y + 1, H));
    else if (!e) add(edgeOfField, p.pt(x + 1, y, H), p.pt(x + 1, y + 1, H));
    else if (!p.sides && e.height < H) add("crease", p.pt(x + 1, y, H), p.pt(x + 1, y + 1, H));

    if (ff < H) {
      if (!s) add(edgeOfField, p.pt(x, y + 1, ff), p.pt(x + 1, y + 1, ff));
      for (let z = H; z > ff; z--) {
        const a = z - 1;
        if (a > ff && (!col.rim || col.deck)) add("strata", p.pt(x, y + 1, a), p.pt(x + 1, y + 1, a));
        let left: Kind | null;
        if (w && fVis(w, z)) left = coplanar(w, z);
        else if (sVis(sw, z)) left = null;
        else left = !w && !sw ? edgeOfField : "crease";
        add(left, p.pt(x, y + 1, z), p.pt(x, y + 1, a));
        let right: Kind | null;
        if (sVis(col, z)) right = "crease";
        else if (fVis(e, z)) right = null;
        else right = e ? "crease" : edgeOfField;
        add(right, p.pt(x + 1, y + 1, z), p.pt(x + 1, y + 1, a));
      }
    }

    if (sf < H) {
      if (!e) add(edgeOfField, p.pt(x + 1, y, sf), p.pt(x + 1, y + 1, sf));
      for (let z = H; z > sf; z--) {
        const a = z - 1;
        if (a > sf && (!col.rim || col.deck)) add("strata", p.pt(x + 1, y, a), p.pt(x + 1, y + 1, a));
        if (!fVis(col, z) && !sVis(s, z)) add(s ? "crease" : edgeOfField, p.pt(x + 1, y + 1, z), p.pt(x + 1, y + 1, a));
        let back: Kind | null;
        if (n && sVis(n, z)) back = coplanar(n, z);
        else if (fVis(ne, z)) back = "crease";
        else back = !n && !ne ? edgeOfField : "crease";
        add(back, p.pt(x + 1, y, z), p.pt(x + 1, y, a));
      }
    }

    for (const kind of KINDS) {
      const list = segs[kind];
      const width = OUTLINE[kind];
      if (list.length === 0 || width <= 0) continue;
      ctx.strokeStyle = `rgba(${OUTLINE.color}, ${OUTLINE.alpha[kind]})`;
      ctx.lineWidth = width * p.C;
      ctx.beginPath();
      for (let i = 0; i < list.length; i += 2) {
        ctx.moveTo(list[i]![0], list[i]![1]);
        ctx.lineTo(list[i + 1]![0], list[i + 1]![1]);
      }
      ctx.stroke();
    }
  }
}

export function fieldSilhouette(model: BlockModel, p: Projection, px: number): { x: number; y: number; w: number; h: number; mask: Uint8Array } {
  const W = Math.ceil(p.width / px) + 2;
  const H = Math.ceil(p.height / px) + 2;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#000";
  const k = model.k;
  const pt = (x: number, y: number, z: number): Pt => {
    const [a, b] = p.pt(x, y, z);
    return [a / px, b / px];
  };
  for (const col of model.byCell.values()) {
    const { x, y } = col;
    quadPath(ctx, grow([pt(x, y, k), pt(x + 1, y, k), pt(x + 1, y + 1, k), pt(x, y + 1, k)], 0.5));
    ctx.fill();
  }
  const a = ctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[(y * W + x) * 4 + 3]! > 127) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1, mask: new Uint8Array(1) };
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = a[((y0 + y) * W + x0 + x) * 4 + 3]! > 127 ? 1 : 0;
  return { x: x0, y: y0, w, h, mask };
}
