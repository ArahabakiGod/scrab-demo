import { CELL_PX } from "./groundField";
import type { HeapSilhouette } from "./heap";
import { spriteScale } from "./itemFit";

const SUPERSAMPLE = 3;
const COVER_MIN = 0.18;
const ALPHA_MIN = 24;

export function spriteSilhouette(src: CanvasImageSource & { width: number; height: number }, rot: number, boxW: number, boxH: number, size: number, tilt = 1): HeapSilhouette | null {
  const W = boxW * CELL_PX;
  const H = boxH * CELL_PX;
  const big = document.createElement("canvas");
  big.width = W * SUPERSAMPLE;
  big.height = H * SUPERSAMPLE;
  const ctx = big.getContext("2d", { willReadFrequently: true })!;
  const k = spriteScale(src.width, src.height, rot, boxW, boxH, CELL_PX, size) * SUPERSAMPLE;
  ctx.translate(big.width / 2, big.height / 2);
  ctx.scale(1, tilt);
  ctx.rotate((rot * Math.PI) / 2);
  ctx.drawImage(src, (-src.width * k) / 2, (-src.height * k) / 2, src.width * k, src.height * k);
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, big.width, big.height).data;
  } catch {
    return null;
  }
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let n = 0;
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          if (data[((y * SUPERSAMPLE + sy) * big.width + x * SUPERSAMPLE + sx) * 4 + 3]! > ALPHA_MIN) n++;
        }
      }
      if (n / (SUPERSAMPLE * SUPERSAMPLE) >= COVER_MIN) mask[y * W + x] = 1;
    }
  }
  return { mask, w: W, h: H };
}
