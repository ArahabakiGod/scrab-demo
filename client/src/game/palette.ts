import { itemsData } from "@scrab/shared/data";

const colors = new Map<string, string>();
let version = 0;
const listeners = new Set<() => void>();
export const paletteVersion = () => version;
export function onPaletteLoad(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setToneColors(next: Record<string, string> | undefined): void {
  let changed = false;
  for (const [key, hex] of Object.entries(next ?? {})) {
    if (colors.get(key) === hex) continue;
    colors.set(key, hex);
    changed = true;
  }
  if (!changed) return;
  version++;
  for (const fn of listeners) fn();
}

export function toneColor(name: string | undefined, tone: number | undefined): string | undefined {
  if (!name || tone === undefined) return undefined;
  return colors.get(`${name}:${tone}`);
}


const NAME_LIGHTNESS_WEIGHT = 0.3;

function oklab(hex: string): [number, number, number] {
  const lin = (c: number) => {
    c /= 255;
    return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92;
  };
  const r = lin(parseInt(hex.slice(1, 3), 16));
  const g = lin(parseInt(hex.slice(3, 5), 16));
  const b = lin(parseInt(hex.slice(5, 7), 16));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const named = Object.entries(itemsData.trait_colors).map(([id, c]) => ({ id, ok: oklab(c.hex) }));

export function colorName(hex: string): string {
  const [L, A, B] = oklab(hex);
  let best = named[0]!.id;
  let bestD = Infinity;
  for (const c of named) {
    const d = NAME_LIGHTNESS_WEIGHT * (c.ok[0] - L) ** 2 + (c.ok[1] - A) ** 2 + (c.ok[2] - B) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c.id;
    }
  }
  return best;
}
