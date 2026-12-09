import type { ShadowLook } from "./look";
import type { Mat } from "./flatSprite";

export type ShadowView = "stand" | "lie" | "lamp" | "light" | "air" | "body" | "none";

export type ShadowFoot = [number, number, number, number];

export interface ShadowPart {
  base: [number, number][];
  z: [number, number];
  top?: [number, number];
}

export interface ShadowSpec {
  view: ShadowView;
  pivot?: [number, number];
  foot?: ShadowFoot;
  feet?: ShadowFoot[];
  band?: number;
  h?: number;
  parts?: ShadowPart[];
}

export const SHADOW_SPECS: Record<string, ShadowSpec> = {
  prop_tent: { view: "stand", pivot: [0.51, 0.77], foot: [0.51, 0.77, 0.41, 0.125] },
  prop_backpack: { view: "stand", pivot: [0.52, 0.9], foot: [0.52, 0.9, 0.38, 0.08] },
  prop_campfire: { view: "light", pivot: [0.5, 0.84], foot: [0.5, 0.84, 0.33, 0.08] },
  prop_campfire_b: { view: "light", pivot: [0.51, 0.84], foot: [0.51, 0.84, 0.33, 0.08] },
  prop_umbrella: { view: "stand", pivot: [0.5, 0.985], foot: [0.5, 0.985, 0.05, 0.02] },
  prop_mat: { view: "none" },
  prop_bucket: { view: "stand", pivot: [0.49, 0.895], foot: [0.49, 0.895, 0.255, 0.099] },
  prop_lean_to: { view: "stand", pivot: [0.53, 0.95], foot: [0.53, 0.95, 0.4, 0.03] },
  prop_lantern: { view: "lamp", pivot: [0.502, 0.853], foot: [0.502, 0.853, 0.3, 0.1], band: 0.22 },
  prop_crate: { view: "stand", pivot: [0.5, 0.78], foot: [0.5, 0.8, 0.47, 0.16] },
  prop_cooler: { view: "stand", pivot: [0.49, 0.8], foot: [0.48, 0.82, 0.45, 0.16] },
  prop_tripod: { view: "stand", pivot: [0.48, 0.89], foot: [0.515, 0.89, 0.4, 0.1] },
  prop_pot: { view: "none" },
  prop_table: { view: "stand", pivot: [0.5, 0.78], foot: [0.5, 0.8, 0.42, 0.16] },
  prop_flag: { view: "stand", pivot: [0.21, 0.86], foot: [0.21, 0.86, 0.19, 0.11] },
  prop_gull: { view: "air", pivot: [0.49, 0.62] },
  prop_gull_down: { view: "air", pivot: [0.53, 0.62] },
  prop_palm: { view: "stand", pivot: [0.39, 0.95], foot: [0.39, 0.95, 0.18, 0.04] },
  prop_bush: { view: "stand", pivot: [0.55, 0.88], foot: [0.55, 0.88, 0.33, 0.1] },
  prop_boulder: { view: "stand", pivot: [0.5, 0.86], foot: [0.5, 0.86, 0.46, 0.1] },
  crab: { view: "stand", pivot: [0.5, 0.86], foot: [0.5, 0.88, 0.47, 0.09] },
  amb_pier_1: { view: "lie", pivot: [0.5, 0.5], h: 0.06 },
  amb_pier_2: { view: "lie", pivot: [0.5, 0.5], h: 0.06 },
  amb_pier_end: { view: "lie", pivot: [0.5, 0.5], h: 0.05 },
  amb_rowboat: { view: "lie", pivot: [0.5, 0.88], foot: [0.5, 0.88, 0.42, 0.06], h: 0.1 },
  amb_anemone: { view: "lie", pivot: [0.425, 0.7], h: 0.25 },
  amb_barrel: { view: "stand", pivot: [0.496, 0.738] },
  amb_beachball: { view: "lie", pivot: [0.5, 0.95], h: 0.5 },
  amb_bottle: { view: "lie", pivot: [0.492, 0.809], foot: [0.494, 0.908, 0.42, 0.06], h: 0.22 },
  amb_buoy: { view: "stand", pivot: [0.365, 0.924], foot: [0.5, 0.92, 0.3, 0.05] },
  amb_burrow: { view: "lie", pivot: [0.532, 0.544], h: 0.25 },
  amb_grass: { view: "stand", pivot: [0.7, 0.921] },
  amb_grass_daisy: { view: "stand", pivot: [0.538, 0.871] },
  amb_grass_dead: { view: "stand", pivot: [0.59, 0.753] },
  amb_grass_pink: { view: "stand", pivot: [0.575, 0.938] },
  amb_gull_stand: { view: "stand", pivot: [0.582, 0.857], foot: [0.591, 0.894, 0.369, 0.087] },
  amb_pier_post: { view: "stand", pivot: [0.421, 0.869] },
  amb_sea_rock_1: { view: "stand", pivot: [0.514, 0.713] },
  amb_sea_rock_2: { view: "stand", pivot: [0.5, 0.651] },
  amb_seal: { view: "stand", pivot: [0.486, 0.819], foot: [0.476, 0.871, 0.485, 0.113] },
  amb_tumbleweed: { view: "lie", pivot: [0.5, 0.9], h: 0.4 },
  amb_urchin: { view: "lie", pivot: [0.495, 0.617], h: 0.25 },
  amb_lizard: { view: "lie", pivot: [0.5, 0.5], h: 0.05 },
  amb_lizard_walk_a: { view: "lie", pivot: [0.5, 0.5], h: 0.04 },
  amb_lizard_walk_b: { view: "lie", pivot: [0.5, 0.5], h: 0.04 },
  amb_lizard_dash_a: { view: "lie", pivot: [0.5, 0.5], h: 0.03 },
  amb_lizard_dash_b: { view: "lie", pivot: [0.5, 0.5], h: 0.03 },
  amb_lizard_crouch: { view: "lie", pivot: [0.5, 0.5], h: 0.05 },
  amb_lizard_look: { view: "lie", pivot: [0.5, 0.5], h: 0.05 },
  amb_seal_crouch: { view: "lie", pivot: [0.5, 0.9], foot: [0.5, 0.9, 0.42, 0.05], h: 0.2 },
  amb_seal_climb: { view: "lie", pivot: [0.5, 0.9], foot: [0.5, 0.9, 0.42, 0.05], h: 0.2 },
  amb_seal_launch: { view: "air", pivot: [0.5, 0.5] },
  amb_seal_fly: { view: "air", pivot: [0.5, 0.5] },
  amb_seal_dive: { view: "air", pivot: [0.5, 0.5] },
  amb_seal_surface: { view: "none" },
  amb_butterfly_orange: { view: "air", pivot: [0.5, 0.5] },
  amb_butterfly_blue: { view: "air", pivot: [0.5, 0.5] },
  item_scallop_shell: { view: "none" },
  item_decor_toy_boat: { view: "none" },
  item_decor_leaf_hammock: { view: "stand", pivot: [0.5, 0.97], foot: [0.5, 0.97, 0.46, 0.03] },
  item_decor_aquarium_jar: { view: "stand", pivot: [0.499, 0.896], foot: [0.499, 0.896, 0.376, 0.101] },
  item_decor_bottle_lamp: { view: "lie", pivot: [0.5, 0.97], foot: [0.5, 0.97, 0.48, 0.03], h: 0.3 },
  item_decor_cocktail_umbrella: { view: "lie", pivot: [0.5, 0.9], foot: [0.525, 0.9, 0.445, 0.08], h: 0.2 },
  item_decor_crab_statue: { view: "stand", pivot: [0.53, 0.87], foot: [0.525, 0.87, 0.445, 0.125] },
  item_decor_sandcastle_mold: { view: "stand", pivot: [0.5, 0.81], foot: [0.5, 0.81, 0.49, 0.18] },
  item_decor_flower_bouquet: { view: "lie", pivot: [0.5, 0.85], foot: [0.5, 0.85, 0.45, 0.03], h: 0.15 },
  item_decor_trophy_shell: { view: "stand", pivot: [0.5, 0.88], foot: [0.5, 0.88, 0.45, 0.1] },
};

export const CAST = { standLen: 1.4, lieLen: 1.0, lieMin: 0.35, far: 0.6, air: { squash: 0.45, alpha: 0.55 } };

export const SHADOW_RGB = [42, 33, 56] as const;

export function fitSpec(spec: ShadowSpec, fit: { x: number; y: number; w: number; h: number }, fw: number, fh: number): ShadowSpec {
  const u = (x: number) => (fit.x + x * fit.w) / fw;
  const v = (y: number) => (fit.y + y * fit.h) / fh;
  const out: ShadowSpec = { view: spec.view };
  if (spec.pivot) out.pivot = [u(spec.pivot[0]), v(spec.pivot[1])];
  const foot = (f: ShadowFoot): ShadowFoot => [u(f[0]), v(f[1]), (f[2] * fit.w) / fw, (f[3] * fit.h) / fh];
  if (spec.foot) out.foot = foot(spec.foot);
  if (spec.feet) out.feet = spec.feet.map(foot);
  if (spec.band !== undefined) out.band = (spec.band * fit.h) / fh;
  if (spec.h !== undefined) out.h = (spec.h * Math.max(fit.w, fit.h)) / Math.max(fw, fh);
  if (spec.parts) {
    out.parts = spec.parts.map((p) => ({
      base: p.base.map(([x, y]) => [u(x), v(y)] as [number, number]),
      z: [(p.z[0] * fit.h) / fh, (p.z[1] * fit.h) / fh],
      ...(p.top ? { top: p.top } : {}),
    }));
  }
  return out;
}

export function skew(s: ShadowLook, tilt: number): Mat {
  const L = Math.min(s.len, CAST.standLen);
  return [1, -L * s.dx, 0, -L * s.dy * tilt];
}

export function lieOffset(s: ShadowLook, tilt: number, h: number): { x: number; y: number } {
  const d = h * Math.max(CAST.lieMin, Math.min(s.len, CAST.lieLen));
  return { x: d * s.dx, y: d * s.dy * tilt };
}


export function feetOf(spec: ShadowSpec): ShadowFoot[] {
  return spec.feet ?? (spec.foot ? [spec.foot] : []);
}

export interface Pt {
  x: number;
  y: number;
}

export type ShadowProject = (x: number, y: number, z: number) => Pt;

export function sunProject(s: ShadowLook, tilt: number): ShadowProject {
  const L = Math.min(s.len, CAST.standLen);
  return (x, y, z) => ({ x: x + z * L * s.dx, y: y + z * L * s.dy * tilt });
}

export const LAMP_CAST = { max: 4 };

export function lampProject(lx: number, ly: number, h: number): ShadowProject {
  return (x, y, z) => {
    const k = z >= h ? LAMP_CAST.max : Math.min(LAMP_CAST.max, z / (h - z));
    return { x: x + (x - lx) * k, y: y + (y - ly) * k };
  };
}

export function centroid(pts: readonly (readonly [number, number])[]): [number, number] {
  let x = 0;
  let y = 0;
  for (const [u, v] of pts) {
    x += u;
    y += v;
  }
  const n = Math.max(1, pts.length);
  return [x / n, y / n];
}

export function partPoints(part: ShadowPart, w: number, h: number): { x: number; y: number; z: number }[] {
  const [cu, cv] = centroid(part.base);
  const [sx, sy] = part.top ?? [1, 1];
  const z0 = part.z[0] * h;
  const z1 = part.z[1] * h;
  const out: { x: number; y: number; z: number }[] = [];
  for (const [u, v] of part.base) out.push({ x: u * w, y: v * h, z: z0 });
  for (const [u, v] of part.base) out.push({ x: (cu + (u - cu) * sx) * w, y: (cv + (v - cv) * sy) * h, z: z1 });
  return out;
}

export function partShadow(part: ShadowPart, w: number, h: number, project: ShadowProject): Pt[] {
  return convexHull(partPoints(part, w, h).map((p) => project(p.x, p.y, p.z)));
}

export function convexHull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function svd2(m: Mat): { outer: number; sx: number; sy: number; inner: number } {
  const [a, b, c, d] = m;
  const E = (a + d) / 2;
  const F = (a - d) / 2;
  const G = (c + b) / 2;
  const H = (c - b) / 2;
  const Q = Math.hypot(E, H);
  const R = Math.hypot(F, G);
  const a1 = Math.atan2(G, F);
  const a2 = Math.atan2(H, E);
  return { outer: (a2 + a1) / 2, sx: Q + R, sy: Q - R, inner: (a2 - a1) / 2 };
}
