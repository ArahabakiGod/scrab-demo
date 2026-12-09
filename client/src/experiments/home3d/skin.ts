import * as T from "three";
import type { LabItem } from "@scrab/shared/data";
import { artUrl } from "../../game/artUrl";

const PATCHES = {
  wood: { item: "decor_driftwood_table", crop: [0.3, 0.08, 0.24, 0.045] },
  cloth: { item: "decor_sail_rug", crop: [0.48, 0.3, 0.06, 0.25] },
  bottle: { item: "decor_blue_bottle", crop: [0.26, 0.4, 0.48, 0.37] },
  bucket: { item: "decor_toy_bucket", crop: [0.28, 0.32, 0.42, 0.39] },
  gold: { item: "decor_picture_frame", crop: [0.12, 0.31, 0.1, 0.33] },
} as const;
type Patch = keyof typeof PATCHES;

function texture(image: HTMLImageElement | HTMLCanvasElement): T.Texture {
  const t = new T.Texture(image);
  t.colorSpace = T.SRGBColorSpace;
  t.needsUpdate = true;
  t.userData.homeSkin = true;
  t.anisotropy = 4;
  return t;
}
function image(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Home art: ${url}`));
    img.src = url;
  });
}

export class HomeSkin {
  readonly textures: T.Texture[] = [];
  readonly patches = new Map<Patch, T.Texture>();
  backdrop!: T.Texture;
  crab!: T.Texture;
  static async load(homeId: string): Promise<HomeSkin> {
    const skin = new HomeSkin();
    const [backdrop, crab, ...sources] = await Promise.all([
      image(artUrl("flat", `home_${homeId}`)),
      image(artUrl("flat", "crab")),
      ...Object.values(PATCHES).map((p) =>
        image(artUrl("flat", `item_${p.item}`)),
      ),
    ]);
    skin.backdrop = texture(backdrop!);
    skin.crab = texture(crab!);
    skin.textures.push(skin.backdrop, skin.crab);
    Object.entries(PATCHES).forEach(([key, patch], i) => {
      const source = sources[i]!,
        [x, y, w, h] = patch.crop;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      const c = canvas.getContext("2d")!;
      c.fillStyle = "#d5ad79";
      c.fillRect(0, 0, 128, 128);
      c.drawImage(
        source,
        x * source.width,
        y * source.height,
        w * source.width,
        h * source.height,
        0,
        0,
        128,
        128,
      );
      const map = texture(canvas);
      skin.patches.set(key as Patch, map);
      skin.textures.push(map);
    });
    return skin;
  }
  apply(item: LabItem, group: T.Group): void {
    group.traverse((node) => {
      if (!(node instanceof T.Mesh)) return;
      const mats = Array.isArray(node.material)
        ? node.material
        : [node.material];
      for (const mat of mats) {
        if (!(mat instanceof T.MeshStandardMaterial)) continue;
        const color = mat.color.getHex();
        const patch: Patch | undefined =
          item === "bottle" && color === 0x2564a2
            ? "bottle"
            : item === "bucket" && color === 0x68bbcf
              ? "bucket"
              : item === "frame" && color === 0xcc8c47
                ? "gold"
                : (item === "rug" || item === "chair") &&
                    [0x257db0, 0x57979e].includes(color)
                  ? "cloth"
                  : (item === "table" || item === "chair") &&
                      [0xb57947, 0xe1b47d].includes(color)
                    ? "wood"
                    : undefined;
        if (patch) {
          mat.map = this.patches.get(patch)!;
          mat.color.set(0xffffff);
          mat.needsUpdate = true;
        }
      }
    });
  }
  dispose(): void {
    this.textures.forEach((t) => t.dispose());
  }
}
