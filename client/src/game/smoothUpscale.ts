
export const SMOOTH_RADIUS = 1.15;

export interface SmoothImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export function smoothUpscale(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  scale: number,
  radius = SMOOTH_RADIUS,
  rect = { x: 0, y: 0, w, h },
  out?: SmoothImage,
): SmoothImage {
  const W = w * scale;
  const H = h * scale;
  const target = out ?? { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  const reach = Math.ceil(radius);
  const r2 = radius * radius;
  const cap = (2 * reach + 1) ** 2;
  const keys = new Int32Array(cap);
  const alphas = new Uint8Array(cap);
  const weights = new Float32Array(cap);

  const X0 = Math.max(0, rect.x) * scale;
  const Y0 = Math.max(0, rect.y) * scale;
  const X1 = Math.min(w, rect.x + rect.w) * scale;
  const Y1 = Math.min(h, rect.y + rect.h) * scale;
  for (let Y = Y0; Y < Y1; Y++) {
    const v = (Y + 0.5) / scale - 0.5;
    const vy = Math.round(v);
    for (let X = X0; X < X1; X++) {
      const u = (X + 0.5) / scale - 0.5;
      const ux = Math.round(u);
      let n = 0;
      for (let sy = vy - reach; sy <= vy + reach; sy++) {
        if (sy < 0 || sy >= h) continue;
        const dy = sy - v;
        for (let sx = ux - reach; sx <= ux + reach; sx++) {
          if (sx < 0 || sx >= w) continue;
          const dx = sx - u;
          const d2 = dx * dx + dy * dy;
          if (d2 >= r2) continue;
          const t = 1 - Math.sqrt(d2) / radius;
          const wgt = t * t;
          const i = (sy * w + sx) * 4;
          const a = src[i + 3]!;
          const key = a === 0 ? -1 : (src[i]! << 16) | (src[i + 1]! << 8) | src[i + 2]!;
          let k = 0;
          while (k < n && (keys[k] !== key || alphas[k] !== a)) k++;
          if (k === n) {
            keys[n] = key;
            alphas[n] = a;
            weights[n] = 0;
            n++;
          }
          weights[k]! += wgt;
        }
      }
      let best = 0;
      for (let k = 1; k < n; k++) if (weights[k]! > weights[best]!) best = k;
      const o = (Y * W + X) * 4;
      const key = n > 0 ? keys[best]! : -1;
      const alpha = n > 0 ? alphas[best]! : 0;
      target.data[o] = key < 0 ? 0 : (key >> 16) & 255;
      target.data[o + 1] = key < 0 ? 0 : (key >> 8) & 255;
      target.data[o + 2] = key < 0 ? 0 : key & 255;
      target.data[o + 3] = key < 0 ? 0 : alpha;
    }
  }
  return target;
}
