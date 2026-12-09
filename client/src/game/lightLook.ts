
export const LAMP = { tint: 0.45, core: 0.18, halo: 0.22, haloR: 0.5, flickerMs: 90 };

export const FLICKER = { radius: 0.5 };

export function lampWobble(step: number, i: number, flicker: number | undefined): { power: number; radius: number } {
  if (!flicker) return { power: 1, radius: 1 };
  const n = 0.6 * Math.sin(step * 1.7 + i * 3.1) + 0.4 * Math.sin(step * 0.73 + i);
  return { power: Math.max(0, 1 + flicker * n), radius: 1 + flicker * FLICKER.radius * n };
}

export const CAMP_LIGHTS: Record<string, { at: [number, number]; r: number; color: string; power: number; flicker: number }> = {
  campfire: { at: [0.5, 0.55], r: 260, color: "#FFB35C", power: 0.9, flicker: 0.06 },
  campfire_b: { at: [0.5, 0.55], r: 260, color: "#FFB35C", power: 0.9, flicker: 0.06 },
  lantern: { at: [0.5, 0.45], r: 170, color: "#FFD58A", power: 0.75, flicker: 0.02 },
};
