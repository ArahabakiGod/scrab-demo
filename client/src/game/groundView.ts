import * as Phaser from "phaser";
import { BLOCK_VIEW } from "./blocks/blockModel";
import { svd2 } from "./castShadow";
import type { Mat } from "./flatSprite";

export function groundMat(): Mat {
  const el = (BLOCK_VIEW.elevation * Math.PI) / 180;
  const yaw = (BLOCK_VIEW.yaw * Math.PI) / 180;
  const sa = Math.sin(el);
  return [Math.cos(yaw), -Math.sin(yaw), sa * Math.sin(yaw), sa * Math.cos(yaw)];
}

export function groundInv(m: Mat = groundMat()): Mat {
  const [a, b, c, d] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det];
}

export function toScreenVec(gx: number, gy: number, m: Mat = groundMat()): { x: number; y: number } {
  return { x: m[0] * gx + m[1] * gy, y: m[2] * gx + m[3] * gy };
}

export function toGroundVec(sx: number, sy: number, inv: Mat = groundInv()): { x: number; y: number } {
  return { x: inv[0] * sx + inv[1] * sy, y: inv[2] * sx + inv[3] * sy };
}

export class Flat {
  readonly container: Phaser.GameObjects.Container;
  readonly image: Phaser.GameObjects.Image;
  private rot = 0;
  private sx = 1;
  private sy = 1;
  private base = 1;
  private m: Mat = groundMat();

  constructor(scene: Phaser.Scene, key: string, size: number, depth: number) {
    this.image = scene.add.image(0, 0, key);
    this.container = scene.add.container(0, 0, [this.image]).setDepth(depth);
    this.base = size / Math.max(this.image.width, this.image.height);
    this.apply();
  }

  private apply() {
    const k = this.base;
    const [a, b, c, d] = this.m;
    const co = Math.cos(this.rot);
    const si = Math.sin(this.rot);
    // M = G * R(rot) * diag(sx, sy) * k
    const r00 = co * this.sx;
    const r01 = -si * this.sy;
    const r10 = si * this.sx;
    const r11 = co * this.sy;
    const t: Mat = [(a * r00 + b * r10) * k, (a * r01 + b * r11) * k, (c * r00 + d * r10) * k, (c * r01 + d * r11) * k];
    const s = svd2(t);
    this.container.setRotation(s.outer).setScale(s.sx, s.sy);
    this.image.setRotation(s.inner);
  }

  setPosition(x: number, y: number) {
    this.container.setPosition(x, y);
    return this;
  }

  setRotation(r: number) {
    this.rot = r;
    this.apply();
    return this;
  }

  setAngle(deg: number) {
    return this.setRotation((deg * Math.PI) / 180);
  }

  setScale(sx: number, sy = sx) {
    this.sx = sx;
    this.sy = sy;
    this.apply();
    return this;
  }

  setSize(size: number) {
    this.base = size / Math.max(this.image.width, this.image.height);
    this.apply();
    return this;
  }

  setAlpha(a: number) {
    this.container.setAlpha(a);
    return this;
  }

  setVisible(v: boolean) {
    this.container.setVisible(v);
    return this;
  }

  setFlip(x: boolean, y = false) {
    this.image.setFlip(x, y);
    return this;
  }

  setDepth(d: number) {
    this.container.setDepth(d);
    return this;
  }

  get x() {
    return this.container.x;
  }

  get y() {
    return this.container.y;
  }

  destroy() {
    this.container.destroy();
  }
}
