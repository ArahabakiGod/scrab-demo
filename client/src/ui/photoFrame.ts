
export interface FrameBox {
  left: number;
  top: number;
  w: number;
  h: number;
}

export const FRAME_FULL: FrameBox = { left: 0, top: 0, w: 1, h: 1 };

export const FRAME_MIN = 0.3;

export type Handle = "tl" | "tr" | "bl" | "br" | "t" | "b" | "l" | "r";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function minSize(w: number, h: number): { w: number; h: number } {
  return { w: FRAME_MIN, h: Math.min(1, (FRAME_MIN * Math.max(1, w)) / Math.max(1, h)) };
}

export function fitBox(b: FrameBox, w: number, h: number): FrameBox {
  const min = minSize(w, h);
  const bw = clamp(b.w, min.w, 1);
  const bh = clamp(b.h, min.h, 1);
  return { w: bw, h: bh, left: clamp(b.left, 0, 1 - bw), top: clamp(b.top, 0, 1 - bh) };
}

export function moveBox(b: FrameBox, dx: number, dy: number, w: number, h: number): FrameBox {
  return fitBox({ ...b, left: b.left + dx / Math.max(1, w), top: b.top + dy / Math.max(1, h) }, w, h);
}

export function scaleBox(b: FrameBox, handle: Handle, dx: number, dy: number, w: number, h: number): FrameBox {
  const min = minSize(w, h);
  let left = b.left;
  let top = b.top;
  let right = b.left + b.w;
  let bottom = b.top + b.h;
  if (handle.includes("l")) left = clamp(left + dx / Math.max(1, w), 0, right - min.w);
  if (handle.includes("r")) right = clamp(right + dx / Math.max(1, w), left + min.w, 1);
  if (handle.includes("t")) top = clamp(top + dy / Math.max(1, h), 0, bottom - min.h);
  if (handle.includes("b")) bottom = clamp(bottom + dy / Math.max(1, h), top + min.h, 1);
  return { left, top, w: right - left, h: bottom - top };
}
