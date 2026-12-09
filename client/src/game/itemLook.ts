import type * as Phaser from "phaser";
import { paletteOf, traitScale, traitsKey, type ItemTraits } from "@scrab/shared/traits";
import { recolor } from "./recolor";
import { toneColor } from "./palette";
import { composeAreas, composeParts, partPicture, partsAreas, partsAt, pieceHex, slotArtName, tintHex, tintPicture } from "./partsLook";
import type { Art } from "./art";

export { traitScale };

export function itemSpriteName(itemId: string, traits: ItemTraits | undefined | null, dirty: boolean, has: (name: string) => boolean): string {
  if (traits?.pattern) {
    for (const tail of dirty ? ["_dirty", ""] : [""]) {
      const variant = `item_${itemId}__${traits.pattern}${tail}`;
      if (has(variant)) return variant;
    }
  }
  const base = `item_${itemId}`;
  return dirty && has(`${base}_dirty`) ? `${base}_dirty` : base;
}

export function itemArtName(art: Art, itemId: string, traits: ItemTraits | undefined | null, dirty = false): string {
  return itemSpriteName(itemId, traits, dirty, (name) => art.has(name));
}

export function traitHex(itemId: string, traits: ItemTraits | undefined | null): string | undefined {
  return toneColor(paletteOf(itemId), traits?.tone);
}

export function lookHex(itemId: string, traits: ItemTraits | undefined | null): string | undefined {
  return tintHex(itemId, traits?.parts) ?? traitHex(itemId, traits);
}

export function traitTexture(scene: Phaser.Scene, key: string, itemId: string, traits: ItemTraits | undefined | null, art?: Art): string {
  const at = partsAt(itemId);
  if (art && at && traits?.parts && art.has(`item_${itemId}_base`)) return partsTexture(scene, art, itemId, traits);
  const areas = partsAreas(itemId);
  if (areas && traits?.parts?.length && scene.textures.exists(key)) return areasTexture(scene, key, areas, traits);
  const hex = lookHex(itemId, traits);
  if (!hex || !scene.textures.exists(key)) return key;
  const out = `${key}~h${hex.slice(1)}`;
  if (scene.textures.exists(out)) return out;
  const src = scene.textures.get(key).getSourceImage() as CanvasImageSource & { width: number; height: number };
  const canvas = document.createElement("canvas");
  canvas.width = src.width;
  canvas.height = src.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width === 0) return key;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (!recolor(img.data, canvas.width, canvas.height, hex)) return key;
  ctx.putImageData(img, 0, 0);
  scene.textures.addCanvas(out, canvas);
  return out;
}

type Source = CanvasImageSource & { width: number; height: number };

function areasTexture(scene: Phaser.Scene, key: string, areas: NonNullable<ReturnType<typeof partsAreas>>, traits: ItemTraits): string {
  const hexes = traits.parts!.map((p) => (p ? pieceHex(p) : undefined));
  const out = `${key}~areas~${hexes.map((h) => h ?? "-").join("")}`;
  if (scene.textures.exists(out)) return out;
  const { canvas } = composeAreas(scene.textures.get(key).getSourceImage() as Source, areas, hexes);
  scene.textures.addCanvas(out, canvas);
  return out;
}

function partsTexture(scene: Phaser.Scene, art: Art, itemId: string, traits: ItemTraits): string {
  const parts = traits.parts!;
  const out = `${art.key(`item_${itemId}`)}~parts~${traitsKey(traits)}~${parts.map((p) => pieceHex(p) ?? "-").join("")}`;
  if (scene.textures.exists(out)) return out;
  const source = (name: string) => scene.textures.get(art.key(name)).getSourceImage() as Source;
  const pieces = parts.map((p, i) => {
    if (!p) return null;
    const { name, hangArt } = slotArtName(itemId, i, p, (n) => art.has(n));
    return art.has(name) ? partPicture(tintPicture(source(name), pieceHex(p)), p, hangArt) : null;
  });
  const { canvas } = composeParts(source(`item_${itemId}_base`), partsAt(itemId)!, pieces);
  scene.textures.addCanvas(out, canvas);
  return out;
}
