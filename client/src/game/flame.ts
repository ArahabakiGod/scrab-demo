import * as Phaser from "phaser";
import type { ItemFlameDef } from "@scrab/shared/data";
import type { Art } from "./art";
import { itemAnimsOn } from "./itemAnim";
import { useGame } from "../state/store";

export const FLAME = {
  frames: 6,
  fps: 9,
  base: [0.495, 0.97] as const,
  slim: 0.8,
  sway: { width: 0.06, tilt: 4, swayMs: 1700 },
  ember: { every: 900, spread: 1600, size: 0.28, rise: 1.8, drift: 0.5, ms: 900 },
  smoke: { size: 1.1, rise: 2.4, ms: 1300 },
};

const ANIM = "home_flame";

export interface FlameHost {
  uid: string;
  obj: Phaser.GameObjects.Container;
  x: number;
  y: number;
  h: number;
}

interface Burning {
  host: FlameHost;
  sprite: Phaser.GameObjects.Sprite;
  phase: number;
  nextEmber: number;
  last: { x: number; y: number; h: number; depth: number } | null;
  frame: number;
}

const reduced = () => !itemAnimsOn(useGame.getState().settings);

export class HomeFlames {
  private burning: Burning[] = [];
  private ready: boolean;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly art: Art,
  ) {
    const keys = Array.from({ length: FLAME.frames }, (_, i) => `fx_flame_${i + 1}`).filter((n) => art.has(n));
    this.ready = keys.length > 0;
    if (this.ready && !scene.anims.exists(ANIM)) {
      scene.anims.create({ key: ANIM, frames: keys.map((n) => ({ key: art.key(n) })), frameRate: FLAME.fps, repeat: -1 });
    }
  }

  static hostPoint(img: Phaser.GameObjects.Image, frameU: number, frameV: number): { x: number; y: number } {
    const lx = (frameU * img.width - img.displayOriginX) * img.scaleX;
    const ly = (frameV * img.height - img.displayOriginY) * img.scaleY;
    const a = Phaser.Math.DegToRad(img.angle);
    return { x: img.x + lx * Math.cos(a) - ly * Math.sin(a), y: img.y + lx * Math.sin(a) + ly * Math.cos(a) };
  }

  static height(flame: ItemFlameDef, ppc: number): number {
    return flame.cm * ppc;
  }

  sync(hosts: FlameHost[], off: Set<string>) {
    const was = new Map(this.burning.map((b) => [b.host.uid, b]));
    for (const b of this.burning) {
      if (off.has(b.host.uid) && b.last) this.smoke(b.last);
      b.sprite.destroy();
    }
    this.burning = [];
    if (!this.ready) return;
    const now = this.scene.time.now;
    for (const host of hosts) {
      if (!host.obj.scene) continue;
      const sprite = this.scene.add.sprite(host.x, host.y, this.art.key("fx_flame_1")).setOrigin(FLAME.base[0], FLAME.base[1]);
      const k = host.h / sprite.height;
      sprite.setScale(k * FLAME.slim, k);
      host.obj.add(sprite);
      const old = was.get(host.uid);
      const phase = old?.phase ?? Math.random() * Math.PI * 2;
      const frame = old?.frame ?? Math.floor(Math.random() * FLAME.frames);
      if (!reduced()) sprite.play({ key: ANIM, startFrame: frame });
      this.burning.push({ host, sprite, phase, nextEmber: old?.nextEmber ?? now + FLAME.ember.every * Math.random(), last: old?.last ?? null, frame });
    }
  }

  update(time: number, _delta: number) {
    if (this.burning.length === 0 || reduced()) return;
    for (const b of this.burning) {
      const { sprite, host } = b;
      if (!sprite.scene || !host.obj.scene) continue;
      const t = (time / FLAME.sway.swayMs) * Math.PI * 2 + b.phase;
      const k = host.h / sprite.height;
      sprite.setScale(k * FLAME.slim * (1 + FLAME.sway.width * Math.sin(t)), k);
      sprite.setAngle(-host.obj.angle + FLAME.sway.tilt * Math.sin(t * 0.7));
      b.last = { ...this.world(host, host.x, host.y), h: this.worldH(host), depth: host.obj.depth };
      b.frame = sprite.anims.currentFrame?.index ? sprite.anims.currentFrame.index - 1 : b.frame;
      if (time >= b.nextEmber && host.obj.visible && host.obj.alpha > 0.5) {
        b.nextEmber = time + FLAME.ember.every + Math.random() * FLAME.ember.spread;
        this.ember(b);
      }
    }
  }

  private world(host: FlameHost, x: number, y: number): { x: number; y: number } {
    const m = host.obj.getWorldTransformMatrix();
    return { x: m.getX(x, y), y: m.getY(x, y) };
  }

  private worldH(host: FlameHost): number {
    const m = host.obj.getWorldTransformMatrix();
    return host.h * Math.hypot(m.c, m.d);
  }

  private ember(b: Burning) {
    const n = 1 + Math.floor(Math.random() * 3);
    const key = `fx_ember_${n}`;
    if (!this.art.has(key)) return;
    const h = this.worldH(b.host);
    const at = this.world(b.host, b.host.x, b.host.y - b.host.h * 0.8);
    const e = this.scene.add.image(at.x, at.y, this.art.key(key)).setDepth(b.host.obj.depth + 0.0005);
    const size = (h * FLAME.ember.size) / Math.max(e.width, e.height);
    e.setScale(size).setAngle(Math.random() * 360);
    const { ms, rise, drift } = FLAME.ember;
    this.scene.tweens.add({
      targets: e,
      x: at.x + (Math.random() - 0.5) * h * drift,
      y: at.y - h * rise * (0.7 + Math.random() * 0.5),
      alpha: 0,
      scale: size * 0.4,
      angle: e.angle + (Math.random() - 0.5) * 180,
      duration: ms * (0.8 + Math.random() * 0.4),
      ease: "Sine.easeOut",
      onComplete: () => e.destroy(),
    });
  }

  private smoke(at: { x: number; y: number; h: number; depth: number }) {
    if (reduced()) return;
    const n = 1 + Math.floor(Math.random() * 2);
    const key = `fx_smoke_${n}`;
    if (!this.art.has(key)) return;
    const h = at.h;
    const s = this.scene.add.image(at.x, at.y, this.art.key(key)).setOrigin(0.5, 1).setDepth(at.depth + 0.0005).setAlpha(0.85);
    const size = (h * FLAME.smoke.size) / Math.max(s.width, s.height);
    s.setScale(size * 0.5);
    this.scene.tweens.add({
      targets: s,
      y: at.y - h * FLAME.smoke.rise,
      scale: size,
      alpha: 0,
      duration: FLAME.smoke.ms,
      ease: "Sine.easeOut",
      onComplete: () => s.destroy(),
    });
  }

  destroy() {
    for (const b of this.burning) b.sprite.destroy();
    this.burning = [];
  }
}
