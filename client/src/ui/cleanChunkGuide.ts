export const CHUNK_GUIDE = { repeatStrokePx: 64, clearance: 18, bend: 0.16, opacity: 0.5, cycleMs: 2000 };

export function chunkGhostTravel(chunk: { x: number; y: number; h: number }, width: number, height: number) {
  const endY = chunk.y <= height / 2 ? -chunk.h / 2 - CHUNK_GUIDE.clearance : height + chunk.h / 2 + CHUNK_GUIDE.clearance;
  const y = endY - chunk.y;
  return { x: 0, y, bend: Math.abs(y) * CHUNK_GUIDE.bend * (chunk.x <= width / 2 ? 1 : -1) };
}
