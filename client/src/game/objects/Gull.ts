import * as Phaser from "phaser";
import { drawFlatProp } from "../flatArt";
import { gullCall, gullFlap } from "../crabSfx";

const FLAP_MS = 150;
const FLAP_POWER = 0.45;

export class Gull extends Phaser.GameObjects.Container {
  private frames: Phaser.GameObjects.Image[];
  private timer: Phaser.Time.TimerEvent;
  private size = 1;
  private facing = 1;

  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y);
    this.frames = [0, 1].map((frame) => {
      const key = `gull-flat:${frame}`;
      if (!scene.textures.exists(key)) {
        const tex = scene.textures.createCanvas(key, 144, 84)!;
        drawFlatProp(tex.context, frame ? "gull_down" : "gull", 144, 84);
        tex.refresh();
      }
      return scene.add.image(0, 0, key).setDisplaySize(96, 56);
    });
    this.add(this.frames);
    let k = 0;
    const show = () => {
      this.frames.forEach((g, i) => g.setVisible(i === k));
      if (k === 1 && this.scene.cameras.main.worldView.contains(this.x, this.y)) gullFlap(FLAP_POWER);
    };
    show();
    this.timer = scene.time.addEvent({
      delay: FLAP_MS,
      loop: true,
      callback: () => {
        k = (k + 1) % this.frames.length;
        show();
      },
    });
    scene.add.existing(this);
  }

  flyTo(x: number, y: number, ms: number, onDone?: () => void) {
    this.facing = x < this.x ? -1 : 1;
    this.setScale(this.facing * this.size, this.size);
    this.scene.tweens.add({ targets: this, x, y, duration: ms, ease: "Sine.easeInOut", onComplete: () => { try { onDone?.(); } catch (e) { console.error("[Gull]", e); } } });
  }

  setSize(size: number) {
    this.size = size;
    this.setScale(this.facing * size, size);
    return this;
  }

  call() {
    gullCall();
  }

  images(): Phaser.GameObjects.Image[] {
    return this.frames.filter((f): f is Phaser.GameObjects.Image => f instanceof Phaser.GameObjects.Image);
  }

  destroy(fromScene?: boolean) {
    this.timer.remove();
    if (!fromScene) this.scene?.tweens.killTweensOf(this);
    super.destroy(fromScene);
  }
}
