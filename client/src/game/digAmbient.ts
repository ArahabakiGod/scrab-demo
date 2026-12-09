
export const AMBIENT_K = 0.94;
export const AMBIENT_TINT = 0.22;
export const AMBIENT_TINT_COLOR = [150, 104, 66] as const;
export const VIGNETTE = 0.25;
export const VIGNETTE_FROM = 14;
export const VIGNETTE_TO = 80;
export const HEAP_MIN = 2;
export const HEAP_MAX = 8;
export const HEAP_PERIOD = 7;
export const TRAILS = 2;

type RGB = readonly [number, number, number];
export const OUTLINE: RGB = [120, 86, 56];
export const PRINT: RGB = [176, 136, 88];

export interface Hole {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function nearestHole(W: number, H: number, inHole: (x: number, y: number) => boolean) {
  const colY = new Int32Array(W * H).fill(-1);
  for (let x = 0; x < W; x++) {
    let last = -1;
    for (let y = 0; y < H; y++) {
      if (inHole(x, y)) last = y;
      colY[y * W + x] = last;
    }
    let next = -1;
    for (let y = H - 1; y >= 0; y--) {
      const i = y * W + x;
      if (colY[i] === y) next = y;
      const up = colY[i]!;
      if (next >= 0 && (up < 0 || next - y < y - up)) colY[i] = next;
    }
  }
  const dist = new Float32Array(W * H).fill(Infinity);
  const nearX = new Int32Array(W * H).fill(-1);
  const nearY = new Int32Array(W * H).fill(-1);
  const v = new Int32Array(W);
  const z = new Float64Array(W + 1);
  const f = new Float64Array(W);
  for (let y = 0; y < H; y++) {
    let k = -1;
    for (let q = 0; q < W; q++) {
      const cy = colY[y * W + q]!;
      if (cy < 0) continue;
      f[q] = (y - cy) * (y - cy);
      if (k < 0) {
        k = 0;
        v[0] = q;
        z[0] = -Infinity;
        z[1] = Infinity;
        continue;
      }
      let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      while (s <= z[k]!) {
        k--;
        s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    if (k < 0) continue;
    let j = 0;
    for (let x = 0; x < W; x++) {
      while (z[j + 1]! < x) j++;
      const q = v[j]!;
      const p = y * W + x;
      dist[p] = Math.sqrt((x - q) * (x - q) + f[q]!);
      nearX[p] = q;
      nearY[p] = colY[y * W + q]!;
    }
  }
  return { dist, nearX, nearY };
}
