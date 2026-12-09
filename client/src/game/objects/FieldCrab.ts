import * as Phaser from "phaser";
import type { ViewRect } from "../FieldCamera";
import { CRAB_REF_SCALE, CRAB_SPRITE_WIDTH, Crab } from "./Crab";
import { Flag } from "./Flag";
import { Gull } from "./Gull";
import { getArt } from "../art";
import { heldFlagDef, keyed } from "../crabClips";
import { carryWind } from "../crabSfx";

const WALK_SPEED = 120;
const RUN_SPEED = 260;
const REST: [number, number] = [700, 2400];
const FIELD_SHARE = 0.3;
const OUTSIDE: [number, number] = [50, 150];
export const TAXI_DISTANCE = 520;
const GULL_SPEED = 620;
const GULL_OFFSCREEN = 160;
const GULL_BELLY = { x: 0, y: 30 };
const CARRY_RISE = 70;
const RELEASE_HEIGHT = 130;
const PX_PER_CYCLE = 1100;
const GRAB_LIFT_AT = 0.95;
const SOLE = { half: 0.3, depth: 0.1, edgeStep: 0.1 };
const NOTICE_MS = 420;
const PLANT_MS = 1000;
const PUFF = 0xe8cf94;
const STAND_FALLBACK = { x: -40, y: -14 };

export interface Pt {
  x: number;
  y: number;
}

export interface FieldCrabOptions {
  field: ViewRect;
  free: () => ViewRect;
  blocked: (x: number, y: number, halfW: number, halfD: number) => boolean;
  start: Pt;
  avoid?: (x: number, y: number) => boolean;
  depth: number;
  gullDepth: number;
  scale: () => number;
}

const RESCUE: Job = { id: -1, spot: { x: 0, y: 0 }, plant: () => undefined };

interface Job {
  id: number;
  spot: Pt;
  plant: (tilt: number) => void;
}

export class FieldCrab {
  private crab: Crab;
  private readonly home: Pt;
  private scene: Phaser.Scene;
  private epoch = 0;
  private queue: Job[] = [];
  private current: Job | null = null;
  private gull: Gull | null = null;
  private timers: Phaser.Time.TimerEvent[] = [];
  private busy = false;
  private hang = false;
  private grip: Pt = { x: 0, y: 0 };
  private wind: { stop(): void } | null = null;
  private groundAt: Pt | null = null;
  private cloud: Phaser.GameObjects.Container | null = null;
  private evac = false;
  private leaving = false;

  constructor(scene: Phaser.Scene, private o: FieldCrabOptions) {
    this.scene = scene;
    const start = o.start;
    this.home = start;
    this.crab = new Crab(scene, start.x, start.y, o.scale()).setDepth(o.depth);
    this.crab.setIdle("dig", () => this.idleReady());
    this.crab.onFx = (name) => this.safely(() => this.effect(name));
    this.crab.setHeldFlag(new Flag(scene, 0, 0, !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches));
    const update = (time: number) => this.safely(() => this.update(time));
    scene.events.on(Phaser.Scenes.Events.UPDATE, update);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      scene.events.off(Phaser.Scenes.Events.UPDATE, update);
      this.stopAll();
    });
    this.rest();
  }

  private s(): number {
    return this.o.scale();
  }

  private k(): number {
    return this.o.scale() / CRAB_REF_SCALE;
  }

  resize() {
    this.crab.setScale(this.s());
    this.gull?.setSize(this.k());
  }

  shadowImages() {
    return { crab: this.crab.shadowCaster(), gull: this.gull?.images() ?? [] };
  }

  private idleReady(): boolean {
    return !(this.current || this.hang || this.busy || this.evac || this.leaving);
  }

  private onPit(p: Pt = this.crab): boolean {
    const w = CRAB_SPRITE_WIDTH * this.s();
    return this.o.blocked(p.x, p.y, w * SOLE.half, w * SOLE.depth);
  }

  private freeNear(p: Pt): Pt {
    const w = CRAB_SPRITE_WIDTH * this.s();
    const free = this.o.free();
    const ok = (q: Pt) => q.x > free.x + 40 && q.x < free.x + free.w - 40 && q.y > free.y + 40 && q.y < free.y + free.h - 40 && !this.onPit(q) && !(this.o.avoid?.(q.x, q.y) ?? false);
    for (let r = 0; r <= 14; r++) {
      for (let a = 0; a < 8; a++) {
        const q = { x: p.x + Math.cos((a * Math.PI) / 4) * r * w * 0.25, y: p.y + Math.sin((a * Math.PI) / 4) * r * w * 0.25 };
        if (ok(q)) return q;
      }
    }
    return { x: free.x + free.w / 2, y: free.y + free.h * 0.85 };
  }

  private clampToPit(to: Pt): Pt | null {
    const from = { x: this.crab.x, y: this.crab.y };
    const dist = Phaser.Math.Distance.Between(from.x, from.y, to.x, to.y);
    const n = Math.max(1, Math.ceil(dist / (CRAB_SPRITE_WIDTH * this.s() * SOLE.edgeStep)));
    let last: Pt | null = null;
    for (let i = 1; i <= n; i++) {
      const q = { x: from.x + ((to.x - from.x) * i) / n, y: from.y + ((to.y - from.y) * i) / n };
      if (this.onPit(q)) break;
      last = q;
    }
    return last;
  }

  found(job: Job) {
    this.queue.push(job);
    if (!this.current && !this.evac) this.next();
  }

  cancel(id: number) {
    this.queue = this.queue.filter((j) => j.id !== id);
    if (this.current?.id === id) {
      this.current = null;
      if (this.release()) this.current = RESCUE;
      else this.next();
    }
  }


  private next() {
    this.abort();
    const job = this.queue.shift();
    if (!job) {
      this.current = null;
      if (this.onPit()) this.stepOut();
      else this.rest();
      return;
    }
    this.current = job;
    const e = this.epoch;
    const stand = this.standFor(job.spot);
    const far = Phaser.Math.Distance.Between(this.crab.x, this.crab.y, stand.x, stand.y) > TAXI_DISTANCE;
    const arrive = () => this.plant(job);
    if (far) {
      this.taxi(stand, arrive);
    } else {
      this.surprise(() => {
        if (e !== this.epoch) return;
        this.walkTo(stand, RUN_SPEED, arrive);
      });
    }
  }

  private standFor(spot: Pt): Pt {
    const def = heldFlagDef("plant_flag");
    const base = def ? this.crab.flagBaseAt("plant_flag", def.show[1]) : null;
    if (!base) return { x: spot.x + STAND_FALLBACK.x, y: spot.y + STAND_FALLBACK.y };
    return { x: spot.x - base[0] * this.s(), y: spot.y - base[1] * this.s() };
  }

  private surprise(done: () => void) {
    const e = this.epoch;
    this.busy = true;
    const finish = () => {
      this.busy = false;
      if (e === this.epoch) done();
    };
    if (this.crab.playClip("surprise", { force: true, onDone: finish })) return;
    this.scene.tweens.add({ targets: this.crab, y: this.crab.y - 16, duration: 110, yoyo: true, ease: "Quad.easeOut" });
    this.after(NOTICE_MS, finish);
  }

  private plant(job: Job) {
    const e = this.epoch;
    this.crab.setDepth(this.o.depth - 1.6);
    const finish = () => {
      if (e !== this.epoch) return;
      this.current = null;
      this.next();
    };
    if (this.crab.playClip("plant_flag", { force: true, hardIn: this.landed, onDone: finish })) {
      this.landed = false;
      return;
    }
    if (!this.crab.playGesture("plant", PLANT_MS)) {
      this.scene.tweens.add({ targets: this.crab, angle: 3, duration: PLANT_MS / 2, yoyo: true, ease: "Sine.easeInOut" });
    }
    this.after(PLANT_MS / 2, () => {
      if (e !== this.epoch) return;
      this.puff(job.spot.x, job.spot.y);
      job.plant(0);
    });
    this.after(PLANT_MS, finish);
  }
  private landed = false;


  private taxi(stand: Pt, arrive: () => void) {
    const e = this.epoch;
    const free = this.o.free();
    const crab = this.crab;
    const fromLeft = crab.x - free.x < free.x + free.w - crab.x;
    const [gx, gy] = crab.gripLocal();
    this.grip = { x: gx * this.s(), y: gy * this.s() };
    this.groundAt = stand;
    const gull = new Gull(this.scene, fromLeft ? free.x - GULL_OFFSCREEN : free.x + free.w + GULL_OFFSCREEN, crab.y - 220).setDepth(this.o.gullDepth).setSize(this.k());
    this.gull = gull;
    const flight = (a: Pt, b: Pt) => Math.max(250, (Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y) / GULL_SPEED) * 1000);
    let ready = 0;
    const meet = () => {
      if (e !== this.epoch || ++ready < 2) return;
      this.grab(gull, stand, fromLeft, arrive);
    };
    this.surprise(meet);
    const hover = { x: crab.x + this.grip.x - GULL_BELLY.x * this.k(), y: crab.y + this.grip.y - GULL_BELLY.y * this.k() };
    gull.call();
    gull.flyTo(hover.x, hover.y, flight(gull, hover), meet);
  }

  private grab(gull: Gull, stand: Pt, fromLeft: boolean, arrive: () => void) {
    const e = this.epoch;
    const crab = this.crab;
    const rise = () => {
      if (e !== this.epoch) return;
      this.hang = true;
      gull.setDepth(this.o.depth - 0.01);
      this.wind = carryWind(0.8);
      this.scene.tweens.add({ targets: gull, y: gull.y - CARRY_RISE * this.k(), duration: 750, ease: "Sine.easeInOut" });
    };
    const carry = () => {
      if (e !== this.epoch) return;
      this.carry(gull, stand, fromLeft, arrive);
    };
    if (crab.playClip("gull_grab", { force: true, hardIn: true, hardOut: true, onDone: carry })) {
      this.after(GRAB_LIFT_AT * 1000, rise);
    } else {
      this.after(600, () => { rise(); this.after(750, carry); });
    }
  }

  private carry(gull: Gull, stand: Pt, fromLeft: boolean, arrive: () => void) {
    const e = this.epoch;
    const crab = this.crab;
    const cycleMs = crab.clipMs("gull_carry");
    const dest = { x: stand.x - this.grip.x + GULL_BELLY.x * this.k(), y: stand.y - RELEASE_HEIGHT * this.k() - this.grip.y + GULL_BELLY.y * this.k() };
    const dist = Phaser.Math.Distance.Between(gull.x, gull.y, dest.x, dest.y);
    const cycles = Math.max(1, Math.round(dist / (PX_PER_CYCLE * this.k())));
    const ms = cycleMs ? cycles * cycleMs : Math.max(900, (dist / GULL_SPEED) * 1000);
    if (cycleMs) crab.playClip("gull_carry", { force: true, loop: true, hardIn: true });
    gull.flyTo(dest.x, dest.y, ms, () => {
      if (e !== this.epoch) return;
      this.dropCrab(gull, stand, fromLeft, arrive);
    });
  }

  private dropCrab(gull: Gull, stand: Pt, fromLeft: boolean, arrive: () => void) {
    const e = this.epoch;
    const crab = this.crab;
    this.hang = false;
    this.wind?.stop();
    this.wind = null;
    gull.setDepth(this.o.gullDepth);
    const fallMs = crab.clipMs("gull_fall") ?? 450;
    const land = () => {
      if (e !== this.epoch) return;
      crab.setPosition(stand.x, stand.y);
      this.landed = true;
      const done = () => {
        if (e !== this.epoch) return;
        arrive();
      };
      if (!crab.playClip("land", { force: true, hardIn: true, hardOut: true, onDone: done })) this.after(300, done);
    };
    if (!crab.playClip("gull_fall", { force: true, hardIn: true, hardOut: true, onDone: land })) this.after(fallMs, land);
    this.scene.tweens.add({ targets: crab, x: stand.x, y: stand.y, duration: fallMs, ease: "Quad.easeIn" });
    this.leave(gull, fromLeft);
  }

  private leave(gull: Gull, toLeft: boolean) {
    if (this.gull === gull) this.gull = null;
    const free = this.o.free();
    gull.flyTo(toLeft ? free.x - GULL_OFFSCREEN : free.x + free.w + GULL_OFFSCREEN, gull.y - 120, 900, () => gull.destroy());
  }

  private release(): boolean {
    this.epoch++;
    const e = this.epoch;
    this.busy = false;
    this.landed = false;
    this.crab.stopWalk();
    this.crab.cancelGesture();
    this.scene.tweens.killTweensOf(this.crab);
    this.cloud?.destroy();
    this.cloud = null;
    this.crab.setScale(this.s()).setAngle(0).setDepth(this.o.depth);
    const gull = this.gull;
    if (!gull) return false;
    this.scene.tweens.killTweensOf(gull);
    gull.setDepth(this.o.gullDepth);
    const wasHanging = this.hang;
    this.hang = false;
    this.wind?.stop();
    this.wind = null;
    this.leave(gull, gull.x < this.crab.x);
    if (!wasHanging) return false;
    const ground = this.groundAt ?? { x: this.crab.x, y: this.crab.y + RELEASE_HEIGHT * this.k() };
    const crab = this.crab;
    const settle = () => {
      if (e !== this.epoch) return;
      this.current = null;
      this.next();
    };
    const land = () => {
      if (e !== this.epoch) return;
      crab.setPosition(ground.x, ground.y);
      if (!crab.playClip("land", { force: true, hardIn: true, hardOut: true, onDone: settle })) this.after(300, settle);
    };
    const fallMs = crab.clipMs("gull_fall") ?? 450;
    if (!crab.playClip("gull_fall", { force: true, hardIn: true, hardOut: true, onDone: land })) this.after(fallMs, land);
    this.scene.tweens.add({ targets: crab, x: ground.x, y: ground.y, duration: fallMs, ease: "Quad.easeIn" });
    return true;
  }


  private effect(name: string) {
    const crab = this.crab;
    const fx = this.o.gullDepth + 1;
    const k = this.k();
    switch (name) {
      case "surprise_burst":
        this.pop("fx_surprise", crab.x, crab.y - 26 * k, 96, { depth: fx, hold: 160, life: 520, grow: [0.5, 1.05] });
        this.rise("fx_joy", crab.x - 22 * k, crab.y - 38 * k, 32, fx, 34);
        this.rise("fx_joy", crab.x + 24 * k, crab.y - 44 * k, 26, fx, 44);
        break;
      case "puff_small":
        this.dustAt(crab.x, crab.y + 18 * k, 0.6);
        break;
      case "feathers": {
        const g = this.gull;
        if (!g) break;
        for (let i = 0; i < 4; i++) this.feather(g.x + Phaser.Math.Between(-14, 14) * k, g.y + 10 * k, i);
        break;
      }
      case "wind_lines":
        for (let i = 0; i < 3; i++) this.windLine(crab.x + ((i - 1) * 26 + Phaser.Math.Between(-6, 6)) * k, crab.y + Phaser.Math.Between(-30, -4) * k, i);
        break;
      case "land_dust":
        this.landDust(crab.x, crab.y + 20 * k);
        break;
      case "dust_cloud":
        this.startCloud();
        break;
      case "flag_pop":
        this.endCloud();
        this.rise("fx_joy", crab.x + 18 * k, crab.y - 38 * k, 28, fx, 30);
        break;
      case "plant_contact": {
        const job = this.current;
        if (!job) break;
        const def = heldFlagDef("plant_flag");
        const tilt = def ? keyed(def.tilt, def.show[1]) : 0;
        this.plantBurst(job.spot.x, job.spot.y);
        job.plant(tilt);
        break;
      }
      default:
        break;
    }
  }

  private art() {
    return getArt(this.scene);
  }

  private sprite(key: string, x: number, y: number, width: number, depth: number): Phaser.GameObjects.Image | null {
    const art = this.art();
    if (!art.has(key)) return null;
    const img = this.scene.add.image(x, y, art.key(key)).setDepth(depth);
    img.setScale((width * this.k()) / img.width);
    return img;
  }

  private pop(key: string, x: number, y: number, width: number, o: { depth: number; hold: number; life: number; grow: [number, number] }) {
    const img = this.sprite(key, x, y, width, o.depth);
    if (!img) return;
    const s = img.scale;
    img.setScale(s * o.grow[0]).setAlpha(0);
    this.scene.tweens.add({ targets: img, scale: s * o.grow[1], alpha: 1, duration: 180, ease: "Back.easeOut" });
    this.scene.tweens.add({ targets: img, alpha: 0, delay: o.hold + 180, duration: Math.max(1, o.life - o.hold - 180), onComplete: () => img.destroy() });
  }

  private rise(key: string, x: number, y: number, width: number, depth: number, dy: number) {
    const img = this.sprite(key, x, y, width, depth);
    if (!img) return;
    img.setAlpha(0).setScale(img.scale * 0.5);
    this.scene.tweens.add({ targets: img, y: y - dy * this.k(), scale: img.scale * 2, alpha: { from: 1, to: 0 }, angle: Phaser.Math.Between(-18, 18), duration: 750, ease: "Quad.easeOut", onComplete: () => img.destroy() });
  }

  private feather(x: number, y: number, i: number) {
    const img = this.sprite(`fx_feather_${(i % 2) + 1}`, x, y, 20, this.o.gullDepth + 1);
    if (!img) return;
    img.setAngle(Phaser.Math.Between(-40, 40));
    const drift = Phaser.Math.Between(-26, 26);
    this.scene.tweens.add({ targets: img, y: y + Phaser.Math.Between(60, 110) * this.k(), duration: Phaser.Math.Between(1100, 1600), ease: "Sine.easeOut" });
    this.scene.tweens.add({ targets: img, x: { from: x, to: x + drift * this.k() }, angle: img.angle + Phaser.Math.Between(-80, 80), alpha: { from: 1, to: 0 }, duration: Phaser.Math.Between(1100, 1600), ease: "Sine.easeInOut", onComplete: () => img.destroy() });
  }

  private windLine(x: number, y: number, i: number) {
    const img = this.sprite(`fx_wind_${(i % 3) + 1}`, x, y, 46, this.o.depth - 0.5);
    if (!img) return;
    img.setAngle(i % 2 ? -90 : 90).setAlpha(0.9);
    this.scene.tweens.add({ targets: img, y: y - 70 * this.k(), alpha: 0, duration: 380, ease: "Quad.easeOut", onComplete: () => img.destroy() });
  }

  private landDust(x: number, y: number) {
    const depth = this.o.depth + 0.5;
    const ring = this.sprite("fx_dust_ring", x, y, 70, depth);
    if (ring) {
      const s = ring.scale;
      ring.setScale(s * 0.45);
      this.scene.tweens.add({ targets: ring, scale: s * 1.35, alpha: { from: 1, to: 0 }, duration: 520, ease: "Quad.easeOut", onComplete: () => ring.destroy() });
    }
    this.dustAt(x - 26 * this.k(), y - 4 * this.k(), 0.7);
    this.dustAt(x + 26 * this.k(), y - 4 * this.k(), 0.7);
  }

  private dustAt(x: number, y: number, size: number) {
    const key = `fx_dust_cloud_${Phaser.Math.Between(1, 2)}`;
    const img = this.sprite(key, x, y, 34 * size, this.o.depth + 0.5);
    if (!img) { this.puff(x, y); return; }
    const s = img.scale;
    img.setScale(s * 0.4).setAngle(Phaser.Math.Between(-20, 20));
    this.scene.tweens.add({ targets: img, scale: s * 1.1, y: y - 14 * this.k(), alpha: { from: 0.95, to: 0 }, duration: 600, ease: "Quad.easeOut", onComplete: () => img.destroy() });
  }

  private startCloud() {
    this.endCloud(true);
    const art = this.art();
    if (!art.has("fx_dust_cloud_1") && !art.has("fx_dust_cloud_2")) return;
    const kk = this.k();
    const c = this.scene.add.container(this.crab.x + 4 * kk, this.crab.y - 20 * kk).setDepth(this.o.gullDepth + 0.5);
    const parts: [string, number, number, number][] = [["fx_dust_cloud_1", -12, 2, 74], ["fx_dust_cloud_2", 14, -6, 62], ["fx_dust_cloud_1", 2, -16, 52]];
    for (const [key, dx, dy, w] of parts) {
      if (!art.has(key)) continue;
      const img = this.scene.add.image(dx * kk, dy * kk, art.key(key));
      img.setScale((w * kk) / img.width);
      c.add(img);
      this.scene.tweens.add({ targets: img, scale: img.scale * 1.12, angle: { from: -6, to: 6 }, duration: 160 + Phaser.Math.Between(0, 60), yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    }
    c.setScale(0.3).setAlpha(0);
    this.scene.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 220, ease: "Back.easeOut" });
    this.cloud = c;
  }

  private endCloud(immediate = false) {
    const c = this.cloud;
    this.cloud = null;
    if (!c) return;
    if (immediate) { c.destroy(); return; }
    this.scene.tweens.add({ targets: c, scale: 1.5, alpha: 0, duration: 380, ease: "Quad.easeOut", onComplete: () => c.destroy() });
  }

  private plantBurst(x: number, y: number) {
    const depth = this.o.gullDepth + 0.5;
    const burst = this.sprite("fx_dust_burst", x, y - 4 * this.k(), 64, depth);
    if (burst) {
      const s = burst.scale;
      burst.setScale(s * 0.5);
      this.scene.tweens.add({ targets: burst, scale: s * 1.2, alpha: { from: 1, to: 0 }, duration: 520, ease: "Quad.easeOut", onComplete: () => burst.destroy() });
    }
    const crumbs = this.sprite("fx_crumbs", x, y - 8 * this.k(), 44, depth);
    if (crumbs) {
      const s = crumbs.scale;
      crumbs.setScale(s * 0.5);
      this.scene.tweens.add({ targets: crumbs, y: y - 34 * this.k(), scale: s * 1.1, alpha: { from: 1, to: 0 }, duration: 520, ease: "Quad.easeOut", onComplete: () => crumbs.destroy() });
    }
    if (!burst) this.puff(x, y);
  }


  private rest() {
    const e = this.epoch;
    this.after(Phaser.Math.Between(...REST), () => {
      if (e !== this.epoch || this.current) return;
      if (this.crab.busy) this.rest();
      else this.idle();
    });
  }

  private idle() {
    const e = this.epoch;
    const done = () => {
      if (e === this.epoch && !this.current) this.rest();
    };
    const roll = Math.random();
    if (roll < 0.5) this.stroll(done);
    else if (roll < 0.75) this.dig(done);
    else this.hop(done);
  }

  private walkTo(to: Pt, speed: number, done: () => void) {
    const e = this.epoch;
    const dist = Phaser.Math.Distance.Between(this.crab.x, this.crab.y, to.x, to.y);
    this.crab.walkTo(to.x, to.y, () => {
      if (e === this.epoch) done();
    }, Math.max(220, (dist / speed) * 1000));
  }

  private stroll(done: () => void) {
    const to = this.clampToPit(this.wanderTarget());
    if (!to || Phaser.Math.Distance.Between(this.crab.x, this.crab.y, to.x, to.y) < 12) this.after(300, done);
    else this.walkTo(to, WALK_SPEED, done);
  }

  private stepOut() {
    const e = this.epoch;
    this.leaving = true;
    this.walkTo(this.freeNear({ x: this.crab.x, y: this.crab.y }), RUN_SPEED, () => {
      this.leaving = false;
      if (e === this.epoch) this.rest();
    });
  }

  private dig(done: () => void) {
    const e = this.epoch;
    this.busy = true;
    this.scene.tweens.add({
      targets: this.crab,
      scaleY: this.s() * 0.82,
      duration: 150,
      yoyo: true,
      repeat: 3,
      onRepeat: () => this.safely(() => this.puff(this.crab.x + Phaser.Math.Between(-24, 24), this.crab.y + 20)),
      onComplete: () => this.safely(() => {
        this.busy = false;
        this.crab.setScale(this.s());
        if (e === this.epoch) done();
      }),
    });
  }

  private hop(done: () => void) {
    const e = this.epoch;
    this.busy = true;
    this.scene.tweens.add({
      targets: this.crab,
      y: this.crab.y - 22,
      duration: 160,
      yoyo: true,
      repeat: 1,
      ease: "Quad.easeOut",
      onComplete: () => this.safely(() => {
        this.busy = false;
        if (e === this.epoch) done();
      }),
    });
  }

  private wanderTarget(): Pt {
    let p = this.pickTarget();
    for (let i = 0; i < 12 && !(this.dry(p) && !this.onPit(p)); i++) p = this.pickTarget();
    return p;
  }

  private dry(p: Pt): boolean {
    const wet = this.o.avoid;
    if (!wet) return true;
    for (let k = 0; k <= 5; k++) if (wet(this.crab.x + ((p.x - this.crab.x) * k) / 5, this.crab.y + ((p.y - this.crab.y) * k) / 5)) return false;
    return true;
  }

  private pickTarget(): Pt {
    const free = this.o.free();
    const clamp = (p: Pt): Pt => ({ x: Phaser.Math.Clamp(p.x, free.x + 40, free.x + free.w - 40), y: Phaser.Math.Clamp(p.y, free.y + 40, free.y + free.h - 40) });
    const f = this.o.field;
    if (Math.random() < FIELD_SHARE) return clamp({ x: f.x + Math.random() * f.w, y: f.y + Math.random() * f.h });
    const out = Phaser.Math.Between(...OUTSIDE);
    switch (Phaser.Math.Between(0, 3)) {
      case 0: return clamp({ x: f.x + Math.random() * f.w, y: f.y - out });
      case 1: return clamp({ x: f.x + Math.random() * f.w, y: f.y + f.h + out });
      case 2: return clamp({ x: f.x - out, y: f.y + Math.random() * f.h });
      default: return clamp({ x: f.x + f.w + out, y: f.y + Math.random() * f.h });
    }
  }


  private update(_time: number) {
    if (this.hang && this.gull) this.crab.setPosition(this.gull.x + GULL_BELLY.x * this.k() - this.grip.x, this.gull.y + GULL_BELLY.y * this.k() - this.grip.y);
    // под крабом выкопали клетку: чайка уносит его (не во время находки, на чайке и при выходе из ямы)
    else if (!this.current && !this.evac && !this.leaving && this.crab.visible && this.onPit()) this.evacuate();
  }


  private evacuate() {
    this.abort();
    this.evac = true;
    const at = this.onPit(this.home) ? this.freeNear(this.home) : this.home;
    this.taxi(at, () => {
      this.evac = false;
      this.next();
    });
  }

  private puff(x: number, y: number) {
    for (let i = 0; i < 5; i++) {
      const art = getArt(this.scene);
      const g = art.has("prop_mote")
        ? this.scene.add.image(x, y, art.key("prop_mote")).setDisplaySize(8, 8).setDepth(this.o.gullDepth - 1)
        : this.scene.add.rectangle(x, y, 6, 6, PUFF).setDepth(this.o.gullDepth - 1);
      this.scene.tweens.add({
        targets: g,
        x: x + Phaser.Math.Between(-30, 30),
        y: y - Phaser.Math.Between(10, 38),
        alpha: 0,
        duration: Phaser.Math.Between(300, 520),
        ease: "Quad.easeOut",
        onComplete: () => g.destroy(),
      });
    }
  }

  private after(ms: number, fn: () => void) {
    this.timers.push(this.scene.time.delayedCall(ms, () => this.safely(fn)));
  }

  private safely(fn: () => void) {
    try {
      fn();
    } catch (e) {
      console.error("[FieldCrab]", e);
    }
  }

  private abort() {
    this.epoch++;
    this.timers.forEach((t) => t.remove());
    this.timers = [];
    this.scene.tweens.killTweensOf(this.crab);
    this.crab.stopWalk();
    this.crab.cancelGesture();
    this.busy = false;
    this.leaving = false;
    this.landed = false;
    this.crab.setScale(this.s()).setAngle(0).setDepth(this.o.depth);
    this.crab.shell.y = 0;
  }

  private stopAll() {
    this.abort();
    this.queue = [];
    this.wind?.stop();
    this.wind = null;
    this.cloud?.destroy();
    this.cloud = null;
    this.gull?.destroy();
    this.gull = null;
  }
}
