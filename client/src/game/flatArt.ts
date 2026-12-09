const images = new Map<string, HTMLImageElement | HTMLCanvasElement>();
export function registerFlatImage(name: string, image: HTMLImageElement | HTMLCanvasElement) {
  images.set(name, image);
  pixels.delete(name);
}
export function flatImage(name: string) { return images.get(name); }

export interface FlatPixels { w: number; h: number; data: Uint8ClampedArray }
const pixels = new Map<string, FlatPixels | null>();
export function flatPixels(name: string): FlatPixels | undefined {
  const cached = pixels.get(name);
  if (cached !== undefined) return cached ?? undefined;
  const image = images.get(name);
  let px: FlatPixels | null = null;
  if (image && image.width > 0 && image.height > 0 && typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.drawImage(image, 0, 0);
      px = { w: image.width, h: image.height, data: ctx.getImageData(0, 0, image.width, image.height).data };
    }
  }
  if (image) pixels.set(name, px);
  return px ?? undefined;
}
export function registerFlatPixels(name: string, px: FlatPixels) {
  pixels.set(name, px);
}

const ALIASES: Record<string, string> = {
  tent: 'tent', tent_xs: 'tent', tent_s: 'tent', tent_m: 'tent', tent_l: 'tent',
  dig_quiet: 'dig',
};
const ITEM_PROPS: Record<string, string> = {
  shell: 'item_scallop_shell', boat: 'item_decor_toy_boat',
  umbrella: 'item_decor_cocktail_umbrella', hammock: 'item_decor_leaf_hammock',
  star: 'item_fallen_star', dig: 'item_upg_spoon_shovel', dig_quiet: 'item_upg_spoon_shovel',
  workshop: 'item_upg_pickaxe',
};
export interface PropFit { png: string; x: number; y: number; w: number; h: number }

export function flatPropName(kind: string): string | undefined {
  const prop = `prop_${ALIASES[kind] ?? kind}`;
  if (flatImage(prop)) return prop;
  const item = ITEM_PROPS[kind];
  return item && flatImage(item) ? item : undefined;
}

export function drawFlatProp(ctx: CanvasRenderingContext2D, kind: string, width: number, height: number): PropFit | null {
  const png = flatPropName(kind);
  const image = png ? flatImage(png) : undefined;
  if (!png || !image) return null;
  const scale = Math.min(width / image.width, height / image.height);
  const w = image.width * scale, h = image.height * scale;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(image, (width - w) / 2, height - h, w, h);
  return { png, x: (width - w) / 2, y: height - h, w, h };
}
