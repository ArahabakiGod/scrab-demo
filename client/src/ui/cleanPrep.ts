import { artUrl } from "../game/artUrl";
import { paletteOf, pieceTraits } from "@scrab/shared/traits";
import { eventsData } from "@scrab/shared/data";
import { dustGround, dustGrounds, type SiteLayout, type SiteState } from "@scrab/shared/digsite";
import { siteLayout } from "@scrab/shared/sortie";
import { FLAT_SCALE } from "../game/flatGround";
import { LUMP_MIX, renderFlatHeap, TEXTURED, tiledMaterial } from "../game/flatHeap";
import { flatImage } from "../game/flatArt";
import { CELL_PX } from "../game/groundField";
import { buildHeap, FLAT_HEAP, type Heap, type HeapCell } from "../game/heap";
import type { HeapJob } from "../game/heapWorker";
import { spriteSilhouette } from "../game/heapSilhouette";
import manifest from "../game/artManifest.json";
import { toneColor } from "../game/palette";
import { itemSpriteName } from "../game/itemLook";
import { tintedUrl } from "./ItemSprite";

export const CLEAN_FRAME_W = 440;
const CLEAN_ITEM_FILL = 0.76;
export const CLEAN_ITEM_SIZE = 1;
const CLEAN_BOX = { backdropPad: 16, screenW: 0.94, screenH: 0.86, pad: 72, aspect: 0.9 };

export function cleanFrameSize(): number {
  return Math.floor(Math.min((window.innerWidth - CLEAN_BOX.backdropPad * 2) * CLEAN_BOX.screenW, CLEAN_FRAME_W, window.innerHeight * CLEAN_BOX.screenH));
}

export const HEAP_TEX_CELLS: Record<string, number> = { default: 1.6, shell_grit: 2.1 };
const CACHE_LIMIT = 8;

export interface Shape {
  cells: Set<string>;
  grounds: Map<string, string>;
  kinds: string[];
  w: number;
  h: number;
}

export function itemShape(layout: SiteLayout, idx: number): Shape {
  const pts = layout.items[idx]!.cells.map((c) => ({ x: c % layout.w, y: Math.floor(c / layout.w) }));
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  return {
    cells: new Set(pts.map((p) => `${p.x - minX},${p.y - minY}`)),
    grounds: new Map(layout.items[idx]!.cells.map((c, i) => [`${pts[i]!.x - minX},${pts[i]!.y - minY}`, dustGround(layout, idx, c)])),
    kinds: dustGrounds(layout, idx),
    w: Math.max(...pts.map((p) => p.x)) - minX + 1,
    h: Math.max(...pts.map((p) => p.y)) - minY + 1,
  };
}

export function stageBox(): { w: number; h: number } {
  const w = Math.max(1, cleanFrameSize() - CLEAN_BOX.pad);
  return { w, h: Math.max(1, Math.floor(w * CLEAN_BOX.aspect)) };
}

export function cellSize(shape: Shape): number {
  const box = stageBox();
  return Math.max(1, Math.floor((Math.min(box.w, box.h) * CLEAN_ITEM_FILL) / Math.max(shape.w, shape.h)));
}

export const cleanDpr = () => Math.min(window.devicePixelRatio || 1, 2);

export const flatResOf = (cell: number) => Math.max(FLAT_SCALE, Math.round((cell * cleanDpr()) / CELL_PX));

export const hasDust = (ground: string) => eventsData.ground[ground]!.dust !== false;

export function hasSprite(style: string, itemId: string): boolean {
  return ((manifest as Record<string, string[]>)[style] ?? []).includes(`item_${itemId}`);
}


export interface CleanSprites {
  clean?: HTMLImageElement;
  dirty?: HTMLImageElement;
}

const spriteCache = new Map<string, { promise: Promise<CleanSprites>; value?: CleanSprites }>();

export function loadCleanSprites(style: string, itemId: string, seed: string, idx: number): { promise: Promise<CleanSprites>; value?: CleanSprites } {
  const key = `${style}|${itemId}|${seed}|${idx}`;
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const entry: { promise: Promise<CleanSprites>; value?: CleanSprites } = { promise: Promise.resolve({}) };
  const out: CleanSprites = {};
  const look = pieceTraits(itemId, seed, idx, 0);
  const hex = toneColor(paletteOf(itemId), look?.tone);
  const loads = (["clean", "dirty"] as const).map((kind) => {
    const name = itemSpriteName(itemId, look, kind === "dirty", (key) => hasSprite(style, key.slice("item_".length)));
    if (!hasSprite(style, name.slice("item_".length))) return Promise.resolve();
    const url = artUrl(style, name);
    return new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        out[kind] = img;
        resolve();
      };
      img.onerror = () => resolve();
      const tinted = hex ? tintedUrl(url, hex) : url;
      if (typeof tinted === "string") img.src = tinted;
      else void tinted.then((u) => (img.src = u), () => resolve());
    });
  });
  entry.promise = Promise.all(loads).then(() => (entry.value = out));
  spriteCache.set(key, entry);
  if (spriteCache.size > CACHE_LIMIT * 2) spriteCache.delete(spriteCache.keys().next().value!);
  return entry;
}


export function buildCleanHeap(shape: Shape, seedKey: string, sprites: CleanSprites, rot: number): Heap {
  const cells: HeapCell[] = [...shape.cells].map((key) => {
    const [x, y] = key.split(",").map(Number) as [number, number];
    return { x, y, ground: shape.grounds.get(key)! };
  });
  const clean = sprites.clean ?? sprites.dirty;
  const sil = clean ? spriteSilhouette(clean, rot, shape.w, shape.h, CLEAN_ITEM_SIZE) : null;
  return buildHeap(cells, seedKey, (g) => eventsData.ground[g]!.color, FLAT_HEAP, sil ?? undefined);
}

export interface PreparedHeap {
  heap: Heap;
  rgba: Uint8ClampedArray;
  sprites: CleanSprites;
}

export function cleanKey(site: SiteState, idx: number, style: string, flatRes: number): string {
  return `${site.eventId}|${site.seed}|${idx}|${style}|${flatRes}`;
}

const heapCache = new Map<string, Promise<PreparedHeap>>();
const ready = new Map<string, PreparedHeap>();

export function takePrepared(key: string): PreparedHeap | undefined {
  return ready.get(key);
}

let worker: Worker | null | undefined;
let jobSeq = 0;
const jobs = new Map<number, { resolve: (rgba: Uint8ClampedArray) => void; local: () => Uint8ClampedArray }>();

function heapWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("../game/heapWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; rgba: Uint8ClampedArray }>) => {
      jobs.get(e.data.id)?.resolve(e.data.rgba);
      jobs.delete(e.data.id);
    };
    worker.onerror = () => {
      worker = null;
      for (const [id, j] of jobs) {
        jobs.delete(id);
        setTimeout(() => j.resolve(j.local()), 0);
      }
    };
  } catch {
    worker = null;
  }
  return worker;
}

function renderHeapPixels(heap: Heap, flatRes: number, seedKey: string): Promise<Uint8ClampedArray> {
  const W = heap.w * flatRes;
  const H = heap.h * flatRes;
  const tile = (g: string) => (HEAP_TEX_CELLS[g] ?? HEAP_TEX_CELLS.default!) * CELL_PX * flatRes;
  const materials = heap.kinds.map((g) => {
    const img = flatImage(`heaptex_${g}`);
    return img ? tiledMaterial(img, W, H, tile(g), `${seedKey}|${g}`) : null;
  });
  const job: Omit<HeapJob, "id"> = {
    heap,
    scale: flatRes,
    seed: seedKey,
    materials,
    priorities: heap.kinds.map((g) => eventsData.ground[g]!.hardness),
    skip: heap.kinds.map((g) => !hasDust(g)),
    colors: heap.kinds.map((g) => eventsData.ground[g]!.color),
    tilePx: HEAP_TEX_CELLS.default! * CELL_PX * flatRes,
    look: { textured: TEXTURED, lumpMix: LUMP_MIX },
  };
  const w = heapWorker();
  const local = () =>
    renderFlatHeap(heap, 1, flatRes, seedKey, (g) => eventsData.ground[g]!.color, {
      skip: (g) => !hasDust(g),
      shadow: false,
      material: (g) => materials[heap.kinds.indexOf(g)] ?? undefined,
      priority: (g) => eventsData.ground[g]!.hardness,
      tilePx: job.tilePx,
    }, FLAT_HEAP);
  if (!w) return new Promise((resolve) => setTimeout(() => resolve(local()), 0));
  const id = ++jobSeq;
  return new Promise((resolve) => {
    jobs.set(id, { resolve, local });
    w.postMessage({ ...job, id } satisfies HeapJob);
  });
}

export function prepareClean(site: SiteState, idx: number, style: string): Promise<PreparedHeap> | null {
  const layout = siteLayout(site);
  const item = layout.items[idx];
  if (!item) return null;
  const shape = itemShape(layout, idx);
  const flatRes = flatResOf(cellSize(shape));
  const key = cleanKey(site, idx, style, flatRes);
  const hit = heapCache.get(key);
  if (hit) return hit;
  const seedKey = `${site.seed}|${idx}`;
  const promise = loadCleanSprites(style, item.itemId, site.seed, idx).promise.then(async (sprites) => {
    const heap = buildCleanHeap(shape, seedKey, sprites, item.rot);
    const rgba = await renderHeapPixels(heap, flatRes, seedKey);
    const done: PreparedHeap = { heap, rgba, sprites };
    ready.set(key, done);
    return done;
  });
  heapCache.set(key, promise);
  if (heapCache.size > CACHE_LIMIT) {
    const old = heapCache.keys().next().value!;
    heapCache.delete(old);
    ready.delete(old);
  }
  return promise;
}
