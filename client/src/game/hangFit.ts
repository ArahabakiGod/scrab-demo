import type { Placement } from "@scrab/shared/home";
import type { ItemTraits } from "@scrab/shared/traits";

export interface HangExtent {
  w: number;
  h: number;
}

type ExtentOf = (itemId: string, traits: ItemTraits | undefined) => HangExtent | null;

let extentOf: ExtentOf | null = null;

export function setHangFit(fn: ExtentOf | null): void {
  extentOf = fn;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

export function hangSpan(itemId: string, traits: ItemTraits | undefined, angle: number): { drop: number; rise: number } {
  const e = extentOf?.(itemId, traits);
  if (!e) return { drop: 0, rise: 0 };
  const turn = rad(angle);
  let low = -Infinity;
  let high = Infinity;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const y = e.h / 2 + (sx * e.w * Math.sin(turn)) / 2 + (sy * e.h * Math.cos(turn)) / 2;
      low = Math.max(low, y);
      high = Math.min(high, y);
    }
  }
  return { drop: Math.max(0, low), rise: Math.max(0, -high) };
}

type HangLike = Pick<Placement, "itemId" | "angle" | "traits"> & { scale?: number };
type Over = { angle?: number; scale?: number };

const spanOf = (p: HangLike, over: Over) => {
  const s = hangSpan(p.itemId, p.traits, over.angle ?? p.angle);
  const k = over.scale ?? p.scale ?? 1;
  return { drop: s.drop * k, rise: s.rise * k };
};

export function hangClampY(p: HangLike, y: number, wall: number, over: Over = {}): number {
  const { drop, rise } = spanOf(p, over);
  return Math.min(Math.max(y, drop), Math.max(drop, wall - rise));
}

export function hangContact(p: HangLike, y: number, wall: number, over: Over, eps: number): { floor: boolean; top: boolean } {
  const { drop, rise } = spanOf(p, over);
  const at = hangClampY(p, y, wall, over);
  return { floor: drop > 0 && at - drop < eps, top: rise > 0 && wall - rise - at < eps };
}

export function hangMaxScale(p: HangLike, wall: number, floor: number): number {
  const { drop, rise } = hangSpan(p.itemId, p.traits, p.angle);
  return drop + rise > 0 ? Math.max(floor, Math.floor((wall / (drop + rise)) * 100 + 1e-6) / 100) : Infinity;
}
