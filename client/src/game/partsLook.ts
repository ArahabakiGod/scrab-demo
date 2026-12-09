import { getItem, type ItemHangDef, type ItemPartArea, type ItemPartAt } from "@scrab/shared/data";
import { paletteOf, traitScale, type ItemTraits, type PartPiece } from "@scrab/shared/traits";
import { toneColor } from "./palette";
import { hexToRgb, recolor } from "./recolor";

type Picture = CanvasImageSource & { width: number; height: number };

export function pieceHex(p: PartPiece): string | undefined {
  return toneColor(paletteOf(p.itemId), p.traits?.tone);
}

export function mixColors(hexes: readonly string[]): string | undefined {
  if (hexes.length <= 1) return hexes[0];
  const rgb = hexes.map(hexToRgb);
  const avg = [0, 1, 2].map((c) => rgb.reduce((n, v) => n + v[c]!, 0) / rgb.length);
  const bright = rgb.reduce((n, v) => n + Math.max(...v), 0) / rgb.length;
  const k = bright / Math.max(1, ...avg);
  return `#${avg.map((v) => Math.round(Math.min(255, v * k)).toString(16).padStart(2, "0")).join("")}`;
}

const partHexes = (parts: readonly (PartPiece | null)[]): string[] => parts.flatMap((p) => (p ? (pieceHex(p) ?? []) : []));

export function tintHex(itemId: string, parts: readonly (PartPiece | null)[] | undefined): string | undefined {
  if (!parts?.length) return undefined;
  try {
    if (!getItem(itemId).parts?.tint) return undefined;
  } catch {
    return undefined;
  }
  return mixColors(partHexes(parts));
}

export function lightHex(itemId: string, traits: ItemTraits | undefined): string | undefined {
  if (!traits?.parts?.length || !getItem(itemId).light?.parts) return undefined;
  return mixColors(partHexes(traits.parts));
}

export function partsAt(itemId: string): ItemPartAt[] | undefined {
  try {
    return getItem(itemId).parts?.at;
  } catch {
    return undefined;
  }
}

export function pieceArtName(p: PartPiece, has: (name: string) => boolean): string {
  const variant = p.traits?.pattern ? `item_${p.itemId}__${p.traits.pattern}` : "";
  return variant && has(variant) ? variant : `item_${p.itemId}`;
}

const HANG_VARIANTS = 6;

export function slotArtName(itemId: string, slot: number, p: PartPiece, has: (name: string) => boolean): { name: string; hangArt: boolean } {
  if (partsAt(itemId)?.[slot]?.hang) {
    const pattern = p.traits?.pattern ? `item_${p.itemId}__${p.traits.pattern}_hang` : "";
    if (pattern && has(pattern)) return { name: pattern, hangArt: true };
    const variants: string[] = [];
    for (let n = 1; n <= HANG_VARIANTS && has(`item_${p.itemId}_hang_${n}`); n++) variants.push(`item_${p.itemId}_hang_${n}`);
    if (variants.length) return { name: variants[slot % variants.length]!, hangArt: true };
    if (has(`item_${p.itemId}_hang`)) return { name: `item_${p.itemId}_hang`, hangArt: true };
  }
  return { name: pieceArtName(p, has), hangArt: false };
}

export function tintPicture(src: Picture, hex: string | undefined): Picture {
  if (!hex || !src.width || !src.height) return src;
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return src;
  g.drawImage(src, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  if (!recolor(data.data, c.width, c.height, hex)) return src;
  g.putImageData(data, 0, 0);
  return c;
}

export interface PartPicture {
  img: Picture;
  scale: number;
  hang?: ItemHangDef;
  hex?: string;
  hangArt?: boolean;
  tip?: number;
}

const tips = new WeakMap<object, number>();

function topTip(img: Picture): number {
  const hit = tips.get(img);
  if (hit !== undefined) return hit;
  let tip = 0.5;
  const w = Math.max(1, Math.round(img.width));
  const h = Math.max(1, Math.round(img.height));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (g) {
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, Math.min(h, 24)).data;
    for (let y = 0; y < Math.min(h, 24); y++) {
      let sum = 0;
      let n = 0;
      for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3]! > 128) (sum += x), n++;
      if (n) {
        tip = sum / n / w;
        break;
      }
    }
  }
  tips.set(img, tip);
  return tip;
}

export const partPicture = (img: Picture, p: PartPiece, hangArt = false): PartPicture => {
  let hang: ItemHangDef | undefined;
  try {
    hang = getItem(p.itemId).hang;
  } catch {
    hang = undefined;
  }
  return { img, scale: traitScale(p.traits), hang, hex: pieceHex(p), hangArt, tip: hangArt ? topTip(img) : undefined };
};

export interface SlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const BEAD = { r: 0.17, gap: 0.42, ink: 0.035, shine: 0.35, line: "#3b2418", fallback: "#bfe3dc" };

const HANG_HOLE = { r: 0.075, gap: 0.08, twine: 0.045, ink: 0.025, hole: "#3b2418", rim: "rgba(255,250,235,0.55)", cord: "#c79a62", line: "#5a3a22" };

function placeOf(a: ItemPartAt, baseW: number, baseH: number, p: PartPicture | null) {
  const art = !!(a.hang && p?.hangArt);
  const aspect = p ? p.img.height / Math.max(1, p.img.width) : 1;
  const w = art && a.hh ? (a.hh * baseW * p!.scale) / aspect : a.w * baseW * (p ? p.scale : 1);
  const h = w * aspect * (art ? 1 : (a.sy ?? 1));
  const unit = a.w * baseW * (p ? p.scale : 1);
  const hole = a.hang && p?.hang && !art ? p.hang : null;
  const deg = (a.r ?? 0) + (hole?.r ?? 0);
  const flip = !!a.flip;
  const u = hole ? (flip ? 1 - hole.at[0] : hole.at[0]) : 0.5;
  const bead = !!((hole || art) && a.bead);
  return {
    px: a.x * baseW,
    py: a.y * baseH + (bead ? BEAD.gap * unit : hole ? HANG_HOLE.gap * unit : 0),
    w,
    h,
    ox: art ? -(p!.tip ?? 0.5) * w : -u * w,
    oy: hole ? -hole.at[1] * h : a.hang ? 0 : -h / 2,
    rad: (deg * Math.PI) / 180,
    flip,
    hole: !!hole,
    bead,
    gap: (bead ? BEAD.gap : HANG_HOLE.gap) * unit,
    unit,
  };
}

type Place = ReturnType<typeof placeOf>;

function boundsOf(p: Place) {
  const cos = Math.cos(p.rad);
  const sin = Math.sin(p.rad);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [u, v] of [[p.ox, p.oy], [p.ox + p.w, p.oy], [p.ox, p.oy + p.h], [p.ox + p.w, p.oy + p.h]] as const) {
    xs.push(p.px + u * cos - v * sin);
    ys.push(p.py + u * sin + v * cos);
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

function drawHole(g: CanvasRenderingContext2D, pl: Place) {
  const H = HANG_HOLE;
  const r = H.r * pl.w;
  g.beginPath();
  g.arc(pl.px, pl.py, r * 1.35, 0, Math.PI * 2);
  g.fillStyle = H.rim;
  g.fill();
  g.beginPath();
  g.arc(pl.px, pl.py, r, 0, Math.PI * 2);
  g.fillStyle = H.hole;
  g.fill();
  const top = pl.py - pl.gap - r * 0.6;
  g.lineCap = "round";
  g.strokeStyle = H.line;
  g.lineWidth = (H.twine + H.ink * 2) * pl.w;
  g.beginPath();
  g.moveTo(pl.px, top);
  g.lineTo(pl.px, pl.py);
  g.stroke();
  g.strokeStyle = H.cord;
  g.lineWidth = H.twine * pl.w;
  g.stroke();
}

function drawCord(g: CanvasRenderingContext2D, pl: Place) {
  const H = HANG_HOLE;
  g.lineCap = "round";
  g.strokeStyle = H.line;
  g.lineWidth = (H.twine + H.ink * 2) * pl.unit;
  g.beginPath();
  g.moveTo(pl.px, pl.py - pl.gap);
  g.lineTo(pl.px, pl.py + H.twine * pl.unit);
  g.stroke();
  g.strokeStyle = H.cord;
  g.lineWidth = H.twine * pl.unit;
  g.stroke();
}

function drawBead(g: CanvasRenderingContext2D, pl: Place, hex: string | undefined) {
  const r = BEAD.r * pl.unit;
  const cx = pl.px;
  const cy = pl.py - pl.gap * 0.5;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = hex ?? BEAD.fallback;
  g.fill();
  g.lineWidth = BEAD.ink * pl.unit;
  g.strokeStyle = BEAD.line;
  g.stroke();
  g.beginPath();
  g.arc(cx - r * 0.35, cy - r * 0.35, r * BEAD.shine, 0, Math.PI * 2);
  g.fillStyle = "rgba(255,255,255,0.7)";
  g.fill();
}

export function composeParts(
  base: Picture,
  at: readonly ItemPartAt[],
  pieces: readonly (PartPicture | null)[],
  allSlots = false,
): { canvas: HTMLCanvasElement; slots: SlotRect[] } {
  const W = base.width;
  const H = base.height;
  const places = at.map((a, i) => placeOf(a, W, H, pieces[i] ?? null));
  let x0 = 0;
  let y0 = 0;
  let x1 = W;
  let y1 = H;
  places.forEach((pl, i) => {
    if (!pieces[i] && !allSlots) return;
    const b = boundsOf(pl);
    x0 = Math.min(x0, b.x0);
    y0 = Math.min(y0, b.y0);
    x1 = Math.max(x1, b.x1);
    y1 = Math.max(y1, b.y1);
  });
  const ox = Math.ceil(-x0);
  const oy = Math.ceil(-y0);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(x1 + ox);
  canvas.height = Math.ceil(y1 + oy);
  const g = canvas.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(base, ox, oy);
  places.forEach((pl, i) => {
    const p = pieces[i];
    if (!p) return;
    g.save();
    g.translate(ox + pl.px, oy + pl.py);
    g.rotate(pl.rad);
    if (pl.flip) {
      g.scale(-1, 1);
      g.drawImage(p.img, -(pl.ox + pl.w), pl.oy, pl.w, pl.h);
    } else g.drawImage(p.img, pl.ox, pl.oy, pl.w, pl.h);
    g.restore();
    if (pl.hole || pl.bead) {
      g.save();
      g.translate(ox, oy);
      if (pl.hole) drawHole(g, pl);
      else drawCord(g, pl);
      if (pl.bead) drawBead(g, pl, p.hex);
      g.restore();
    }
  });
  const slots = places.map((pl) => {
    const b = boundsOf(pl);
    return { x: ox + b.x0, y: oy + b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 };
  });
  return { canvas, slots };
}

export function partsAreas(itemId: string): ItemPartArea[] | undefined {
  try {
    return getItem(itemId).parts?.areas;
  } catch {
    return undefined;
  }
}

function areaPath(g: CanvasRenderingContext2D, a: ItemPartArea, W: number, H: number) {
  g.beginPath();
  g.ellipse(a.x * W, a.y * H, a.rx * W, a.ry * W, ((a.r ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
}

export function composeAreas(src: Picture, areas: readonly ItemPartArea[], hexes: readonly (string | undefined)[]): { canvas: HTMLCanvasElement; slots: SlotRect[] } {
  const W = src.width;
  const H = src.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(src, 0, 0);
  const slots: SlotRect[] = [];
  areas.forEach((a, i) => {
    const ext = Math.max(a.rx, a.ry) * W;
    const bx = Math.max(0, Math.floor(a.x * W - ext));
    const by = Math.max(0, Math.floor(a.y * H - ext));
    const bw = Math.min(W, Math.ceil(a.x * W + ext)) - bx;
    const bh = Math.min(H, Math.ceil(a.y * H + ext)) - by;
    if (i < hexes.length) slots.push({ x: bx, y: by, w: bw, h: bh });
    const hex = hexes[i];
    if (!hex || bw <= 0 || bh <= 0) return;
    const z = document.createElement("canvas");
    z.width = bw;
    z.height = bh;
    const zg = z.getContext("2d", { willReadFrequently: true })!;
    zg.translate(-bx, -by);
    areaPath(zg, a, W, H);
    zg.clip();
    zg.drawImage(src, 0, 0);
    const data = zg.getImageData(0, 0, bw, bh);
    if (!recolor(data.data, bw, bh, hex)) return;
    zg.setTransform(1, 0, 0, 1, 0, 0);
    zg.putImageData(data, 0, 0);
    g.save();
    areaPath(g, a, W, H);
    g.clip();
    g.clearRect(bx, by, bw, bh);
    g.drawImage(z, bx, by);
    g.restore();
  });
  return { canvas, slots };
}
