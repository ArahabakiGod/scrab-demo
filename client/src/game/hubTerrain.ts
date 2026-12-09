import type { HubBiome } from "@scrab/shared/data";
import type { HubPropKind } from "./hubArt";

export const HUB_UNIT = 6;

const BLOB_RADIUS = 0.27;
const BRIDGE_HALF_WIDTH = 6;
const LAND_THRESHOLD = 0.3;
const PROP_STEP = 8;
const PROP_DENSITY = 0.7;
const BOAT_CHANCE = 0.18;
const BOAT_MIN_COAST = 12;
const COAST_NOISE = 0.55;

const hex = (c: number): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const PAL = {
  foam: hex(0xeaf7ee),
  seaShallow: hex(0x74d3c8),
  seaMid: hex(0x55b8c0),
  seaDeep: hex(0x3f9db4),
  seaAbyss: hex(0x2f84a1),
  sparkle: hex(0xa6e8de),
  wetSand: hex(0xd9c18b),
  sand: hex(0xf0dca8),
  sandDark: hex(0xe6cd90),
  sandRipple: hex(0xd8b878),
  grassLight: hex(0x86bf5a),
  grass: hex(0x6aa84f),
  grassDark: hex(0x5a9444),
  flowerPink: hex(0xf2a3b8),
  flowerYellow: hex(0xf6d35a),
  rockLight: hex(0xb8ad9b),
  rock: hex(0xa09584),
  rockDark: hex(0x857a6a),
  rockCrack: hex(0x6f665a),
  path: hex(0xf3e2b3),
  pathDash: hex(0xe3c88e),
} as const;

export interface TerrainNode {
  x: number;
  y: number;
  biome: HubBiome;
}

export interface TerrainInput {
  width: number;
  height: number;
  nodes: TerrainNode[];
  paths: [number, number][];
  blobRadius?: number;
}

export interface TerrainProp {
  kind: HubPropKind;
  x: number;
  y: number;
}

export interface TerrainImage {
  land: Uint8Array;
  biomeAt: HubBiome[];
  pathDist: Float32Array;
  toSea: Float32Array;
  toLand: Float32Array;
  cols: number;
  rows: number;
  data: Uint8ClampedArray;
  props: TerrainProp[];
}


function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

function fbm(x: number, y: number, seed: number): number {
  return valueNoise(x, y, seed) * 0.55 + valueNoise(x * 2.1, y * 2.1, seed + 11) * 0.3 + valueNoise(x * 4.3, y * 4.3, seed + 23) * 0.15;
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): { d: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return { d: Math.hypot(px - (ax + dx * t), py - (ay + dy * t)), t };
}

export function distanceTo(mask: Uint8Array, cols: number, rows: number): Float32Array {
  const INF = 1e6;
  const dist = new Float32Array(cols * rows);
  for (let i = 0; i < dist.length; i++) dist[i] = mask[i] ? 0 : INF;
  const relax = (x: number, y: number, nx: number, ny: number, w: number) => {
    if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) return;
    const v = dist[ny * cols + nx]! + w;
    if (v < dist[y * cols + x]!) dist[y * cols + x] = v;
  };
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      relax(x, y, x - 1, y, 1);
      relax(x, y, x, y - 1, 1);
      relax(x, y, x - 1, y - 1, 1.414);
      relax(x, y, x + 1, y - 1, 1.414);
    }
  }
  for (let y = rows - 1; y >= 0; y--) {
    for (let x = cols - 1; x >= 0; x--) {
      relax(x, y, x + 1, y, 1);
      relax(x, y, x, y + 1, 1);
      relax(x, y, x + 1, y + 1, 1.414);
      relax(x, y, x - 1, y + 1, 1.414);
    }
  }
  return dist;
}

type Rgb = readonly [number, number, number];

export function paintHubTerrain(input: TerrainInput): TerrainImage {
  const cols = Math.ceil(input.width / HUB_UNIT);
  const rows = Math.ceil(input.height / HUB_UNIT);
  const nodes = input.nodes.map((n) => ({ x: n.x / HUB_UNIT, y: n.y / HUB_UNIT, biome: n.biome }));
  const segs = input.paths.map(([a, b]) => ({ a: nodes[a]!, b: nodes[b]! }));
  const radius = cols * (input.blobRadius ?? BLOB_RADIUS);
  const SEED = 7;

  const land = new Uint8Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      let f = 0;
      for (const n of nodes) f = Math.max(f, 1 - Math.hypot(x - n.x, y - n.y) / radius);
      for (const s of segs) f = Math.max(f, (1 - segDist(x, y, s.a.x, s.a.y, s.b.x, s.b.y).d / BRIDGE_HALF_WIDTH) * 0.95);
      const n = fbm(x / 9, y / 9, SEED);
      land[y * cols + x] = f + (n - 0.5) * COAST_NOISE > LAND_THRESHOLD ? 1 : 0;
    }
  }

  const sea = new Uint8Array(cols * rows);
  for (let i = 0; i < sea.length; i++) sea[i] = land[i] ? 0 : 1;
  const toLand = distanceTo(land, cols, rows);
  const toSea = distanceTo(sea, cols, rows);

  const data = new Uint8ClampedArray(cols * rows * 4);
  const biomeAt: HubBiome[] = new Array(cols * rows).fill("grass");
  const pathDist = new Float32Array(cols * rows).fill(1e6);
  const put = (i: number, c: Rgb) => {
    data[i * 4] = c[0];
    data[i * 4 + 1] = c[1];
    data[i * 4 + 2] = c[2];
    data[i * 4 + 3] = 255;
  };

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const checker = (x + y) % 2;

      if (!land[i]) {
        const d = toLand[i]! + checker * 0.9;
        let c: Rgb = d <= 1.4 ? PAL.foam : d <= 3.4 ? PAL.seaShallow : d <= 6.5 ? PAL.seaMid : d <= 11 ? PAL.seaDeep : PAL.seaAbyss;
        if (toLand[i]! <= 2.4 && toLand[i]! > 1.4 && fbm(x / 3 + 40, y / 3, SEED + 3) > 0.62) c = PAL.foam;
        if (hash2(x, y, SEED + 5) > 0.986 && toLand[i]! > 3) c = PAL.sparkle;
        put(i, c);
        continue;
      }

      let best = Infinity;
      let biome: HubBiome = "grass";
      const wobble = 1 + (fbm(x / 6, y / 6, SEED + 31) - 0.5) * 0.7;
      for (const n of nodes) {
        const d = Math.hypot(x - n.x, y - n.y) * wobble;
        if (d < best) {
          best = d;
          biome = n.biome;
        }
      }
      biomeAt[i] = biome;
      const rim = toSea[i]!;
      const tone = fbm(x / 5, y / 5, SEED + 41) + (checker ? 0.025 : -0.025);
      const speck = hash2(x, y, SEED + 53);
      let c: Rgb;

      if (rim <= 1.2) c = PAL.wetSand;
      else if (rim <= 3 && biome !== "rock") c = tone > 0.5 ? PAL.sand : PAL.sandDark;
      else if (biome === "grass") {
        c = tone < 0.42 ? PAL.grassDark : tone < 0.6 ? PAL.grass : PAL.grassLight;
        if (speck > 0.992) c = speck > 0.996 ? PAL.flowerPink : PAL.flowerYellow;
        else if (speck < 0.05) c = PAL.grassDark;
      } else if (biome === "sand" || biome === "shore") {
        c = tone > 0.5 ? PAL.sand : PAL.sandDark;
        if (Math.floor(y + fbm(x / 12, y / 12, SEED + 61) * 6) % 6 === 0 && fbm(x / 7, y / 7, SEED + 67) > 0.45) c = PAL.sandRipple;
      } else {
        c = tone < 0.4 ? PAL.rockDark : tone < 0.62 ? PAL.rock : PAL.rockLight;
        if (speck > 0.985) c = PAL.rockCrack;
      }

      let pathD = Infinity;
      let pathAlong = 0;
      for (const s of segs) {
        const r = segDist(x, y, s.a.x, s.a.y, s.b.x, s.b.y);
        const wob = (fbm(x / 6, y / 6, SEED + 71) - 0.5) * 1.6;
        if (r.d + wob < pathD) {
          pathD = r.d + wob;
          pathAlong = r.t * Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
        }
      }
      pathDist[i] = pathD;
      const nearNode = nodes.some((n) => Math.hypot(x - n.x, y - n.y) < 7);
      if (pathD <= 1.25 && rim > 1.2 && !nearNode) c = Math.floor(pathAlong / 2) % 2 === 0 ? PAL.path : PAL.pathDash;

      put(i, c);
    }
  }

  const props: TerrainProp[] = [];
  const clear = (x: number, y: number) =>
    nodes.every((n) => !(x > n.x - 11 && x < n.x + 11 && y > n.y - 4 && y < n.y + 13));
  for (let gy = PROP_STEP; gy < rows - PROP_STEP; gy += PROP_STEP) {
    for (let gx = PROP_STEP; gx < cols - PROP_STEP; gx += PROP_STEP) {
      if (hash2(gx, gy, SEED + 81) > PROP_DENSITY) continue;
      const x = Math.round(gx + (hash2(gx, gy, SEED + 83) - 0.5) * PROP_STEP * 0.7);
      const y = Math.round(gy + (hash2(gx, gy, SEED + 89) - 0.5) * PROP_STEP * 0.7);
      const i = y * cols + x;
      if (!clear(x, y)) continue;
      const r = hash2(gx, gy, SEED + 97);
      if (!land[i]) {
        if (toLand[i]! > BOAT_MIN_COAST && r < BOAT_CHANCE) props.push({ kind: "boat", x, y });
        continue;
      }
      if (toSea[i]! < 4 || pathDist[i]! < 3) continue;
      const b = biomeAt[i]!;
      const kind: HubPropKind =
        b === "rock" ? "boulder" : b === "grass" ? (r < 0.5 ? "palm" : "bush") : b === "sand" ? (r < 0.4 ? "palm" : r < 0.75 ? "shell" : "bush") : r < 0.5 ? "shell" : "palm";
      props.push({ kind, x, y });
    }
  }
  props.sort((a, b) => a.y - b.y);
  return { cols, rows, data, props, land, biomeAt, pathDist, toSea, toLand };
}
