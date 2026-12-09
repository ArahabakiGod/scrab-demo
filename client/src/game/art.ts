import { ART_FOLDER, artUrl } from "./artUrl";
import * as Phaser from "phaser";
import manifest from "./artManifest.json";
import { registerFlatImage } from "./flatArt";

const MANIFEST = manifest as Record<string, string[]>;

function namesFor(): string[] {
  return (MANIFEST[ART_FOLDER] ?? []).filter((n) => n === "crab" || n === "crab_sleep" || n === "home" || /^(home_|item_|ambient_|amb_|prop_|merchant_|heap_|crack_|debris_|fx_|heaptex_|anim_)/.test(n));
}

const keyOf = (name: string) => `art:${ART_FOLDER}:${name}`;

export class Art {
  readonly folder = ART_FOLDER;

  constructor(private readonly scene: Phaser.Scene) {}

  has(name: string): boolean {
    return this.scene.textures.exists(keyOf(name));
  }

  key(name: string): string {
    return keyOf(name);
  }

  hasItem(itemId: string): boolean {
    return this.has(`item_${itemId}`);
  }
}

export function preloadArt(scene: Phaser.Scene): void {
  const register = () => {
    for (const name of namesFor()) {
      const key = keyOf(name);
      if (scene.textures.exists(key)) registerFlatImage(name, scene.textures.get(key).getSourceImage() as HTMLImageElement);
    }
  };
  register();
  scene.load.once(Phaser.Loader.Events.COMPLETE, register);
  for (const name of namesFor()) {
    const key = keyOf(name);
    if (!scene.textures.exists(key)) scene.load.image(key, artUrl(ART_FOLDER, name));
  }
}

export function getArt(scene: Phaser.Scene): Art {
  return new Art(scene);
}
