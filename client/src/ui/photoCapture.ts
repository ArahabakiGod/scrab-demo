import type * as Phaser from "phaser";
import { allLights } from "../game/lights";
import { computeLook, type Look } from "../game/look";
import { applyTone, frostRadial, hazeAlphas, lightRadials, liveSky, rgbCss, shownOf, toneOf, type Radial, type Shown } from "../game/skyTone";
import { currentGame } from "../game/lifecycle";
import { useGame } from "../state/store";
import { worldHour, worldWeather } from "../state/world";

const FRAME_WAIT_MS = 1500;

const QUALITIES = [0.9, 0.82, 0.74, 0.66, 0.58, 0.5, 0.42, 0.34];
const SHRINK = 0.85;
const SIZE_MARGIN = 0.97;

export class PhotoError extends Error {}

const SAND_FALLBACK = "#e6d3a3";

function nextRender(game: Phaser.Game, draw: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      game.events.off("postrender", on);
      reject(new PhotoError("no frame"));
    }, FRAME_WAIT_MS);
    const on = () => {
      window.clearTimeout(timer);
      try {
        draw();
        resolve();
      } catch (e) {
        reject(e);
      }
    };
    // Phaser.Core.Events.POST_RENDER
    game.events.once("postrender", on);
  });
}

function drawLayer(out: CanvasRenderingContext2D, canvas: HTMLCanvasElement, frame: DOMRect) {
  const r = canvas.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return;
  const kx = canvas.width / r.width;
  const ky = canvas.height / r.height;
  out.drawImage(canvas, (frame.left - r.left) * kx, (frame.top - r.top) * ky, frame.width * kx, frame.height * ky, 0, 0, out.canvas.width, out.canvas.height);
}

function fillRadial(c: CanvasRenderingContext2D, g: Radial) {
  c.save();
  c.translate(g.x, g.y);
  c.scale(Math.max(1, g.rx), Math.max(1, g.ry));
  const grad = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const s of g.stops) grad.addColorStop(s.at, rgbCss(s.color, s.a));
  c.fillStyle = grad;
  c.fillRect(-1e5, -1e5, 2e5, 2e5);
  c.restore();
}

function drawSkyOver(out: CanvasRenderingContext2D, frame: DOMRect, root: DOMRect, look: Look, shown: Shown) {
  const k = out.canvas.width / frame.width;
  out.save();
  out.setTransform(k, 0, 0, k, (root.left - frame.left) * k, (root.top - frame.top) * k);
  out.beginPath();
  out.rect(0, 0, root.width, root.height);
  out.clip();
  const radials = lightRadials(look, shown, allLights(), root, liveSky.step, root.width, root.height);
  for (let i = radials.length - 1; i >= 0; i--) fillRadial(out, radials[i]!);
  const haze = hazeAlphas(shown);
  if (haze) {
    const g = out.createLinearGradient(0, 0, 0, root.height);
    g.addColorStop(0, rgbCss(haze.color, haze.top));
    g.addColorStop(1, rgbCss(haze.color, haze.bottom));
    out.fillStyle = g;
    out.fillRect(0, 0, root.width, root.height);
  }
  const frost = frostRadial(shown, root.width, root.height);
  if (frost) fillRadial(out, frost);
  out.restore();
}

function drawToned(out: CanvasRenderingContext2D, canvas: HTMLCanvasElement, frame: DOMRect, look: Look, shown: Shown, root: DOMRect) {
  const W = out.canvas.width;
  const H = out.canvas.height;
  const layer = document.createElement("canvas");
  layer.width = W;
  layer.height = H;
  const c = layer.getContext("2d", { willReadFrequently: true })!;
  drawLayer(c, canvas, frame);
  const tone = toneOf(shown, look.pool.r, root.width, root.height);
  if (tone.saturate !== null || tone.base) {
    const img = c.getImageData(0, 0, W, H);
    applyTone(img.data, tone);
    c.putImageData(img, 0, 0);
  }
  out.drawImage(layer, 0, 0);
}

export async function shootFrame(frame: DOMRect, maxSide: number): Promise<HTMLCanvasElement> {
  const game = currentGame();
  const canvas = game?.canvas;
  if (!game || !canvas) throw new PhotoError("no game");
  const root = document.querySelector<HTMLElement>(".sky")?.getBoundingClientRect() ?? canvas.getBoundingClientRect();
  const r = canvas.getBoundingClientRect();
  const kPix = canvas.width / Math.max(1, r.width);
  const fw = Math.max(1, frame.width);
  const fh = Math.max(1, frame.height);
  const scale = Math.min(Math.round(maxSide) / Math.max(fw, fh), kPix);
  const W = Math.max(16, Math.round(fw * scale));
  const H = Math.max(16, Math.round(fh * scale));
  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor || SAND_FALLBACK;
  ctx.fillRect(0, 0, W, H);

  const s = useGame.getState();
  const tz = s.save?.timezone.id ?? "UTC";
  const look = computeLook(worldHour(s.now, tz), worldWeather(s.now, tz), s.screen);
  const shown = liveSky.shown ?? shownOf(look);
  const fx = Array.from(document.querySelectorAll<HTMLCanvasElement>(".sky canvas.sky-fx"));
  await nextRender(game, () => {
    drawToned(ctx, canvas, frame, look, shown, root);
    if (fx[0]) drawLayer(ctx, fx[0], frame);
    drawSkyOver(ctx, frame, root, look, shown);
    if (fx[1]) drawLayer(ctx, fx[1], frame);
  });
  return out;
}

const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((resolve) => c.toBlob(resolve, type, q));

async function photoType(): Promise<string> {
  const probe = document.createElement("canvas");
  probe.width = probe.height = 1;
  return (await toBlob(probe, "image/webp", 0.5))?.type === "image/webp" ? "image/webp" : "image/jpeg";
}

export async function encodePhoto(canvas: HTMLCanvasElement, maxKb: number): Promise<Blob> {
  const limit = maxKb * 1024 * SIZE_MARGIN;
  const type = await photoType();
  let cur = canvas;
  for (let shrink = 0; shrink < 6; shrink++) {
    for (const q of QUALITIES) {
      const blob = await toBlob(cur, type, q);
      if (blob && blob.size <= limit) return blob;
    }
    const next = document.createElement("canvas");
    next.width = Math.max(16, Math.round(cur.width * SHRINK));
    next.height = Math.max(12, Math.round(cur.height * SHRINK));
    next.getContext("2d")!.drawImage(cur, 0, 0, next.width, next.height);
    cur = next;
  }
  throw new PhotoError("too big");
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(blob);
  });
}
