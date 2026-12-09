import type { CrabAppearance } from "@scrab/shared/appearance";
import { ART_FOLDER, artUrl } from "./artUrl";
import { CRAB_FRAME } from "./crabFrame";

const WEAR: Record<string, { x: number; y: number; w: number; turn?: number }> = {
  cos_bottle_cap_hat: { x: .43, y: -.02, w: .27 },
  cos_pirate_bandana: { x: .43, y: .02, w: .43, turn: 8 },
  cos_captain_hat: { x: .43, y: -.10, w: .45, turn: 8 },
  cos_bottle_cap_crown: { x: .43, y: .04, w: .37, turn: 8 },
  cos_straw_hat: { x: .43, y: -.10, w: .48, turn: 8 },
  cos_explorer_hat: { x: .43, y: -.10, w: .45, turn: 8 },
  cos_tiny_sunglasses: { x: .50, y: .15, w: .68, turn: -8 },
  cos_monocle: { x: .287, y: .234, w: .22 },
};
export const STARS = [[.32, .36, 4], [.44, .37, 6], [.56, .40, 4], [.40, .44, 3]] as const;
export const RINGS = [[.22, .58, -38], [.61, .65, 38]] as const;
const images = new Map<string, Promise<HTMLImageElement>>();
function load(url: string): Promise<HTMLImageElement> {
  let promise = images.get(url);
  if (!promise) {
    promise = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { images.delete(url); reject(new Error(`Crab art: ${url}`)); };
      img.src = url;
    });
    images.set(url, promise);
  }
  return promise;
}

export interface WornItem {
  img: HTMLImageElement;
  cx: number;
  cy: number;
  w: number;
  h: number;
  turn: number;
}

export async function renderCrabAccessories(appearance: CrabAppearance, aspect: number, scale = 1): Promise<WornItem[]> {
  const bodyHeight = CRAB_FRAME.width * aspect;
  const out: WornItem[] = [];
  for (const id of [appearance.head, appearance.face]) {
    if (!id || !WEAR[id]) continue;
    const img = await load(artUrl(ART_FOLDER, `item_${id}`));
    const p = WEAR[id]!;
    const w = p.w * CRAB_FRAME.width * scale;
    out.push({ img, cx: p.x * CRAB_FRAME.width, cy: CRAB_FRAME.top + p.y * bodyHeight, w, h: w * img.height / img.width, turn: p.turn ?? 0 });
  }
  return out;
}
