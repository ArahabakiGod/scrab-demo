import * as Phaser from "phaser";
import type { Art } from "./art";
import { boing, critterSound } from "./sfx";
import type { ViewRect } from "./FieldCamera";
import { Flat, toGroundVec } from "./groundView";
import type { Caster, ShadowLayer } from "./shadows";
import { hubSkyNow } from "../state/world";

export const ZONE_LAND: Record<string, string[]> = {
  picnic_meadow: ["butterfly", "ball"],
  dunes: ["burrow", "lizard", "tumbleweed"],
};

const SIZE = { butterfly: 11, ball: 13, lizard: 19, tumbleweed: 18, burrow: 14 };
const COUNT = { butterfly: 4, burrow: 3, tumbleweedPause: [14, 26] as [number, number] };
const NIGHT = { butterflyFrom: 0.25, butterflyTo: 0.75, sleepAt: 0.6, ease: 0.8, pollS: 1 };
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const BALL = { hop: 330, gravity: 1500, restitution: 0.45, minBounce: 70 };

export interface LandEnv {
  free: () => ViewRect;
  view: () => ViewRect;
  field: () => ViewRect;
  wet: (x: number, y: number) => boolean;
}

interface Thing {
  update(t: number, dt: number): void;
  tap(x: number, y: number): boolean;
  destroy(): void;
}

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);

export class LandLife {
  private things: Thing[] = [];
  readonly burrows: { x: number; y: number }[] = [];
  night = 0;
  private nightAim = 0;
  private nightPoll = 0;
  private nightFresh = true;

  constructor(
    readonly scene: Phaser.Scene,
    readonly art: Art,
    readonly env: LandEnv,
    readonly px: number,
    readonly depth: number,
    zone: string,
    private shadow: ShadowLayer | null = null,
  ) {
    const kinds = ZONE_LAND[zone] ?? [];
    for (const kind of kinds) {
      if (kind === "burrow") for (let i = 0; i < COUNT.burrow; i++) this.burrow();
    }
    for (const kind of kinds) {
      if (kind === "butterfly") for (let i = 0; i < COUNT.butterfly; i++) this.add(Butterfly.make(this, i));
      else if (kind === "ball") this.add(Ball.make(this));
      else if (kind === "lizard") this.add(Lizard.make(this));
      else if (kind === "tumbleweed") this.add(Tumbleweed.make(this));
    }
  }

  private add(t: Thing | null) {
    if (t) this.things.push(t);
  }

  private burrow() {
    const img = this.image("amb_burrow", SIZE.burrow, 0.45);
    const p = this.spot(40);
    if (!img || !p) return img?.destroy();
    img.setPosition(p.x, p.y);
    this.burrows.push(p);
  }

  cast(img: Phaser.GameObjects.Image, c: Caster = {}) {
    this.shadow?.follow(img, c);
    return img;
  }

  image(name: string, size: number, d = 0.5): Phaser.GameObjects.Image | null {
    if (!this.art.has(name)) return null;
    const img = this.scene.add.image(0, 0, this.art.key(name)).setDepth(this.depth + d);
    img.setScale((size * this.px) / Math.max(img.width, img.height));
    this.cast(img);
    return img;
  }

  flat(name: string, size: number, d = 0.5): Flat | null {
    if (!this.art.has(name)) return null;
    const f = new Flat(this.scene, this.art.key(name), size * this.px, this.depth + d);
    this.cast(f.image, name.includes("butterfly") ? { altitude: 70 } : {});
    return f;
  }

  static ground(heading: number): number {
    const g = toGroundVec(Math.cos(heading), Math.sin(heading));
    return Math.atan2(g.y, g.x);
  }

  ok(x: number, y: number, pad = 0): boolean {
    const f = this.env.field();
    if (x > f.x - pad && x < f.x + f.w + pad && y > f.y - pad && y < f.y + f.h + pad) return false;
    return !this.env.wet(x, y);
  }

  spot(pad = 30, near?: { x: number; y: number; r: number }): { x: number; y: number } | null {
    const v = this.env.free();
    for (let i = 0; i < 60; i++) {
      const x = v.x + 30 + Math.random() * Math.max(1, v.w - 60);
      const y = v.y + 30 + Math.random() * Math.max(1, v.h - 60);
      if (near && dist(x, y, near.x, near.y) > near.r) continue;
      if (this.ok(x, y, pad) && this.burrows.every((b) => dist(b.x, b.y, x, y) > 120)) return { x, y };
    }
    return null;
  }

  tap(x: number, y: number): boolean {
    for (const t of this.things) if (t.tap(x, y)) return true;
    return false;
  }

  update(time: number, delta: number) {
    const t = time / 1000;
    const dt = Math.min(0.1, delta / 1000);
    this.nightPoll -= dt;
    if (this.nightPoll <= 0) {
      this.nightPoll = NIGHT.pollS;
      this.nightAim = hubSkyNow().night;
    }
    if (this.nightFresh) {
      this.night = this.nightAim;
      this.nightFresh = false;
    } else this.night += (this.nightAim - this.night) * Math.min(1, dt * NIGHT.ease);
    for (const th of this.things) th.update(t, dt);
  }

  destroy() {
    for (const t of this.things) t.destroy();
    this.things = [];
  }
}

class Butterfly implements Thing {
  private heading = Math.random() * 6.28;
  private speed = 34 + Math.random() * 24;
  private flee = 0;
  private ph = Math.random() * 6.28;
  private rest = 0;

  static make(life: LandLife, i: number): Butterfly | null {
    const img = life.flat(i % 2 === 0 ? "amb_butterfly_orange" : "amb_butterfly_blue", SIZE.butterfly, 4.5);
    if (!img) return null;
    const v = life.env.free();
    return new Butterfly(life, img, v.x + Math.random() * v.w, v.y + Math.random() * v.h);
  }

  private constructor(private life: LandLife, private img: Flat, private x: number, private y: number) {}

  update(t: number, dt: number) {
    const day = 1 - smooth(NIGHT.butterflyFrom, NIGHT.butterflyTo, this.life.night);
    this.img.setAlpha(day).setVisible(day > 0.01);
    if (day <= 0.01) return;
    const v = this.life.env.view();
    this.flee = Math.max(0, this.flee - dt);
    this.rest = Math.max(0, this.rest - dt);
    const fleeing = this.flee > 0;
    this.heading += (Math.sin(t * 1.3 + this.ph) * 1.6 + Math.sin(t * 0.37 + this.ph * 2) * 1.1) * dt;
    const cx = v.x + v.w / 2 - this.x;
    const cy = v.y + v.h / 2 - this.y;
    if (this.x < v.x + 20 || this.x > v.x + v.w - 20 || this.y < v.y + 20 || this.y > v.y + v.h - 20) this.heading += Math.sin(Math.atan2(cy, cx) - this.heading) * 3 * dt;
    const s = fleeing ? 210 : this.rest > 0 ? 0 : this.speed;
    this.x += Math.cos(this.heading) * s * dt;
    this.y += Math.sin(this.heading) * s * dt * 0.8;
    if (!fleeing && this.rest <= 0 && Math.random() < dt * 0.05) this.rest = 1.5 + Math.random() * 2;
    const f = this.rest > 0 ? 3 : fleeing ? 26 : 15;
    this.img.setScale(0.3 + 0.7 * Math.abs(Math.sin(t * f + this.ph)), 1);
    this.img.setPosition(this.x, this.y + Math.sin(t * 5 + this.ph) * 2);
    this.img.setRotation(LandLife.ground(this.heading) + Math.PI / 2);
  }

  tap(x: number, y: number): boolean {
    if (dist(x, y, this.x, this.y) > 70) return false;
    this.heading = Math.atan2(this.y - y, this.x - x);
    this.flee = 1.3;
    this.rest = 0;
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}

class Ball implements Thing {
  private vx = 0;
  private vy = 0;
  private r: number;
  private z = 0;
  private vz = 0;
  private caster: Caster = { rest: { x: 0, y: 0 }, altitude: 0 };

  static make(life: LandLife): Ball | null {
    const img = life.image("amb_beachball", SIZE.ball, 0.6);
    const p = life.spot(40);
    if (!img || !p) {
      img?.destroy();
      return null;
    }
    return new Ball(life, img, p.x, p.y);
  }

  private constructor(private life: LandLife, private img: Phaser.GameObjects.Image, private x: number, private y: number) {
    this.r = (SIZE.ball * life.px) / 2;
    img.setPosition(x, y);
    this.caster.rest = { x, y };
    life.cast(img, this.caster);
  }

  update(_t: number, dt: number) {
    if (this.z > 0 || this.vz > 0) {
      this.vz -= BALL.gravity * dt;
      this.z += this.vz * dt;
      if (this.z <= 0) {
        this.z = 0;
        const hit = -this.vz;
        this.vz = hit > BALL.minBounce ? hit * BALL.restitution : 0;
        if (hit > BALL.minBounce) boing(Math.min(0.6, hit / 600));
      }
    }
    const speed = Math.hypot(this.vx, this.vy);
    if (speed < 4) {
      this.vx = this.vy = 0;
      this.draw();
      return;
    }
    const v = this.life.env.free();
    const nx = this.x + this.vx * dt;
    const ny = this.y + this.vy * dt;
    const hitX = !this.life.ok(nx + Math.sign(this.vx) * this.r, this.y) || nx < v.x + this.r || nx > v.x + v.w - this.r;
    const hitY = !this.life.ok(this.x, ny + Math.sign(this.vy) * this.r) || ny < v.y + this.r || ny > v.y + v.h - this.r;
    if (hitX) this.vx *= -0.7;
    else this.x = nx;
    if (hitY) this.vy *= -0.7;
    else this.y = ny;
    if (hitX || hitY) boing(0.4);
    const k = Math.exp(-1.7 * dt);
    this.vx *= k;
    this.vy *= k;
    this.img.rotation += (this.vx / this.r) * dt;
    this.draw();
  }

  private draw() {
    this.img.setPosition(this.x, this.y - this.z);
    this.caster.rest = { x: this.x, y: this.y };
    this.caster.altitude = this.z;
  }

  tap(x: number, y: number): boolean {
    if (dist(x, y, this.x, this.y) > this.r * 1.7) return false;
    const a = Math.atan2(this.y - y, this.x - x);
    this.vx = Math.cos(a) * 300;
    this.vy = Math.sin(a) * 300;
    this.vz = BALL.hop;
    boing(0.8);
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}

const LIZARD = {
  walk: 60,
  dash: 420,
  walkAccel: 160,
  dashAccel: 1500,
  brakeZone: 28,
  walkStride: 0.5,
  dashStride: 0.9,
  crouchS: 0.16,
  crouchK: 0.93,
  reach: 46,
  shrink: 0.5,
  grow: 2.2,
  look: [2.5, 5] as [number, number],
  lookFor: 1.1,
  wiggle: 0.05,
  wiggleOld: 0.18,
};

class Lizard implements Thing {
  private state: "sit" | "crouch" | "walk" | "dash" | "hide" = "sit";
  private timer = 1 + Math.random() * 3;
  private heading = Math.random() * 6.28;
  private tx = 0;
  private ty = 0;
  private alpha = 1;
  private bed = false;
  private toBurrow = false;
  private vel = 0;
  private phase = 0;
  private grown = 1;
  private lookLeft = 0;
  private lookIn = LIZARD.look[0] + Math.random() * 2;
  private frame = "";

  static make(life: LandLife): Lizard | null {
    const img = life.flat("amb_lizard", SIZE.lizard, 0.55);
    const p = life.spot(40);
    if (!img || !p) {
      img?.destroy();
      return null;
    }
    return new Lizard(life, img, p.x, p.y);
  }

  private constructor(private life: LandLife, private img: Flat, private x: number, private y: number) {
    this.frame = "amb_lizard";
  }

  private go(x: number, y: number, state: "walk" | "dash", burrow = false) {
    this.tx = x;
    this.ty = y;
    this.state = state;
    this.toBurrow = burrow;
    this.heading = Math.atan2(y - this.y, x - this.x);
  }

  private show(name: string) {
    const art = this.life.art;
    if (!art.has(name)) name = "amb_lizard";
    if (name === this.frame) return;
    this.frame = name;
    this.img.image.setTexture(art.key(name));
  }

  private size(k: number) {
    const im = this.img.image;
    this.img.setSize(((SIZE.lizard * this.life.px) / 128) * Math.max(im.width, im.height) * k);
  }

  private nearestBurrow() {
    return this.life.burrows.reduce<{ x: number; y: number } | null>((best, c) => (!best || dist(c.x, c.y, this.x, this.y) < dist(best.x, best.y, this.x, this.y) ? c : best), null);
  }

  update(t: number, dt: number) {
    const sleeping = this.life.night > NIGHT.sleepAt;
    if (sleeping && !this.bed && this.state !== "hide" && this.state !== "dash" && this.state !== "crouch") {
      const b = this.nearestBurrow();
      if (b) {
        this.go(b.x, b.y, "walk", true);
        this.bed = true;
      } else {
        this.state = "hide";
        this.timer = 3;
      }
    }
    let k = 1;
    if (this.state === "sit") {
      this.vel = 0;
      this.timer -= dt;
      if (this.lookLeft > 0) this.lookLeft -= dt;
      else {
        this.lookIn -= dt;
        if (this.lookIn <= 0) {
          this.lookLeft = LIZARD.lookFor;
          this.lookIn = LIZARD.look[0] + Math.random() * (LIZARD.look[1] - LIZARD.look[0]);
        }
      }
      this.show(this.lookLeft > 0 ? "amb_lizard_look" : "amb_lizard");
      if (this.timer <= 0) {
        const p = this.life.spot(40, { x: this.x, y: this.y, r: 200 });
        if (p) this.go(p.x, p.y, "walk");
        else this.timer = 3;
      }
    } else if (this.state === "crouch") {
      this.vel = 0;
      this.timer -= dt;
      this.show("amb_lizard_crouch");
      k = LIZARD.crouchK;
      if (this.timer <= 0) this.state = "dash";
    } else if (this.state === "walk" || this.state === "dash") {
      const dashing = this.state === "dash";
      const d = dist(this.x, this.y, this.tx, this.ty);
      const want = dashing ? LIZARD.dash : LIZARD.walk * Math.max(0.3, Math.min(1, d / LIZARD.brakeZone));
      const acc = (dashing ? LIZARD.dashAccel : LIZARD.walkAccel) * dt;
      this.vel += Math.max(-acc, Math.min(acc, want - this.vel));
      const step = Math.max(this.vel, 8) * dt;
      this.phase += step / (SIZE.lizard * this.life.px * (dashing ? LIZARD.dashStride : LIZARD.walkStride));
      const q = this.phase % 1;
      if (dashing) this.show(q < 0.5 ? "amb_lizard_dash_a" : "amb_lizard_dash_b");
      else this.show(q < 0.25 ? "amb_lizard_walk_a" : q < 0.5 || q >= 0.75 ? "amb_lizard" : "amb_lizard_walk_b");
      if (this.toBurrow) k = 1 - (1 - LIZARD.shrink) * (1 - Math.min(1, d / LIZARD.reach)) ** 2;
      if (d <= step) {
        this.x = this.tx;
        this.y = this.ty;
        this.vel = 0;
        if (this.toBurrow) {
          this.state = "hide";
          this.timer = dashing ? 6 + Math.random() * 6 : 3;
        } else {
          this.state = "sit";
          this.timer = 3 + Math.random() * 5;
        }
      } else {
        this.x += ((this.tx - this.x) / d) * step;
        this.y += ((this.ty - this.y) / d) * step;
      }
    } else {
      this.vel = 0;
      k = LIZARD.shrink;
      this.timer -= dt;
      if (this.timer <= 0) {
        if (sleeping) this.timer = 3;
        else {
          this.bed = false;
          this.toBurrow = false;
          this.state = "sit";
          this.timer = 2 + Math.random() * 3;
        }
      }
    }
    const moving = this.state === "walk" || this.state === "dash";
    const target = this.state === "hide" ? 0 : 1;
    this.alpha += (target - this.alpha) * Math.min(1, dt * (this.state === "hide" ? 14 : 4));
    this.grown += (k - this.grown) * Math.min(1, dt * (k < this.grown ? 30 : LIZARD.grow));
    this.size(this.grown);
    const old = this.frame === "amb_lizard" && !this.life.art.has("amb_lizard_walk_a");
    const wig = moving ? Math.sin(t * (this.state === "dash" ? 40 : 14)) * (old ? LIZARD.wiggleOld : LIZARD.wiggle) : Math.sin(t * 0.7) * 0.03;
    this.img.setPosition(this.x, this.y);
    this.img.setRotation(LandLife.ground(this.heading) + 0.7 + wig);
    this.img.setAlpha(this.alpha);
  }

  tap(x: number, y: number): boolean {
    if (this.state === "hide" || this.state === "crouch" || dist(x, y, this.x, this.y) > 70) return false;
    const b = this.nearestBurrow();
    if (b) this.go(b.x, b.y, "dash", true);
    else this.go(this.x + (this.x - x) * 4, this.y + (this.y - y) * 4, "dash");
    if (this.life.art.has("amb_lizard_crouch")) {
      this.state = "crouch";
      this.timer = LIZARD.crouchS;
      this.vel = 0;
    }
    critterSound();
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}

class Tumbleweed implements Thing {
  private x = 0;
  private y = 0;
  private dir = 1;
  private timer: number;
  private active = false;
  private hop = 0;

  static make(life: LandLife): Tumbleweed | null {
    const img = life.image("amb_tumbleweed", SIZE.tumbleweed, 0.6);
    return img ? new Tumbleweed(life, img) : null;
  }

  private constructor(private life: LandLife, private img: Phaser.GameObjects.Image) {
    this.timer = 3 + Math.random() * 5;
    img.setVisible(false);
  }

  private lane(): number | null {
    const v = this.life.env.free();
    for (let i = 0; i < 40; i++) {
      const y = v.y + 40 + Math.random() * Math.max(1, v.h - 80);
      if (this.life.ok(v.x + v.w / 2, y, 50) && [0.1, 0.3, 0.5, 0.7, 0.9].every((k) => this.life.ok(v.x + v.w * k, y, 50))) return y;
    }
    return null;
  }

  update(_t: number, dt: number) {
    const v = this.life.env.view();
    if (!this.active) {
      this.timer -= dt;
      if (this.timer > 0) return;
      const y = this.lane();
      if (y === null) {
        this.timer = 4;
        return;
      }
      this.dir = Math.random() < 0.5 ? 1 : -1;
      this.x = this.dir > 0 ? v.x - 60 : v.x + v.w + 60;
      this.y = y;
      this.active = true;
      this.img.setVisible(true);
    }
    this.hop = Math.max(0, this.hop - dt * 2);
    this.x += this.dir * 95 * dt;
    this.img.rotation += this.dir * 2.4 * dt;
    const bounce = Math.abs(Math.sin(this.x * 0.04)) * 7 + Math.sin(this.hop * Math.PI) * 28;
    this.img.setPosition(this.x, this.y - bounce);
    if ((this.dir > 0 && this.x > v.x + v.w + 70) || (this.dir < 0 && this.x < v.x - 70)) {
      this.active = false;
      this.img.setVisible(false);
      this.timer = COUNT.tumbleweedPause[0] + Math.random() * (COUNT.tumbleweedPause[1] - COUNT.tumbleweedPause[0]);
    }
  }

  tap(x: number, y: number): boolean {
    if (!this.active || dist(x, y, this.x, this.y) > 60) return false;
    this.hop = 1;
    boing(0.5);
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}
