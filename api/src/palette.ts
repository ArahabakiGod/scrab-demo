// Trait palettes live only on the server so the client never receives a whole palette (which colors exist and how rare each is). The client gets only the colors of the tone numbers it actually needs.

import { pieceTraits, paletteOf, TONES } from "@scrab/shared/traits";
import type { HomeLayout } from "@scrab/shared/home";
import type { SaveData } from "@scrab/shared/save";
import { siteLayout } from "@scrab/shared/sortie";
import { SIEVE_PREVIEW, sievePreview } from "@scrab/shared/sieve";
import table from "./palettes.json";

const PALETTES = table as Record<string, string[]>;

export const colorKey = (palette: string, tone: number) => `${palette}:${tone}`;

export function toneHex(palette: string, tone: number): string | undefined {
  return PALETTES[palette]?.[tone];
}

export const paletteComplete = (palette: string): boolean => PALETTES[palette]?.length === TONES;

function addTone(out: Record<string, string>, itemId: string, tone: number | undefined): void {
  if (tone === undefined) return;
  const palette = paletteOf(itemId);
  const hex = palette ? toneHex(palette, tone) : undefined;
  if (palette && hex) out[colorKey(palette, tone)] = hex;
}

function walkTones(out: Record<string, string>, v: unknown): void {
  if (!v || typeof v !== "object") return;
  if (Array.isArray(v)) {
    for (const x of v) walkTones(out, x);
    return;
  }
  const o = v as Record<string, unknown>;
  if (typeof o.itemId === "string" && o.traits && typeof o.traits === "object") addTone(out, o.itemId, (o.traits as { tone?: number }).tone);
  for (const x of Object.values(o)) walkTones(out, x);
}

export function stateColors(save: SaveData): Record<string, string> {
  const out: Record<string, string> = {};
  walkTones(out, save);
  for (const site of Object.values(save.sites)) {
    if (!site.seed) continue;
    const layout = siteLayout(site);
    layout.items.forEach((it, idx) => {
      if (!paletteOf(it.itemId)) return;
      for (let k = 0; k < it.count; k++) addTone(out, it.itemId, pieceTraits(it.itemId, site.seed, idx, k)?.tone);
    });
  }
  if (save.sortie) walkTones(out, sievePreview(save.sortie.id, SIEVE_PREVIEW, save.sortie.sieveFirst));
  return out;
}

export function homeColors(layout: HomeLayout): Record<string, string> {
  const out: Record<string, string> = {};
  walkTones(out, layout);
  return out;
}
