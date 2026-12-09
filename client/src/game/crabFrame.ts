
export const CRAB_FRAME = { width: 512, height: 448, top: 96 };

export function crabOrigin(source: { width: number; height: number }): number {
  return (CRAB_FRAME.top + CRAB_FRAME.width * source.height / source.width / 2) / CRAB_FRAME.height;
}
