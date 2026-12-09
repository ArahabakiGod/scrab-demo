import { characterData } from "@scrab/shared/data";

export interface Tones { main: string; light: string; accent: string; fang: string; deep: string; vein: string }
export type PaintGroup = "shell" | "legs" | "claws" | "pack";

const SRC = {
  line: "#451908", main: "#fd7448", light: "#fdbf93", accent: "#fd9c52", fang: "#fae7d2",
  net: "#2b6358", vein: "#5b9d8b", rope: "#4f2b11", gold: "#e6a25b", goldLight: "#f6ba72", goldDark: "#c78140",
};

type Rgb = readonly [number, number, number];
const rgbOf = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

export type ColorMap = readonly [readonly number[], readonly number[], readonly number[]];

function fitMap(pairs: readonly (readonly [string, string])[]): ColorMap {
  const RIDGE = 1;
  const rows = pairs.map(([from, to]) => {
    const s = rgbOf(from), t = rgbOf(to);
    return { a: [s[0], s[1], s[2], 1], d: [t[0] - s[0], t[1] - s[1], t[2] - s[2]] };
  });
  const n = 4;
  const m: number[][] = Array.from({ length: n }, (_, i) => {
    const row: number[] = [];
    for (let j = 0; j < n; j++) row.push(rows.reduce((sum, r) => sum + r.a[i]! * r.a[j]!, 0) + (i === j && i < 3 ? RIDGE : 0));
    for (let c = 0; c < 3; c++) row.push(rows.reduce((sum, r) => sum + r.a[i]! * r.d[c]!, 0));
    return row;
  });
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r]![i]!) > Math.abs(m[pivot]![i]!)) pivot = r;
    [m[i], m[pivot]] = [m[pivot]!, m[i]!];
    const p = m[i]![i]!;
    for (let j = i; j < n + 3; j++) m[i]![j] = m[i]![j]! / p;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const k = m[r]![i]!;
      for (let j = i; j < n + 3; j++) m[r]![j] = m[r]![j]! - k * m[i]![j]!;
    }
  }
  return [0, 1, 2].map((c) => [0, 1, 2, 3].map((i) => m[i]![n + c]! + (i === c ? 1 : 0))) as unknown as ColorMap;
}

export function paintMap(group: PaintGroup, t: Tones): ColorMap {
  switch (group) {
    case "shell":
    case "legs":
      return fitMap([[SRC.line, SRC.line], [SRC.main, t.main], [SRC.light, t.light], [SRC.accent, t.accent]]);
    case "claws":
      return fitMap([[SRC.line, SRC.line], [SRC.main, t.main], [SRC.light, t.light], [SRC.fang, t.fang]]);
    case "pack":
      return fitMap([
        [SRC.rope, SRC.rope], [SRC.gold, SRC.gold], [SRC.goldLight, SRC.goldLight], [SRC.goldDark, SRC.goldDark],
        [SRC.net, t.deep], [SRC.vein, t.vein],
      ]);
  }
}

export function isNative(group: PaintGroup, colorId: string): boolean {
  return colorId === (group === "pack" ? characterData.default_pack_color : characterData.default_color);
}

export function tonesOf(colorId: string): Tones {
  const color = characterData.colors.find((c) => c.id === colorId) ?? characterData.colors[0]!;
  return color.tones;
}
export const GOLD_TONES: Tones = characterData.gold_tones;

export function recolor(source: CanvasImageSource & { width: number; height: number }, map: ColorMap): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = source.width; out.height = source.height;
  const ctx = out.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  const image = ctx.getImageData(0, 0, out.width, out.height);
  const d = image.data;
  const [R, G, B] = map;
  const [r0, r1, r2, r3] = R!, [g0, g1, g2, g3] = G!, [b0, b1, b2, b3] = B!;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!;
    d[i] = r0! * r + r1! * g + r2! * b + r3!;
    d[i + 1] = g0! * r + g1! * g + g2! * b + g3!;
    d[i + 2] = b0! * r + b1! * g + b2! * b + b3!;
  }
  ctx.putImageData(image, 0, 0);
  return out;
}
