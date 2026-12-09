import { FLAT_HEAP_RADIUS, FLAT_SCALE } from "../game/flatGround";
import { smoothUpscale } from "../game/smoothUpscale";
import { ART_FOLDER } from "../game/artUrl";
import { flatImage } from "../game/flatArt";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { eventsData, getItem, itemsData, type CleanStyle, type CleanStyleDef } from "@scrab/shared/data";
import { cleanDefOf, emptyGear } from "@scrab/shared/gear";
import { CLEAN_DONE, cleanProgress, cleanThreshold, type SiteState } from "@scrab/shared/digsite";
import { createRng } from "@scrab/shared/rng";
import { siteLayout } from "@scrab/shared/sortie";
import { EventBus, GameEvents } from "../game/EventBus";
import { chunkSound, cleanDone, startBrush, strokeTick, type BrushSound } from "../game/sfx";
import { paintDust, shade } from "../game/groundArt";
import { CELL_PX, groundSwatch } from "../game/groundField";
import { spriteScale } from "../game/itemFit";
import { vibrate } from "../platform/haptics";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { SoilSheet } from "./SoilSheet";
import { soilTheme } from "../game/soil";
import { useGame } from "../state/store";
import { useArmed } from "./useArmed";
import { useT } from "./useT";
import { CHUNK_GUIDE, chunkGhostTravel } from "./cleanChunkGuide";
import { ITEM_SHINE, ItemShine } from "./ItemShine";
import {
  CLEAN_ITEM_SIZE, cellSize, cleanDpr, cleanFrameSize, cleanKey, flatResOf, hasDust, itemShape, loadCleanSprites, prepareClean, stageBox, takePrepared,
  type CleanSprites, type PreparedHeap, type Shape,
} from "./cleanPrep";

const BRUSH = 0.45;
const STROKE_PX = 10;
const PUFF_STEP: Record<CleanStyle, number> = { sweep: 14, scrape: 22, remove: 16 };
const METER_SCALE = 24;
const MEASURE_MS = 80;
const MILESTONE = 25;
const PARTICLE_FADE = { start: 0.65, edge: 28 };
const DUST_FX_ALPHA = 12;
const CHUNK_WEIGHT = 0.5;
const CHUNK_OFF = 0.12;
const CHUNK_ART_SCALE = 1.25;
const BIT_SIZE: Record<CleanStyle, [number, number]> = { sweep: [6, 9], scrape: [9, 14], remove: [10, 16] };
const SAND_BITS = 0.35;
const HEAP_DROP = "drop-shadow(3px 5px 3px rgba(59, 36, 24, 0.38))";

interface Pt {
  x: number;
  y: number;
}

function fillShape(ctx: CanvasRenderingContext2D, shape: Shape, cell: number, inset: number, color: string) {
  ctx.fillStyle = color;
  for (const key of shape.cells) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    const l = shape.cells.has(`${x - 1},${y}`) ? 0 : inset;
    const r = shape.cells.has(`${x + 1},${y}`) ? 0 : inset;
    const t = shape.cells.has(`${x},${y - 1}`) ? 0 : inset;
    const b = shape.cells.has(`${x},${y + 1}`) ? 0 : inset;
    ctx.fillRect(x * cell + l, y * cell + t, cell - l - r, cell - t - b);
  }
}

function drawItem(ctx: CanvasRenderingContext2D, shape: Shape, cell: number, rarity: string, sprite: HTMLImageElement | null, rot: number) {
  if (!sprite) {
    fillShape(ctx, shape, cell, 8, rarity);
    fillShape(ctx, shape, cell, 14, "#ffffff");
    return;
  }
  const W = shape.w * cell;
  const H = shape.h * cell;
  const k = spriteScale(sprite.width, sprite.height, rot, shape.w, shape.h, cell, CLEAN_ITEM_SIZE);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.translate(W / 2, H / 2);
  ctx.rotate((rot * Math.PI) / 2);
  ctx.drawImage(sprite, (-sprite.width * k) / 2, (-sprite.height * k) / 2, sprite.width * k, sprite.height * k);
  ctx.restore();
}

function drawDust(ctx: CanvasRenderingContext2D, shape: Shape, cell: number, seed: string) {
  const rng = createRng(`dust|${seed}`);
  const inset = 2;
  for (const key of shape.cells) {
    if (!hasDust(shape.grounds.get(key)!)) continue;
    const [x, y] = key.split(",").map(Number) as [number, number];
    const box = {
      l: shape.cells.has(`${x - 1},${y}`) ? 0 : inset,
      r: shape.cells.has(`${x + 1},${y}`) ? 0 : inset,
      t: shape.cells.has(`${x},${y - 1}`) ? 0 : inset,
      b: shape.cells.has(`${x},${y + 1}`) ? 0 : inset,
    };
    paintDust(ctx, eventsData.ground[shape.grounds.get(key)!]!, x * cell, y * cell, cell, box, rng);
  }
}



interface Chunk {
  i: number;
  ground: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  removed: boolean;
  art?: string;
}

const DEBRIS_VARIANTS = 6;

function debrisArt(ground: string): string[] {
  const out: string[] = [];
  for (let n = 1; n <= DEBRIS_VARIANTS; n++) if (flatImage(`debris_${ground}_${n}`)) out.push(`debris_${ground}_${n}`);
  return out;
}

function makeChunks(shape: Shape, cell: number, seed: string, flat: boolean): Chunk[] {
  const rng = createRng(`chunks|${seed}`);
  const out: Chunk[] = [];
  for (const key of shape.cells) {
    const ground = shape.grounds.get(key)!;
    const g = eventsData.ground[ground]!;
    if (!g.chunks) continue;
    const [cx, cy] = key.split(",").map(Number) as [number, number];
    const n = rng.int(g.chunks[0], g.chunks[1]);
    for (let k = 0; k < n; k++) {
      if (g.texture === "boards") {
        out.push({
          i: out.length,
          ground,
          x: cx * cell + cell / 2 + (rng.next() - 0.5) * cell * 0.08,
          y: cy * cell + ((k + 0.5) * cell) / n,
          w: cell * (1.04 + rng.next() * 0.12),
          h: (cell / n) * 1.08,
          rot: (rng.next() - 0.5) * 7,
          removed: false,
        });
      } else {
        const size = cell * (g.texture === "blocks" ? 0.44 + rng.next() * 0.16 : 0.34 + rng.next() * 0.12);
        const arts = flat ? debrisArt(ground) : [];
        const art = arts.length ? arts[rng.int(0, arts.length - 1)] : undefined;
        const img = art ? flatImage(art) : undefined;
        let w = size * (0.95 + rng.next() * 0.25);
        let h = size * (0.75 + rng.next() * 0.2);
        if (img) {
          const r = img.width / img.height;
          const long = size * CHUNK_ART_SCALE;
          w = r >= 1 ? long : long * r;
          h = r >= 1 ? long / r : long;
        }
        const m = (Math.max(w, h) / 2) * 0.8;
        out.push({
          i: out.length,
          ground,
          x: cx * cell + m + rng.next() * (cell - 2 * m),
          y: cy * cell + m + rng.next() * (cell - 2 * m),
          w,
          h,
          rot: (rng.next() - 0.5) * (img ? 120 : 50),
          removed: false,
          art,
        });
      }
    }
  }
  return out;
}

function overItem(c: Chunk, shape: Shape, cell: number): number {
  const l = c.x - c.w / 2;
  const r = c.x + c.w / 2;
  const t = c.y - c.h / 2;
  const b = c.y + c.h / 2;
  let area = 0;
  for (const key of shape.cells) {
    const [x, y] = key.split(",").map(Number) as [number, number];
    area += Math.max(0, Math.min(r, (x + 1) * cell) - Math.max(l, x * cell)) * Math.max(0, Math.min(b, (y + 1) * cell) - Math.max(t, y * cell));
  }
  return area / (c.w * c.h);
}

const chunkTransform = (c: Chunk) => `translate(${c.x - c.w / 2}px, ${c.y - c.h / 2}px) rotate(${c.rot}deg)`;

type ChunkHandlers = Pick<React.DOMAttributes<HTMLCanvasElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel">;

function ChunkView({ c, seed, dpr, cell, handlers, ghost, dragging }: { c: Chunk; seed: string; dpr: number; cell: number; handlers: ChunkHandlers; ghost?: Pt & { bend: number }; dragging: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ghostRef = useRef<HTMLCanvasElement>(null);
  const cw = Math.ceil(c.w * dpr);
  const ch = Math.ceil(c.h * dpr);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, c.w, c.h);
    const art = c.art ? flatImage(c.art) : undefined;
    if (art) {
      ctx.drawImage(art, 0, 0, c.w, c.h);
      return;
    }
    const pw = Math.max(3, Math.round(c.w / (cell / CELL_PX)));
    const ph = Math.max(3, Math.round(c.h / (cell / CELL_PX)));
    const low = document.createElement("canvas");
    low.width = pw;
    low.height = ph;
    const lctx = low.getContext("2d")!;
    paintChunkPattern(lctx, c, pw, ph, `chunk|${seed}|${c.i}`);
    ctx.drawImage(smoothCanvas(lctx.getImageData(0, 0, pw, ph).data, pw, ph, Math.max(FLAT_SCALE, Math.ceil((c.w * dpr) / pw))), 0, 0, c.w, c.h);
  }, [c.ground, c.i, c.w, c.h, c.art, seed, dpr, cell, cw, ch]);
  useEffect(() => {
    const ctx = ghostRef.current?.getContext("2d");
    if (!ctx || !ref.current || !ghost) return;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(ref.current, 0, 0);
  }, [!!ghost, c.ground, c.i, c.w, c.h, c.art, seed, dpr, cell, cw, ch]);
  return (
    <>
    <canvas
      ref={ref}
      className={["clean-chunk", c.removed && "gone", ghost && "hinted", dragging && "dragging"].filter(Boolean).join(" ")}
      width={cw}
      height={ch}
      style={{ width: c.w, height: c.h, transform: chunkTransform(c), "--guide-cycle": `${CHUNK_GUIDE.cycleMs}ms` } as CSSProperties}
      {...handlers}
    />
    {ghost && <div className="clean-chunk-ghost" aria-hidden="true" style={{
      left: c.x - c.w / 2, top: c.y - c.h / 2, width: c.w, height: c.h,
      "--ghost-x": `${ghost.x}px`, "--ghost-y": `${ghost.y}px`, "--ghost-bend": `${ghost.bend}px`,
      "--ghost-opacity": CHUNK_GUIDE.opacity, "--guide-cycle": `${CHUNK_GUIDE.cycleMs}ms`,
    } as CSSProperties}>
      <canvas ref={ghostRef} width={cw} height={ch} style={{ width: c.w, height: c.h, transform: `rotate(${c.rot}deg)` }} />
    </div>}
    </>
  );
}

function smoothCanvas(rgba: Uint8ClampedArray, w: number, h: number, scale: number): HTMLCanvasElement {
  const big = smoothUpscale(rgba, w, h, scale, FLAT_HEAP_RADIUS);
  const canvas = document.createElement("canvas");
  canvas.width = big.width;
  canvas.height = big.height;
  canvas.getContext("2d")!.putImageData(new ImageData(big.data as ImageDataArray, big.width, big.height), 0, 0);
  return canvas;
}

function paintChunkPattern(ctx: CanvasRenderingContext2D, c: Chunk, w: number, h: number, seed: string) {
  const g = eventsData.ground[c.ground]!;
  const data = groundSwatch(c.ground, w, h, seed, g.color);
  const rng = createRng(seed);
  const boards = g.texture === "boards";
  const solid = new Uint8Array(w * h).fill(1);
  const corners: [number, number, number, number][] = [[0, 0, 1, 1], [w - 1, 0, -1, 1], [0, h - 1, 1, -1], [w - 1, h - 1, -1, -1]];
  corners.forEach(([x0, y0, dx, dy], k) => {
    const r = boards ? (k === 1 ? 1 : 0) : rng.int(1, 2);
    for (let i = 0; i < r; i++) for (let j = 0; j < r - i; j++) solid[(y0 + dy * j) * w + x0 + dx * i] = 0;
  });
  const img = ctx.createImageData(w, h);
  const dark = hexRgb(shade(g.color, -0.55));
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && solid[y * w + x] === 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      const o = (y * w + x) * 4;
      const edge = !at(x - 1, y) || !at(x + 1, y) || !at(x, y - 1) || !at(x, y + 1);
      const top = !edge && !at(x, y - 2);
      const bottom = !edge && !at(x, y + 2);
      const k = top ? 1.22 : bottom ? 0.78 : 1.06;
      const rgb = edge ? dark : [data[(y * w + x) * 3]! * k, data[(y * w + x) * 3 + 1]! * k, data[(y * w + x) * 3 + 2]! * k];
      img.data[o] = Math.min(255, rgb[0]!);
      img.data[o + 1] = Math.min(255, rgb[1]!);
      img.data[o + 2] = Math.min(255, rgb[2]!);
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

const hexRgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function erase(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }, width: number) {
  ctx.globalCompositeOperation = "destination-out";
  ctx.lineCap = "round";
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  ctx.globalCompositeOperation = "source-over";
}

function eraseGhostStroke(ctx: CanvasRenderingContext2D, shape: Shape, cell: number, seed: string, k: number) {
  const w = shape.w * cell;
  const h = shape.h * cell;
  const rng = createRng(`ghost|${seed}|${k}`);
  if (k % 2 === 0) erase(ctx, { x: -cell, y: rng.next() * h }, { x: w + cell, y: rng.next() * h }, cell * BRUSH * 0.5);
  else erase(ctx, { x: rng.next() * w, y: -cell }, { x: rng.next() * w, y: h + cell }, cell * BRUSH * 0.5);
}

function dustAlpha(dust: HTMLCanvasElement, meter: HTMLCanvasElement): number {
  const ctx = meter.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, meter.width, meter.height);
  ctx.drawImage(dust, 0, 0, meter.width, meter.height);
  const data = ctx.getImageData(0, 0, meter.width, meter.height).data;
  let sum = 0;
  for (let i = 3; i < data.length; i += 4) sum += data[i]!;
  return sum;
}

function dustOnStroke(dust: HTMLCanvasElement, meter: HTMLCanvasElement, a: Pt, b: Pt, radius: number, box: { x: number; y: number; w: number; h: number }): boolean {
  const ctx = meter.getContext("2d", { willReadFrequently: true })!;
  ctx.clearRect(0, 0, meter.width, meter.height);
  ctx.drawImage(dust, 0, 0, meter.width, meter.height);
  const pixels = ctx.getImageData(0, 0, meter.width, meter.height).data;
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const sampleRadius = Math.max(0, radius - Math.hypot(box.w / meter.width, box.h / meter.height) / 2);
  for (let y = 0; y < meter.height; y++) for (let x = 0; x < meter.width; x++) {
    if (pixels[(y * meter.width + x) * 4 + 3]! <= DUST_FX_ALPHA) continue;
    const px = box.x + (x + 0.5) * box.w / meter.width;
    const py = box.y + (y + 0.5) * box.h / meter.height;
    const t = lengthSq ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / lengthSq)) : 0;
    if (Math.hypot(px - a.x - t * dx, py - a.y - t * dy) <= sampleRadius) return true;
  }
  return false;
}

interface Stroke {
  id: number;
  finger: Pt;
  tool: Pt;
  stamp: Pt;
  time: number;
  length: number;
  spawned: number;
  measured: number;
  travelled: number;
  hintTravel: number;
}

function eraseStroke(ctx: CanvasRenderingContext2D, d: Stroke, to: Pt, style: CleanStyle, def: CleanStyleDef, cell: number) {
  const width = cell * def.brush;
  ctx.globalCompositeOperation = "destination-out";
  if (style === "sweep") {
    ctx.lineCap = "round";
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(d.tool.x, d.tool.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  } else {
    const spacing = style === "scrape" ? width / 2 : width * 0.35;
    let dist = Math.hypot(to.x - d.stamp.x, to.y - d.stamp.y);
    while (dist >= spacing) {
      const k = spacing / dist;
      d.stamp = { x: d.stamp.x + (to.x - d.stamp.x) * k, y: d.stamp.y + (to.y - d.stamp.y) * k };
      ctx.globalAlpha = def.strength;
      if (style === "scrape") {
        ctx.beginPath();
        ctx.arc(d.stamp.x, d.stamp.y, width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const size = width * (0.6 + Math.random() * 0.5);
        ctx.save();
        ctx.translate(d.stamp.x, d.stamp.y);
        ctx.rotate(Math.random() * Math.PI);
        ctx.fillRect(-size / 2, -size / 2, size, size * 0.75);
        ctx.restore();
      }
      dist = Math.hypot(to.x - d.stamp.x, to.y - d.stamp.y);
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  d.tool = to;
}


type Particle =
  | { kind: "dust"; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string; g?: number }
  | { kind: "chunk"; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string; rot: number; vr: number; img?: CanvasImageSource & { width: number; height: number }; g?: number }
  | { kind: "spark"; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; color: string }
  | { kind: "ring"; x: number; y: number; age: number; life: number; size: number; color: string };

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.35;
    ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
}

function drawParticles(ctx: CanvasRenderingContext2D, ps: Particle[], bounds: { left: number; top: number; right: number; bottom: number }) {
  for (const p of ps) {
    if (p.age < 0) continue;
    const k = p.age / p.life;
    const radius = p.kind === "ring" ? p.size * (0.3 + k * 1.6) + 3 : p.size;
    const edge = Math.min(p.x - bounds.left, bounds.right - p.x, p.y - bounds.top, bounds.bottom - p.y) - radius;
    ctx.globalAlpha = Math.max(0, Math.min(1, (1 - k) / (1 - PARTICLE_FADE.start))) * Math.max(0, Math.min(1, edge / PARTICLE_FADE.edge));
    const mote = p.kind === "dust" ? flatImage("prop_mote") : null;
    if (mote) {
      const size = p.size * 2 * (1 - k * .4);
      ctx.drawImage(mote, p.x - size / 2, p.y - size / 2, size, size);
      continue;
    }
    if (p.kind === "ring") {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.3 + k * 1.6), 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === "spark") {
      ctx.fillStyle = p.color;
      drawStar(ctx, p.x, p.y, p.size * (1 - k * 0.5));
    } else if (p.kind === "chunk" && p.img) {
      const r = p.img.width / p.img.height;
      const w = r >= 1 ? p.size : p.size * r;
      const h = r >= 1 ? p.size / r : p.size;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.drawImage(p.img, -w / 2, -h / 2, w, h);
      ctx.restore();
    } else if (p.kind === "chunk") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
      ctx.restore();
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 - k * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

function stepParticles(ps: Particle[], dt: number): Particle[] {
  for (const p of ps) {
    p.age += dt;
    if (p.kind !== "ring") {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += (p.kind === "dust" ? (p.g ?? 0.0012) : p.kind === "chunk" ? (p.g ?? 0.0022) : 0.0004) * dt;
      if (p.kind === "chunk") p.rot += p.vr * dt;
    }
  }
  return ps.filter((p) => p.age < p.life);
}

function CleanView({ idx, site, onClose }: { idx: number; site: SiteState; onClose: () => void }) {
  const t = useT();
  const layout = useMemo(() => siteLayout(site), [site.eventId, site.seed]); // eslint-disable-line react-hooks/exhaustive-deps
  const item = layout.items[idx]!;
  const def = getItem(item.itemId);
  const shape = useMemo(() => itemShape(layout, idx), [layout, idx]);
  const cell = useMemo(() => cellSize(shape), [shape]);
  const threshold = cleanThreshold();
  const rarity = itemsData.rarities[def.rarity].color;
  const rarityIndex = Object.keys(itemsData.rarities).indexOf(def.rarity);

  const gear = useGame.getState().sortie?.gear ?? emptyGear();
  const savedPercent = useMemo(() => cleanProgress(site, idx), []); // eslint-disable-line react-hooks/exhaustive-deps
  const percentRef = useRef(savedPercent);
  const dustReady = useRef(false);
  const [hintChunk, setHintChunk] = useState<number | null>(null);
  const [draggingChunk, setDraggingChunk] = useState<number | null>(null);
  const sent = useRef(savedPercent);
  const meter = useRef<HTMLCanvasElement | null>(null);
  const dustTotal = useRef(0);
  const [finished, setFinished] = useState(false);
  const [locked, setLocked] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const dustRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<Stroke | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [fxSize, setFxSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const resize = () => setFxSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const outside = useRef(false);
  const suppressClose = useRef(false);
  const brush = useRef<BrushSound | null>(null);
  const particles = useRef<Particle[]>([]);
  const raf = useRef(0);
  const reduceMotion = useMemo(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false, []);
  const seedKey = `${site.seed}|${idx}`;
  const style = ART_FOLDER;
  const spriteLoad = useMemo(() => loadCleanSprites(style, item.itemId, site.seed, idx), [style, item.itemId, site.seed, idx]);
  const [sprites, setSprites] = useState<CleanSprites>(() => spriteLoad.value ?? {});
  useEffect(() => {
    let alive = true;
    void spriteLoad.promise.then((sp) => alive && setSprites(sp));
    return () => {
      alive = false;
    };
  }, [spriteLoad]);
  const [chunks, setChunks] = useState<Chunk[]>(() => {
    const list = makeChunks(shape, cell, seedKey, true);
    const restore = Math.min(list.length, Math.round((list.length * savedPercent) / CLEAN_DONE));
    list.forEach((c, k) => (c.removed = k < restore));
    return list;
  });
  const chunksRef = useRef(chunks);
  chunksRef.current = chunks;
  const dpr = cleanDpr();
  const flatRes = flatResOf(cell);
  const prepKey = cleanKey(site, idx, style, flatRes);
  const [prep, setPrep] = useState<PreparedHeap | null>(() => takePrepared(prepKey) ?? null);
  useEffect(() => {
    if (prep) return;
    let alive = true;
    void prepareClean(site, idx, style)?.then((p) => alive && setPrep(p));
    return () => {
      alive = false;
    };
  }, [prepKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const heap = prep?.heap ?? null;
  const waiting = !prep;
  const hs = cell / CELL_PX;
  const dustCells = useMemo(() => [...shape.grounds.values()].filter(hasDust).length, [shape]);
  const drag = useRef<{ id: number; c: Chunk; el: HTMLCanvasElement; sx: number; sy: number; cx: number; cy: number } | null>(null);

  const width = shape.w * cell;
  const height = shape.h * cell;
  const box = useMemo(() => stageBox(), []);
  const hintedChunk = chunks.find((c) => c.i === hintChunk && !c.removed);
  const ghostTravel = hintedChunk && !finished ? chunkGhostTravel(hintedChunk, width, height) : undefined;

  const soundOn = () => useGame.getState().settings.sound;
  const finishedRef = useRef(false);
  finishedRef.current = finished;

  const measure = () => {
    let dust = 1;
    if (dustCells > 0) {
      if (!dustRef.current || !meter.current || dustTotal.current === 0) return 0;
      dust = Math.min(1, (1 - dustAlpha(dustRef.current, meter.current) / dustTotal.current) / threshold);
    }
    dustReady.current = dust >= 1;
    const list = chunksRef.current;
    const removed = list.filter((c) => c.removed).length;
    const total = dustCells + list.length * CHUNK_WEIGHT;
    return Math.max(0, Math.min(CLEAN_DONE, Math.floor(((dust * dustCells + removed * CHUNK_WEIGHT) / total) * CLEAN_DONE)));
  };

  useEffect(() => {
    const base = baseRef.current?.getContext("2d");
    const dust = dustRef.current?.getContext("2d");
    if (!base || !dust || !dustRef.current || waiting) return;
    base.setTransform(dpr, 0, 0, dpr, 0, 0);
    base.clearRect(0, 0, width, height);
    const resolution = flatRes;
    const ds = heap ? resolution * CELL_PX / cell : dpr;
    dust.setTransform(1, 0, 0, 1, 0, 0);
    dust.clearRect(0, 0, dustRef.current.width, dustRef.current.height);
    drawItem(base, shape, cell, rarity, sprites.dirty ?? sprites.clean ?? null, item.rot);
    if (heap) {
      const rgba = prep!.rgba;
      dust.putImageData(new ImageData(rgba as ImageDataArray, heap.w * flatRes, heap.h * flatRes), 0, 0);
      dust.setTransform(ds, 0, 0, ds, -heap.ox * resolution, -heap.oy * resolution);
    } else {
      dust.setTransform(ds, 0, 0, ds, 0, 0);
      drawDust(dust, shape, cell, `${site.seed}|${idx}`);
    }
    meter.current ??= document.createElement("canvas");
    meter.current.width = heap ? Math.round((heap.w / CELL_PX) * METER_SCALE) : shape.w * METER_SCALE;
    meter.current.height = heap ? Math.round((heap.h / CELL_PX) * METER_SCALE) : shape.h * METER_SCALE;
    dustTotal.current = dustAlpha(dustRef.current, meter.current);
    for (let k = 0; k < 80 && dustCells > 0 && measure() < savedPercent; k++) {
      eraseGhostStroke(dust, shape, cell, `${site.seed}|${idx}`, k);
    }
  }, [shape, cell, rarity, site.seed, idx, width, height, dpr, heap]); // eslint-disable-line react-hooks/exhaustive-deps

  const sprite = sprites.dirty ?? sprites.clean;
  useEffect(() => {
    const base = baseRef.current?.getContext("2d");
    if (!base || !sprite) return;
    base.setTransform(dpr, 0, 0, dpr, 0, 0);
    base.clearRect(0, 0, width, height);
    drawItem(base, shape, cell, rarity, sprite, item.rot);
  }, [sprite]); // eslint-disable-line react-hooks/exhaustive-deps

  const tickFx = useRef<(time: number) => void>(() => undefined);
  const lastTime = useRef(0);
  tickFx.current = (time) => {
    const ctx = fxRef.current?.getContext("2d");
    if (!ctx) return;
    const dt = Math.min(50, time - (lastTime.current || time));
    lastTime.current = time;
    particles.current = stepParticles(particles.current, dt);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, fxSize.w, fxSize.h);
    const stage = stageRef.current!.getBoundingClientRect();
    const canvas = fxRef.current!.getBoundingClientRect();
    const x = stage.left - canvas.left, y = stage.top - canvas.top;
    ctx.translate(x, y);
    drawParticles(ctx, particles.current, { left: -x, top: -y, right: fxSize.w - x, bottom: fxSize.h - y });
    if (particles.current.length > 0) raf.current = requestAnimationFrame((n) => tickFx.current(n));
    else {
      raf.current = 0;
      lastTime.current = 0;
    }
  };
  const emit = (...ps: Particle[]) => {
    if (reduceMotion) return;
    particles.current.push(...ps);
    if (!raf.current) raf.current = requestAnimationFrame((n) => tickFx.current(n));
  };

  useEffect(
    () => () => {
      brush.current?.stop();
      cancelAnimationFrame(raf.current);
    },
    [],
  );

  useEffect(() => {
    if (!finished) return;
    const unlock = window.setTimeout(() => setLocked(false), ITEM_SHINE.durationMs);
    const close = window.setTimeout(onClose, ITEM_SHINE.durationMs + ITEM_SHINE.closeDelayMs);
    return () => { window.clearTimeout(unlock); window.clearTimeout(close); };
  }, [finished, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [locked, onClose]);

  const point = (e: React.PointerEvent) => {
    const rect = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const particleColors = (groundId: string): string[] => {
    const base = eventsData.ground[groundId]!.color;
    return [shade(base, -0.1), shade(base, -0.32)];
  };

  const bitImages = (groundId: string) => debrisArt(groundId).map((n) => flatImage(n)!);

  const puff = (at: Pt, dir: Pt, style: CleanStyle, groundId: string) => {
    const rng = Math.random;
    const colors = particleColors(groundId);
    const bits = bitImages(groundId);
    const bit = () => bits[Math.floor(rng() * bits.length)]!;
    const bitSize = () => BIT_SIZE[style][0] + rng() * (BIT_SIZE[style][1] - BIT_SIZE[style][0]);
    const px = at.x;
    const py = at.y;
    const n = style === "scrape" ? 1 + Math.floor(rng() * 2) : 2 + Math.floor(rng() * 2);
    const ps: Particle[] = [];
    for (let i = 0; i < n; i++) {
      const x = px + (rng() - 0.5) * cell * 0.4;
      const y = py + (rng() - 0.5) * cell * 0.4;
      const color = colors[Math.floor(rng() * colors.length)]!;
      if (style === "sweep" && bits.length && rng() < SAND_BITS) {
        ps.push({ kind: "chunk", x, y, vx: dir.x * 0.09 + (rng() - 0.5) * 0.1, vy: -0.06 - rng() * 0.07, g: 0.0016, age: 0, life: 420 + rng() * 220, size: bitSize(), color, rot: rng() * 6, vr: (rng() - 0.5) * 0.012, img: bit() });
      } else if (style === "sweep") {
        ps.push({ kind: "dust", x, y, vx: dir.x * 0.1 + (rng() - 0.5) * 0.12, vy: -0.04 - rng() * 0.08 + dir.y * 0.05, g: 0.0008, age: 0, life: 380 + rng() * 260, size: 1.5 + rng() * 3, color });
      } else if (style === "scrape" && bits.length) {
        ps.push({ kind: "chunk", x, y, vx: (rng() - 0.5) * 0.06, vy: -0.04 - rng() * 0.05, g: 0.0026, age: 0, life: 600 + rng() * 300, size: bitSize(), color, rot: rng() * 6, vr: (rng() - 0.5) * 0.005, img: bit() });
      } else if (style === "scrape") {
        ps.push({ kind: "dust", x, y, vx: (rng() - 0.5) * 0.05, vy: -0.03 - rng() * 0.04, g: 0.0024, age: 0, life: 650 + rng() * 350, size: 3 + rng() * 3.5, color });
      } else {
        ps.push({
          kind: "chunk", x, y, vx: -dir.x * 0.04 + (rng() - 0.5) * 0.16, vy: -0.08 - rng() * 0.1, age: 0, life: 450 + rng() * 250,
          size: bits.length ? bitSize() : 3 + rng() * 4, color, rot: rng() * 6, vr: (rng() - 0.5) * 0.02, img: bits.length ? bit() : undefined,
        });
      }
    }
    emit(...ps);
  };

  const celebrate = () => {
    const rng = Math.random;
    const cx = width / 2;
    const cy = height / 2;
    const ps: Particle[] = [];
    for (let i = 0; i < 26; i++) {
      const kind = shape.kinds[i % shape.kinds.length]!;
      const ground = eventsData.ground[kind]!;
      const bits = bitImages(kind);
      const img = bits.length ? bits[Math.floor(rng() * bits.length)] : undefined;
      const a = rng() * Math.PI * 2;
      const speed = 0.05 + rng() * 0.16;
      const base = {
        x: cx + (rng() - 0.5) * width * 0.8,
        y: cy + (rng() - 0.5) * height * 0.8,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - 0.05,
        age: 0,
        color: ((cs) => cs[Math.floor(rng() * cs.length)]!)(particleColors(shape.kinds[i % shape.kinds.length]!)),
      };
      if (img && (ground.clean_style !== "sweep" || rng() < SAND_BITS)) {
        const [lo, hi] = BIT_SIZE[ground.clean_style];
        ps.push({ ...base, kind: "chunk", life: 600 + rng() * 400, size: lo + rng() * (hi - lo), rot: rng() * 6, vr: (rng() - 0.5) * 0.02, img, g: ground.clean_style === "scrape" ? 0.0026 : undefined });
      } else if (ground.clean_style === "remove") {
        ps.push({ ...base, kind: "chunk", life: 600 + rng() * 400, size: 4 + rng() * 6, rot: rng() * 6, vr: (rng() - 0.5) * 0.02 });
      } else if (ground.clean_style === "scrape") {
        ps.push({ ...base, kind: "dust", g: 0.0024, life: 700 + rng() * 500, size: 4 + rng() * 5 });
      } else {
        ps.push({ ...base, kind: "dust", life: 500 + rng() * 400, size: 2 + rng() * 4 });
      }
    }
    const sparks = 5 + rarityIndex * 3;
    for (let i = 0; i < sparks; i++) {
      const a = (Math.PI * 2 * i) / sparks + rng() * 0.5;
      const speed = 0.06 + rng() * 0.12;
      ps.push({
        kind: "spark",
        x: cx,
        y: cy,
        vx: Math.cos(a) * speed * (width / 160 + 0.6),
        vy: Math.sin(a) * speed * (height / 160 + 0.6) - 0.04,
        age: 0,
        life: 650 + rng() * 350,
        size: 5 + rng() * 6,
        color: i % 3 === 0 ? "#ffffff" : rarityIndex >= 2 ? rarity : "#f7d774",
      });
    }
    const rings = rarityIndex >= 2 ? rarityIndex - 1 : 0;
    for (let i = 0; i < rings; i++) {
      ps.push({ kind: "ring", x: cx, y: cy, age: -i * 140, life: 600, size: Math.max(width, height) * 0.6, color: rarity });
    }
    emit(...ps);
  };

  const bump = (strong: boolean) => {
    if (reduceMotion || !stageRef.current?.animate) return;
    const peak = strong ? 1.1 : 1.04;
    const tilt = strong ? 2.5 : 0;
    stageRef.current.animate(
      [
        { transform: "scale(1) rotate(0deg)" },
        { transform: `scale(${peak}) rotate(${tilt}deg)`, offset: 0.4 },
        { transform: `scale(1) rotate(${-tilt / 2}deg)`, offset: 0.75 },
        { transform: "scale(1) rotate(0deg)" },
      ],
      { duration: strong ? 380 : 170, easing: "ease-out" },
    );
  };

  const finish = () => {
    stroke.current = null;
    suppressClose.current = true;
    brush.current?.stop();
    brush.current = null;
    const r = useGame.getState().cleanProgress(idx, CLEAN_DONE);
    if (!r?.ok) return;
    sent.current = CLEAN_DONE;
    percentRef.current = CLEAN_DONE;
    finishedRef.current = true;
    setHintChunk(null);
    setFinished(true);
    setLocked(true);
    EventBus.emit(GameEvents.ItemCleaned, idx);
    celebrate();
    bump(true);
    if (soundOn()) cleanDone(rarityIndex);
    vibrate([18, 40, 30 + rarityIndex * 12], soundOn());
  };

  const onProgress = (next: number) => {
    const prev = percentRef.current;
    if (finished || next <= prev) return;
    if (next >= CLEAN_DONE) return finish();
    percentRef.current = next;
    if (Math.floor(next / MILESTONE) > Math.floor(prev / MILESTONE)) {
      bump(false);
      if (soundOn()) strokeTick(next / CLEAN_DONE);
      vibrate(12, soundOn());
    }
  };

  const nearestDust = (p: Pt): { ground: string; style: CleanStyle; dist: number } | null => {
    let best: { ground: string; style: CleanStyle; dist: number } | null = null;
    for (const [key, ground] of shape.grounds) {
      if (!hasDust(ground)) continue;
      const [x, y] = key.split(",").map(Number) as [number, number];
      const dist = Math.hypot(Math.max(x * cell - p.x, 0, p.x - (x + 1) * cell), Math.max(y * cell - p.y, 0, p.y - (y + 1) * cell));
      if (!best || dist < best.dist) best = { ground, style: eventsData.ground[ground]!.clean_style, dist };
    }
    return best;
  };

  const onDown = (e: React.PointerEvent) => {
    if (stroke.current) return;
    outside.current = !panelRef.current?.contains(e.target as Node);
    suppressClose.current = false;
    if (finished) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = point(e);
    const now = performance.now();
    stroke.current = { id: e.pointerId, finger: p, tool: p, stamp: p, time: now, length: 0, spawned: 0, measured: now, travelled: 0, hintTravel: 0 };
    brush.current?.stop();
    brush.current = startBrush(percentRef.current / CLEAN_DONE);
  };

  const onMove = (e: React.PointerEvent) => {
    const d = stroke.current;
    const ctx = dustRef.current?.getContext("2d");
    if (!d || !ctx || e.pointerId !== d.id) return;
    const f = point(e);
    const travel = Math.hypot(f.x - d.finger.x, f.y - d.finger.y);
    d.travelled += travel;
    d.finger = f;
    const near = nearestDust(f);
    const style = near?.style ?? "sweep";
    const def = near ? cleanDefOf(gear, near.ground) : eventsData.clean.styles.sweep;
    const prev = d.tool;
    const to = { x: prev.x + (f.x - prev.x) * def.follow, y: prev.y + (f.y - prev.y) * def.follow };
    const dusty = !!meter.current && dustOnStroke(dustRef.current!, meter.current, prev, to, cell * def.brush / 2,
      heap ? { x: heap.ox * hs, y: heap.oy * hs, w: heap.w * hs, h: heap.h * hs } : { x: 0, y: 0, w: width, h: height });
    eraseStroke(ctx, d, to, style, def, cell);
    const dist = Math.hypot(to.x - prev.x, to.y - prev.y);
    const now = performance.now();
    const over = near !== null && near.dist <= (cell * def.brush) / 2;
    if (dustReady.current && over) {
      d.hintTravel += travel;
      if (d.hintTravel >= CHUNK_GUIDE.repeatStrokePx) {
        const target = chunksRef.current.findLast((c) => !c.removed && (c.ground === "limestone" || c.ground === "shell_grit"));
        if (target) setHintChunk(target.i);
      }
    }
    brush.current?.move(dist / Math.max(1, now - d.time), dist, dusty && near ? near.ground : null);
    d.length += dusty ? dist : 0;
    while (dusty && near && dist > 0 && d.length - d.spawned > PUFF_STEP[style]) {
      d.spawned += PUFF_STEP[style];
      puff(to, { x: (to.x - prev.x) / dist, y: (to.y - prev.y) / dist }, style, near.ground);
    }
    d.time = now;
    if (now - d.measured >= MEASURE_MS) {
      d.measured = now;
      onProgress(measure());
    }
  };

  const onUp = (e: React.PointerEvent) => {
    const d = stroke.current;
    if (!d || e.pointerId !== d.id) return;
    stroke.current = null;
    suppressClose.current = d.travelled > STROKE_PX;
    brush.current?.stop();
    brush.current = null;
    if (finished) return;
    onProgress(measure());
    persist();
  };

  const persist = () => {
    if (!finishedRef.current && percentRef.current > sent.current) {
      const r = useGame.getState().cleanProgress(idx, percentRef.current);
      if (r?.ok) sent.current = percentRef.current;
    }
  };

  const grab = (e: React.PointerEvent<HTMLCanvasElement>, c: Chunk) => {
    e.stopPropagation();
    outside.current = false;
    suppressClose.current = true;
    if (finished || c.removed || drag.current || stroke.current) return;
    setHintChunk(null);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, c, el: e.currentTarget, sx: e.clientX, sy: e.clientY, cx: c.x, cy: c.y };
    setDraggingChunk(c.i);
    chunkSound(c.ground, "grab");
  };

  const dragMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    e.stopPropagation();
    d.c.x = d.cx + e.clientX - d.sx;
    d.c.y = d.cy + e.clientY - d.sy;
    d.el.style.transform = chunkTransform(d.c);
  };

  const release = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    e.stopPropagation();
    drag.current = null;
    setDraggingChunk(null);
    if (overItem(d.c, shape, cell) > CHUNK_OFF) return;
    d.c.removed = true;
    setChunks((list) => [...list]);
    chunkSound(d.c.ground, "drop");
    vibrate(10, soundOn());
    onProgress(measure());
    persist();
  };
  const chunkHandlers = (c: Chunk): ChunkHandlers => ({
    onPointerDown: (e) => grab(e, c),
    onPointerMove: dragMove,
    onPointerUp: release,
    onPointerCancel: release,
  });

  const armed = useArmed(350);
  const tryClose = () => {
    if (armed && !locked) onClose();
  };
  useBack(true, tryClose);
  const onBackdropClick = () => {
    if (!outside.current || suppressClose.current) return;
    tryClose();
  };

  return (
    <div className="modal-backdrop clean-backdrop" style={{ "--clean-frame-size": `${cleanFrameSize()}px`, "--soil-ink": soilTheme().ink, "--soil-ink-soft": soilTheme().softInk } as CSSProperties} onClick={onBackdropClick} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <ModalFrame frameRef={panelRef} frameClass="clean-frame" className="clean-panel" background={<SoilSheet />} onClose={tryClose} role="dialog" label={t("clean.title")}>
        <div className="clean-box" style={{ width: box.w, height: box.h, visibility: waiting ? "hidden" : undefined }}>
        <div className="clean-stage-wrap" style={{ width, height }}>
          <div ref={stageRef} className="clean-stage" style={{ width, height }}>
            <canvas ref={baseRef} width={width * dpr} height={height * dpr} style={{ width, height }} />
            <ItemShine source={baseRef} active={finished} reduced={reduceMotion} width={width} height={height} dpr={dpr} />
            <canvas
              ref={dustRef}
              className={["clean-dust", finished && "fading"].filter(Boolean).join(" ")}
              width={heap ? heap.w * flatRes : width * dpr}
              height={heap ? heap.h * flatRes : height * dpr}
              style={heap ? { inset: "auto", left: heap.ox * hs, top: heap.oy * hs, width: heap.w * hs, height: heap.h * hs, filter: HEAP_DROP } : { width, height }}
            />
            {chunks.map((c) => (
              <ChunkView key={c.i} c={c} seed={seedKey} dpr={dpr} cell={cell} handlers={chunkHandlers(c)} ghost={c.i === hintChunk ? ghostTravel : undefined} dragging={c.i === draggingChunk} />
            ))}
          </div>
        </div>
        </div>
      </ModalFrame>
      <canvas ref={fxRef} className="clean-fx" aria-hidden="true" width={fxSize.w * dpr} height={fxSize.h * dpr} style={{ width: fxSize.w, height: fxSize.h }} />
    </div>
  );
}

export function CleanModal() {
  const idx = useGame((s) => s.cleaning);
  const site = useGame((s) => (s.sortie ? s.save?.sites[s.sortie.siteId] : undefined));
  const close = useGame((s) => s.closeClean);
  if (idx === null || !site) return null;
  return <CleanView key={idx} idx={idx} site={site} onClose={close} />;
}
