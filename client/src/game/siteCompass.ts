import { createRng } from "@scrab/shared/rng";

export type Cardinal = "N" | "W" | "S" | "E";
export const CARDINALS: Cardinal[] = ["N", "W", "S", "E"];
export const OPPOSITE: Record<Cardinal, Cardinal> = { N: "S", W: "E", S: "N", E: "W" };
export const CARDINAL_SIDE = { N: "top", W: "left", S: "bottom", E: "right" } as const;
export const SITE_ENV = { pad: 24, spawn: 1.2 };

export function siteCompass(seed: string): { sea: Cardinal; spawn: Cardinal } {
  const sea = createRng(`compass|${seed}`).pick(CARDINALS);
  return { sea, spawn: OPPOSITE[sea] };
}

export function sidePoint(side: Cardinal, w: number, h: number, gap: number) {
  switch (side) {
    case "N": return { x: w / 2, y: -gap };
    case "S": return { x: w / 2, y: h + gap };
    case "W": return { x: -gap, y: h / 2 };
    case "E": return { x: w + gap, y: h / 2 };
  }
}
