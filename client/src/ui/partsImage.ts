import { artUrl } from "../game/artUrl";
import { traitsKey, type PartPiece } from "@scrab/shared/traits";
import manifest from "../game/artManifest.json";
import { composeAreas, composeParts, partPicture, partsAreas, partsAt, pieceHex, slotArtName, tintPicture, type SlotRect } from "../game/partsLook";

const MANIFEST = manifest as Record<string, string[]>;
const hasArt = (style: string, name: string) => (MANIFEST[style] ?? []).includes(name);

const images = new Map<string, Promise<HTMLImageElement | null>>();

function loadImage(src: string): Promise<HTMLImageElement | null> {
  const hit = images.get(src);
  if (hit) return hit;
  const job = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
  images.set(src, job);
  return job;
}

export interface PartsImage {
  url: string;
  width: number;
  height: number;
  slots: SlotRect[];
}

export function canCompose(style: string, itemId: string): boolean {
  if (partsAreas(itemId)) return hasArt(style, `item_${itemId}`);
  return !!partsAt(itemId) && hasArt(style, `item_${itemId}_base`);
}

export function piecesKey(pieces: readonly (PartPiece | null)[]): string {
  return pieces.map((p) => (p ? `${p.itemId}(${traitsKey(p.traits)})${pieceHex(p) ?? ""}` : "_")).join(",");
}

const built = new Map<string, Promise<PartsImage | null>>();

export function partsImage(style: string, itemId: string, pieces: readonly (PartPiece | null)[], allSlots = false): Promise<PartsImage | null> {
  const at = partsAt(itemId);
  const areas = partsAreas(itemId);
  if ((!at && !areas) || !canCompose(style, itemId)) return Promise.resolve(null);
  const key = `${style}|${itemId}|${allSlots ? 1 : 0}|${piecesKey(pieces)}`;
  const hit = built.get(key);
  if (hit) return hit;
  const job = (async () => {
    if (areas) {
      const img = await loadImage(artUrl(style, `item_${itemId}`));
      if (!img) return null;
      const { canvas, slots } = composeAreas(img, areas, pieces.map((p) => (p ? pieceHex(p) : undefined)));
      return { url: canvas.toDataURL(), width: canvas.width, height: canvas.height, slots };
    }
    const base = await loadImage(artUrl(style, `item_${itemId}_base`));
    if (!base) return null;
    const pictures = await Promise.all(
      pieces.map(async (p, i) => {
        if (!p) return null;
        const { name, hangArt } = slotArtName(itemId, i, p, (n) => hasArt(style, n));
        const img = hasArt(style, name) ? await loadImage(artUrl(style, name)) : null;
        return img ? partPicture(tintPicture(img, pieceHex(p)), p, hangArt) : null;
      }),
    );
    const { canvas, slots } = composeParts(base, at!, pictures, allSlots);
    return { url: canvas.toDataURL(), width: canvas.width, height: canvas.height, slots };
  })();
  built.set(key, job);
  return job;
}
