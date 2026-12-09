
export const CRACK_STEPS = 3;
export const CRACK_VARIANTS = 4;

export function crackStage(done: number, taps: number): number {
  if (done <= 0 || taps <= 1) return 0;
  return Math.min(1, done / (taps - 1));
}

export function crackStep(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return CRACK_STEPS;
  return Math.min(CRACK_STEPS - 1, 1 + Math.floor(v * (CRACK_STEPS - 1)));
}

export function crackName(ground: string, n: number, step: number): string {
  return `crack_${ground}_${n}_${step}`;
}

export interface CrackDecal {
  img: CanvasImageSource & { width: number; height: number };
  mirror: boolean;
}
