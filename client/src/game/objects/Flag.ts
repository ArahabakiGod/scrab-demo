import * as Phaser from "phaser";
import { getArt } from "../art";
import type { ShadowSpec } from "../castShadow";

export const FLAG = { height: 76, rag: 1.9, frameMs: 120, frameJitter: 0.35, sway: 1.2, swayMs: 2200, sink: 0.12 };
const RAW = { pole: { w: 210, h: 1505, attach: [116, 150] }, rag: { w: 499, h: 343, knot: [44, 78] } };
export const RAG_FRAMES = 6;
const SHADOW_ART = { res: 2 };

export class Flag extends Phaser.GameObjects.Container {
  private timer: Phaser.Time.TimerEvent | null = null;
  private rag: Phaser.GameObjects.Image | null = null;
  private frame = 0;
  readonly poleHeight: number;
  shadowImage: Phaser.GameObjects.Image | null = null;
  shadowSpec: ShadowSpec | null = null;
  private shadowKeys: string[] = [];

  constructor(scene: Phaser.Scene, x: number, y: number, animated = true, height: number = FLAG.height, sink = 0) {
    super(scene, x, y);
    this.poleHeight = height;
    const art = getArt(scene);
    const hasRag = Array.from({ length: RAG_FRAMES }, (_, i) => art.has(`prop_flag_rag_${i + 1}`)).every(Boolean);
    if (art.has("prop_flag_pole") && hasRag) {
      const down = sink * height;
      const pole = scene.add.image(0, down, art.key("prop_flag_pole")).setOrigin(0.5, 1);
      const k = height / pole.height;
      pole.setScale(k);
      if (down > 0) pole.setCrop(0, 0, pole.width, pole.height - down / k);
      const ax = (RAW.pole.attach[0]! / RAW.pole.w - 0.5) * pole.width * k;
      const ay = down - height + (RAW.pole.attach[1]! / RAW.pole.h) * height;
      const rag = scene.add.image(ax, ay, art.key("prop_flag_rag_1")).setOrigin(RAW.rag.knot[0]! / RAW.rag.w, RAW.rag.knot[1]! / RAW.rag.h);
      rag.setScale((height / RAW.pole.h) * FLAG.rag * (RAW.rag.w / rag.width));
      this.rag = rag;
      this.add([pole, rag]);
      if (down > 0) this.addShadowImage(pole, rag, down, k);
      this.frame = Phaser.Math.Between(0, RAG_FRAMES - 1);
      this.showFrame();
      if (animated) this.startFlutter();
    } else if (art.has("prop_flag")) {
      const image = scene.add.image(0, 0, art.key("prop_flag")).setOrigin(0.5, 1);
      image.setScale(Math.min(48 / image.width, height / image.height));
      this.add(image);
    } else {
      const g = scene.add.graphics();
      g.fillStyle(0x6b4a2b, 1).fillRect(-3, -height, 6, height);
      g.fillStyle(0xe8553d, 1).fillRect(3, -height, 29, height * 0.35);
      this.add(g);
    }
    scene.add.existing(this);
  }

  private addShadowImage(pole: Phaser.GameObjects.Image, rag: Phaser.GameObjects.Image, down: number, k: number) {
    const art = getArt(this.scene);
    const poleImg = this.scene.textures.get(art.key("prop_flag_pole")).getSourceImage() as CanvasImageSource;
    const pw = pole.width * k;
    const rw = rag.displayWidth;
    const rh = rag.displayHeight;
    const rx = rag.x - rag.originX * rw;
    const ry = rag.y - rag.originY * rh;
    const x0 = Math.min(-pw / 2, rx) - 1;
    const x1 = Math.max(pw / 2, rx + rw) + 1;
    const y0 = Math.min(pole.y - this.poleHeight, ry) - 1;
    const R = SHADOW_ART.res;
    this.shadowKeys = [];
    for (let f = 0; f < RAG_FRAMES; f++) {
      const key = `flag-shadow:${this.poleHeight}:${down.toFixed(2)}:${f}`;
      this.shadowKeys.push(key);
      if (this.scene.textures.exists(key)) continue;
      const ragImg = this.scene.textures.get(art.key(`prop_flag_rag_${f + 1}`)).getSourceImage() as CanvasImageSource;
      const c = document.createElement("canvas");
      c.width = Math.ceil((x1 - x0) * R);
      c.height = Math.ceil(-y0 * R);
      const g = c.getContext("2d")!;
      g.scale(R, R);
      g.translate(-x0, -y0);
      g.drawImage(poleImg, -pw / 2, pole.y - this.poleHeight, pw, this.poleHeight);
      g.drawImage(ragImg, rx, ry, rw, rh);
      this.scene.textures.addCanvas(key, c);
    }
    const img = this.scene.add.image(0, 0, this.shadowKeys[0]!).setOrigin(-x0 / (x1 - x0), 1).setScale(1 / R).setAlpha(0);
    this.add(img);
    this.shadowImage = img;
    this.shadowSpec = { view: "stand", pivot: [-x0 / (x1 - x0), 1] };
  }

  private showFrame() {
    const art = getArt(this.scene);
    this.rag?.setTexture(art.key(`prop_flag_rag_${this.frame + 1}`));
    if (this.shadowImage) this.shadowImage.setTexture(this.shadowKeys[this.frame]!);
  }

  private startFlutter() {
    const next = () => {
      this.frame = (this.frame + 1) % RAG_FRAMES;
      this.showFrame();
      this.timer = this.scene.time.delayedCall(FLAG.frameMs * (1 + (Math.random() * 2 - 1) * FLAG.frameJitter), next);
    };
    this.timer = this.scene.time.delayedCall(Math.random() * FLAG.frameMs, next);
  }

  startSway(delay = 0) {
    if (FLAG.sway <= 0 || !this.active || !this.scene) return;
    this.scene.tweens.add({ targets: this, angle: { from: -FLAG.sway, to: FLAG.sway }, duration: FLAG.swayMs, yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay });
  }

  destroy(fromScene?: boolean) {
    this.timer?.remove();
    this.timer = null;
    if (!fromScene) this.scene?.tweens.killTweensOf(this);
    super.destroy(fromScene);
  }
}
