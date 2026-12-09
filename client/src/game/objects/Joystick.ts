import * as Phaser from "phaser";
import { Colors } from "../theme";

const RADIUS = 90;
const DEAD_ZONE = 0.15;

export class Joystick {
  private base: Phaser.GameObjects.Arc;
  private knob: Phaser.GameObjects.Arc;
  private pointerId: number | null = null;
  readonly vector = new Phaser.Math.Vector2();

  constructor(scene: Phaser.Scene, private area: (x: number, y: number) => boolean) {
    this.base = scene.add.circle(0, 0, RADIUS, Colors.white, 0.35).setStrokeStyle(4, Colors.outline, 0.4).setDepth(100).setScrollFactor(0).setVisible(false);
    this.knob = scene.add.circle(0, 0, RADIUS * 0.45, Colors.coral, 0.85).setStrokeStyle(4, Colors.outline, 0.6).setDepth(101).setScrollFactor(0).setVisible(false);

    scene.input.on("pointerdown", this.onDown, this);
    scene.input.on("pointermove", this.onMove, this);
    scene.input.on("pointerup", this.onUp, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.input.off("pointerdown", this.onDown, this);
      scene.input.off("pointermove", this.onMove, this);
      scene.input.off("pointerup", this.onUp, this);
    });
  }

  get active() {
    return this.pointerId !== null;
  }

  private onDown(p: Phaser.Input.Pointer) {
    if (this.pointerId !== null || !this.area(p.x, p.y)) return;
    this.pointerId = p.id;
    this.base.setPosition(p.x, p.y).setVisible(true);
    this.knob.setPosition(p.x, p.y).setVisible(true);
    this.vector.set(0, 0);
  }

  private onMove(p: Phaser.Input.Pointer) {
    if (p.id !== this.pointerId) return;
    const dx = p.x - this.base.x;
    const dy = p.y - this.base.y;
    const len = Math.min(Math.hypot(dx, dy), RADIUS);
    const angle = Math.atan2(dy, dx);
    this.knob.setPosition(this.base.x + Math.cos(angle) * len, this.base.y + Math.sin(angle) * len);
    const strength = len / RADIUS;
    if (strength < DEAD_ZONE) this.vector.set(0, 0);
    else this.vector.set(Math.cos(angle) * strength, Math.sin(angle) * strength);
  }

  private onUp(p: Phaser.Input.Pointer) {
    if (p.id !== this.pointerId) return;
    this.pointerId = null;
    this.vector.set(0, 0);
    this.base.setVisible(false);
    this.knob.setVisible(false);
  }
}
