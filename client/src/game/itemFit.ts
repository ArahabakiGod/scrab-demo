
export const SPRITE_PAD = 0.065;

export function spriteScale(srcW: number, srcH: number, rot: number, boxW: number, boxH: number, cell: number, size: number): number {
  const odd = rot % 2 === 1;
  const rw = odd ? srcH : srcW;
  const rh = odd ? srcW : srcH;
  const pad = 2 * SPRITE_PAD * cell;
  return Math.min((boxW * cell - pad) / rw, (boxH * cell - pad) / rh) * size;
}

export const ITEM_TILT = 0.8;
