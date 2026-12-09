
export const RECOLOR = {
  minSat: 0.16, hueCore: 30, hueEdge: 55, same: { hue: 14, sat: 0.25, light: 0.14 }, keepLight: 0.35,
  ink: 0.16, inkSoft: 0.3, edge: 0.016, edgeLight: 0.45,
};

type Hsl = [number, number, number];

function rgbToHsl(r: number, g: number, b: number): Hsl {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

const hueDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function edgeDistance(data: Uint8ClampedArray, w: number, h: number): Uint16Array {
  const big = 0xffff;
  const d = new Uint16Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = data[i * 4 + 3]! < 128 ? 0 : big;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]!);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(d[i]!, at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1, at(x + 1, y - 1) + 1);
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(d[i]!, at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1, at(x - 1, y + 1) + 1);
    }
  return d;
}

function contourShare(l: number, dist: number, band: number): number {
  if (dist <= band && l < RECOLOR.edgeLight) return 1;
  return 1 - smooth(RECOLOR.ink, RECOLOR.inkSoft, l);
}

const bandOf = (w: number, h: number) => Math.max(2, Math.round(Math.max(w, h) * RECOLOR.edge));

export function baseColor(data: Uint8ClampedArray, w: number, h: number, dist = edgeDistance(data, w, h)): Hsl | null {
  const band = bandOf(w, h);
  const bins = new Float64Array(36);
  const n = data.length / 4;
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3]! / 255;
    if (a < 0.5) continue;
    if (contourShare(rgbToHsl(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!)[2], dist[i]!, band) >= 0.5) continue;
    const [h, s, l] = rgbToHsl(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);
    if (s < RECOLOR.minSat || l < 0.1 || l > 0.94) continue;
    bins[Math.floor(h / 10) % 36]! += s * a;
  }
  let best = -1;
  let bestW = 0;
  for (let k = 0; k < 36; k++) {
    const w = bins[k]! + 0.5 * (bins[(k + 35) % 36]! + bins[(k + 1) % 36]!);
    if (w > bestW) {
      bestW = w;
      best = k;
    }
  }
  if (best < 0) return null;
  const center = best * 10 + 5;
  let sx = 0;
  let sy = 0;
  let ss = 0;
  let sl = 0;
  let sw = 0;
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3]! / 255;
    if (a < 0.5) continue;
    const [h, s, l] = rgbToHsl(data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!);
    if (s < RECOLOR.minSat || hueDist(h, center) > RECOLOR.hueCore || contourShare(l, dist[i]!, band) >= 0.5) continue;
    const w = s * a;
    sx += Math.cos((h * Math.PI) / 180) * w;
    sy += Math.sin((h * Math.PI) / 180) * w;
    ss += s * w;
    sl += l * w;
    sw += w;
  }
  if (sw <= 0) return null;
  return [((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360, ss / sw, sl / sw];
}

export function hexToRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

export function recolor(data: Uint8ClampedArray, w: number, h: number, hex: string): boolean {
  const dist = edgeDistance(data, w, h);
  const band = bandOf(w, h);
  const base = baseColor(data, w, h, dist);
  if (!base) return false;
  const [bh, bs, bl] = base;
  const [th, ts, tl] = rgbToHsl(...hexToRgb(hex));
  const S = RECOLOR.same;
  if ((ts < 0.1 || hueDist(bh, th) < S.hue) && Math.abs(ts - bs) < S.sat && Math.abs(tl - bl) < S.light) return false;
  const room = tl >= bl ? (1 - tl) / Math.max(0.01, 1 - bl) : tl / Math.max(0.01, bl);
  const n = data.length / 4;
  for (let i = 0; i < n; i++) {
    if (data[i * 4 + 3] === 0) continue;
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    const [h, s, l] = rgbToHsl(r, g, b);
    const k = (1 - smooth(RECOLOR.hueCore, RECOLOR.hueEdge, hueDist(h, bh))) * smooth(RECOLOR.minSat * 0.6, RECOLOR.minSat * 1.4, s) * (1 - contourShare(l, dist[i]!, band));
    if (k <= 0.01) continue;
    const ns = Math.max(0, Math.min(1, ts < 0.1 ? ts : s * (ts / Math.max(0.05, bs))));
    const shifted = tl + (l - bl) * Math.min(1, room);
    const nl = Math.max(0, Math.min(1, shifted * (1 - RECOLOR.keepLight) + (l + (tl - bl)) * RECOLOR.keepLight));
    const [nr, ng, nb] = hslToRgb(th, ns, nl);
    data[i * 4] = r + (nr - r) * k;
    data[i * 4 + 1] = g + (ng - g) * k;
    data[i * 4 + 2] = b + (nb - b) * k;
  }
  return true;
}
