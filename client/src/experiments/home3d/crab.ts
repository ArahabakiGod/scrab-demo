import * as T from "three";
import type { HomeSpace, LabPose } from "@scrab/shared/home-space";
import { walkPath, type WalkPoint } from "@scrab/shared/home-walk";

const STEP = { bob: 0.18, roll: 0.045, period: 90 };

export class RoomCrab {
  readonly group = new T.Group();
  readonly position: WalkPoint = { x: 0, z: 0 };
  private path: WalkPoint[] = [];
  private stick = { x: 0, z: 0 };
  private keys = new Set<string>();
  private enabled = false;
  private previous = 0;
  private sprite: T.Mesh;
  private spriteHeight: number;

  constructor(
    private space: HomeSpace,
    private layout: () => LabPose[],
    map: T.Texture,
    private wake: () => void,
  ) {
    const width = space.data.walk.spriteWidth;
    const image = map.image as HTMLImageElement;
    this.spriteHeight = (width * image.height) / image.width;
    this.sprite = new T.Mesh(
      new T.PlaneGeometry(width, this.spriteHeight),
      new T.MeshBasicMaterial({
        map,
        transparent: true,
        alphaTest: 0.06,
        toneMapped: false,
      }),
    );
    this.group.add(this.sprite);
    this.position.z = space.data.room.depth * 0.28;
    this.ensureFree();
    this.group.position.set(this.position.x, 0, this.position.z);
    window.addEventListener("keydown", this.keyDown);
    window.addEventListener("keyup", this.keyUp);
    window.addEventListener("blur", this.stop);
    document.addEventListener("visibilitychange", this.stop);
  }
  private clear(p: WalkPoint): boolean {
    const w = this.space.data.walk;
    return this.space.canWalk(this.layout(), p.x, p.z, w.radius, w.height);
  }
  private ensureFree(): void {
    if (this.clear(this.position)) return;
    for (
      let radius = 0;
      radius <=
      Math.max(this.space.data.room.width, this.space.data.room.depth);
      radius += 2
    )
      for (let a = 0; a < 24; a++) {
        const p = {
          x: Math.cos((a * Math.PI) / 12) * radius,
          z: Math.sin((a * Math.PI) / 12) * radius,
        };
        if (this.clear(p)) {
          Object.assign(this.position, p);
          return;
        }
      }
  }
  setEnabled(on: boolean): void {
    this.enabled = on;
    this.group.visible = on;
    this.stop();
    if (on) this.ensureFree();
    this.wake();
  }
  setStick(x: number, z: number): void {
    if (!this.enabled) return;
    this.stick = { x, z };
    this.path = [];
    this.wake();
  }
  go(to: WalkPoint): boolean {
    const w = this.space.data.walk;
    this.path = walkPath(
      this.space,
      this.layout(),
      this.position,
      to,
      w.radius,
      w.height,
    );
    this.wake();
    return this.path.length > 0;
  }
  stop = (): void => {
    this.keys.clear();
    this.stick = { x: 0, z: 0 };
    this.path = [];
    this.previous = 0;
    this.wake();
  };
  private keyDown = (e: KeyboardEvent): void => {
    if (
      !this.enabled ||
      (e.target instanceof HTMLElement &&
        /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))
    )
      return;
    if (
      ![
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
      ].includes(e.code)
    )
      return;
    e.preventDefault();
    this.keys.add(e.code);
    this.path = [];
    this.wake();
  };
  private keyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };
  tick(time: number, camera: T.Camera): boolean {
    const dt = this.previous
      ? Math.min((time - this.previous) / 1000, 0.05)
      : 0;
    this.previous = time;
    let dx =
      this.stick.x +
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
    let dz =
      this.stick.z +
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0) -
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0);
    const target = this.path[0];
    if (target) {
      dx = target.x - this.position.x;
      dz = target.z - this.position.z;
    }
    const length = Math.hypot(dx, dz),
      distance = Math.min(
        this.space.data.walk.speed * dt,
        target ? length : Infinity,
      );
    let moving = false;
    if (this.enabled && length > 0.001) {
      const divisor = target ? length : Math.max(1, length);
      const next = {
        x: this.position.x + (dx / divisor) * distance,
        z: this.position.z + (dz / divisor) * distance,
      };
      if (this.clear(next)) {
        Object.assign(this.position, next);
        moving = distance > 0;
      } else if (!target) {
        for (const axis of ["x", "z"] as const) {
          const slide = { ...this.position, [axis]: next[axis] };
          if (this.clear(slide)) {
            this.position[axis] = slide[axis];
            moving = true;
          }
        }
      } else this.path = [];
      if (
        target &&
        Math.hypot(target.x - this.position.x, target.z - this.position.z) <
          0.08
      ) {
        Object.assign(this.position, target);
        this.path.shift();
      }
    }
    this.group.position.set(this.position.x, 0, this.position.z);
    this.sprite.quaternion.copy(camera.quaternion);
    this.sprite.rotateZ(moving ? Math.sin(time / STEP.period) * STEP.roll : 0);
    const up = new T.Vector3(0, this.spriteHeight / 2, 0).applyQuaternion(
      camera.quaternion,
    );
    this.sprite.position.copy(up);
    if (moving)
      this.sprite.position.y +=
        Math.abs(Math.sin(time / STEP.period)) * STEP.bob;
    const active =
      this.enabled &&
      (!!this.path.length ||
        !!this.keys.size ||
        Math.hypot(this.stick.x, this.stick.z) > 0.01);
    if (!active) this.previous = 0;
    return active;
  }
  snapshot() {
    return {
      ...this.position,
      moving: !!this.path.length,
      route: this.path.map((p) => ({ ...p })),
    };
  }
  dispose(): void {
    window.removeEventListener("keydown", this.keyDown);
    window.removeEventListener("keyup", this.keyUp);
    window.removeEventListener("blur", this.stop);
    document.removeEventListener("visibilitychange", this.stop);
  }
}
