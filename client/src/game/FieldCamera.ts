import * as Phaser from "phaser";

export interface ViewRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FieldCameraOptions {
  worldWidth: number;
  worldHeight: number;
  bounds?: ViewRect;
  margin: number;
  marginX?: number;
  maxZoom: number;
  onTap: (worldX: number, worldY: number) => void;
  grab?: {
    down: (worldX: number, worldY: number) => void;
    move: (worldX: number, worldY: number, slipped: boolean) => void;
    up: (worldX: number, worldY: number) => boolean;
  };
}

const TAP_SLOP = 14;

const livePointers = new Set<number>();
if (typeof window !== "undefined") {
  const add = (e: PointerEvent) => void livePointers.add(e.pointerId);
  const remove = (e: PointerEvent) => void livePointers.delete(e.pointerId);
  window.addEventListener("pointerdown", add, true);
  window.addEventListener("pointerup", remove, true);
  window.addEventListener("pointercancel", remove, true);
  window.addEventListener("pointermove", (e) => e.pointerType === "mouse" && e.buttons === 0 && livePointers.delete(e.pointerId), true);
  window.addEventListener("blur", () => livePointers.clear());
}

export class FieldCamera {
  private cam: Phaser.Cameras.Scene2D.Camera;
  private rect: ViewRect = { x: 0, y: 0, w: 1, h: 1 };
  private zoom = 1;
  private screen = { w: 1, h: 1 };

  private activeId: number | null = null;
  private downAt: { x: number; y: number } | null = null;
  private slipped = false;

  constructor(scene: Phaser.Scene, private o: FieldCameraOptions) {
    this.cam = scene.cameras.main;
    scene.input.on("pointerdown", this.onDown, this);
    scene.input.on("pointermove", this.onMove, this);
    scene.input.on("pointerup", this.onUp, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.input.off("pointerdown", this.onDown, this);
      scene.input.off("pointermove", this.onMove, this);
      scene.input.off("pointerup", this.onUp, this);
    });
  }

  layout(rect: ViewRect, screenW: number, screenH: number) {
    const { margin, maxZoom } = this.o;
    const { w: ww, h: wh } = this.bounds();
    const marginX = this.o.marginX ?? margin;
    this.rect = rect;
    this.screen = { w: screenW, h: screenH };
    this.zoom = Math.min(rect.w / (ww + marginX * 2), rect.h / (wh + margin * 2), maxZoom);
    this.cam.setViewport(0, 0, screenW, screenH);
    this.cam.setZoom(this.zoom);
    const c = this.screenToWorld(screenW / 2, screenH / 2);
    this.cam.centerOn(c.x, c.y);
  }

  visibleWorld(): ViewRect {
    const a = this.screenToWorld(0, 0);
    const b = this.screenToWorld(this.screen.w, this.screen.h);
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  }

  freeWorld(): ViewRect {
    const a = this.screenToWorld(this.rect.x, this.rect.y);
    const b = this.screenToWorld(this.rect.x + this.rect.w, this.rect.y + this.rect.h);
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  }

  screenToWorld(sx: number, sy: number) {
    const { x, y, w, h } = this.rect;
    const b = this.bounds();
    return { x: b.x + b.w / 2 + (sx - (x + w / 2)) / this.zoom, y: b.y + b.h / 2 + (sy - (y + h / 2)) / this.zoom };
  }

  worldToScreen(wx: number, wy: number) {
    const { x, y, w, h } = this.rect;
    const b = this.bounds();
    return { x: x + w / 2 + (wx - b.x - b.w / 2) * this.zoom, y: y + h / 2 + (wy - b.y - b.h / 2) * this.zoom };
  }

  private bounds(): ViewRect {
    return this.o.bounds ?? { x: 0, y: 0, w: this.o.worldWidth, h: this.o.worldHeight };
  }

  get scale() {
    return this.zoom;
  }

  private onDown(p: Phaser.Input.Pointer) {
    if (this.activeId !== null && !livePointers.has(this.activeId)) this.activeId = null;
    if (this.activeId !== null) return;
    this.activeId = p.id;
    this.slipped = false;
    this.downAt = { x: p.x, y: p.y };
    if (this.o.grab) {
      const w = this.screenToWorld(p.x, p.y);
      this.o.grab.down(w.x, w.y);
    }
  }

  private onMove(p: Phaser.Input.Pointer) {
    if (p.id !== this.activeId || !this.downAt || !p.isDown) return;
    if (Phaser.Math.Distance.Between(p.x, p.y, this.downAt.x, this.downAt.y) > TAP_SLOP) this.slipped = true;
    if (this.o.grab) {
      const w = this.screenToWorld(p.x, p.y);
      this.o.grab.move(w.x, w.y, this.slipped);
    }
  }

  private onUp(p: Phaser.Input.Pointer) {
    if (p.id !== this.activeId) return;
    this.activeId = null;
    const w = this.screenToWorld(p.x, p.y);
    const grabbed = this.o.grab?.up(w.x, w.y) ?? false;
    if (!grabbed && !this.slipped && this.downAt) this.o.onTap(w.x, w.y);
    this.downAt = null;
  }
}
