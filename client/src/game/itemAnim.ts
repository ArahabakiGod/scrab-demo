import * as Phaser from "phaser";
import type { FramesPartDef, ItemAnimDef, ItemAnimPartDef, ItemMaterial, SpinPartDef, SwayPartDef, SwimPartDef } from "@scrab/shared/data";
import type { Art } from "./art";
import { windChime } from "./materialSfx";
import { localHour } from "@scrab/shared/clock";
import type { DeviceSettings } from "../state/local";
import { useGame } from "../state/store";
import { useLookOverride } from "../state/world";

const LOW_CORES = 4;
const LOW_MEMORY_GB = 3;

export function itemAnimsOn(settings: Pick<DeviceSettings, "itemAnims">): boolean {
  if (typeof settings.itemAnims === "boolean") return settings.itemAnims;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency : 0;
  if (cores && cores <= LOW_CORES) return false;
  const memory = typeof navigator !== "undefined" ? (navigator as unknown as { deviceMemory?: number }).deviceMemory : undefined;
  if (memory && memory <= LOW_MEMORY_GB) return false;
  return true;
}

export const SWIM = {
  speedDefault: 2.6,
  cruiseMin: 0.55,
  cruiseMax: 1.05,
  accel: 7,
  brake: 2.2,
  minBrake: 0.18,
  arrive: 0.35,
  hopMin: 1.6,
  restChance: 0.45,
  restMin: 1,
  restMax: 3,
  bob: { cm: 0.12, hz: 0.55 },
  turn: 4.5,
  faceMin: 0.1,
  faceSpeed: 0.25,
  tilt: 14,
  fps: { idle: 3, move: 10 },
  inset: 0.5,
  bubble: { every: 5, spread: 7, mouth: 0.4, cm: 0.5, rise: 2.2, wobble: 0.15, hz: 1.3, fade: 0.3, max: 4 },
  hungry: { glass: 0.7, glassFrom: 0.78, restMul: 1.5 },
};

export const FEED = {
  count: [3, 5] as const,
  stagger: 0.8,
  spanX: [0.15, 0.85] as const,
  sink: 1.6,
  sway: 0.25,
  hz: 0.8,
  cm: 1,
  life: 14,
  fade: 2,
  eatReach: 0.45,
  chomp: [0.35, 0.8] as const,
  speedMul: 1.7,
  colors: [0xe8b04a, 0xd9583b, 0xf0c869],
};

export const MOTION = {
  draft: { every: 6, spread: 9, gust: 2.2, decay: 2.5 },
  chime: { chance: 0.6, gustSound: 0.3, pokeSound: 1 },
  beat: 1.7,
  beatMix: 0.35,
  poke: { sway: 3, spin: 5, frames: 2.2, decay: 1.6 },
};

export interface AnimBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AnimHost {
  uid: string;
  obj: Phaser.GameObjects.Container;
  img: Phaser.GameObjects.Image;
  box: AnimBox;
  flip: boolean;
  def: ItemAnimDef;
  material?: ItemMaterial;
  ppc: number;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Grain {
  gx: number;
  gy: number;
  age: number;
  phase: number;
  kind: number;
  obj: Phaser.GameObjects.Image | Phaser.GameObjects.Arc | null;
}

interface Bubble {
  x: number;
  y: number;
  x0: number;
  startY: number;
  age: number;
  phase: number;
  obj: Phaser.GameObjects.Image | null;
}

type Mode = "swim" | "rest" | "eat";

interface Swimmer {
  part: SwimPartDef;
  frames: string[];
  host: AnimHost;
  sprite: Phaser.GameObjects.Image | null;
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  face: number;
  mode: Mode;
  tx: number;
  ty: number;
  cruise: number;
  until: number;
  phase: number;
  frameT: number;
  nextBubble: number;
  hungry: boolean;
  grains: Grain[];
  bubbles: Bubble[];
}

interface Mover {
  part: SpinPartDef | SwayPartDef | FramesPartDef;
  frames: string[];
  host: AnimHost;
  sprite: Phaser.GameObjects.Image | null;
  turn: number;
  phase: number;
  phase2: number;
  frameT: number;
}

type Anim = Swimmer | Mover;

interface Stir {
  draft: number;
  nextDraft: number;
  poke: number;
}

const MAX_FRAMES = 8;

const isSwim = (a: Anim): a is Swimmer => a.part.kind === "swim";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class ItemAnims {
  private items = new Map<string, Anim[]>();
  private stirs = new Map<string, Stir>();
  private clock = 0;
  private wall = { now: 0, at: 0 };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly art: Art,
  ) {}

  private framesOf(part: ItemAnimPartDef): string[] {
    const numbered: string[] = [];
    for (let i = 1; i <= MAX_FRAMES && this.art.has(`${part.art}_${i}`); i++) numbered.push(`${part.art}_${i}`);
    if (numbered.length > 0) return numbered;
    return this.art.has(part.art) ? [part.art] : [];
  }

  canAnimate(def: ItemAnimDef): boolean {
    return def.parts.some((p) => this.framesOf(p).length > 0);
  }

  poke(uid: string) {
    const st = this.stirs.get(uid);
    if (st) st.poke = 1;
    const host = this.items.get(uid)?.[0]?.host;
    if (host && this.sways(uid)) windChime(host.material, MOTION.chime.pokeSound);
  }

  private sways(uid: string): boolean {
    return (this.items.get(uid) ?? []).some((a) => a.part.kind === "sway");
  }

  private onScreen(host: AnimHost): boolean {
    const b = host.obj.getBounds();
    return Phaser.Geom.Rectangle.Overlaps(this.scene.cameras.main.worldView, b);
  }

  sync(hosts: AnimHost[]): Set<string> {
    const prev = this.items;
    for (const list of prev.values()) for (const s of list) this.dropSprites(s);
    this.items = new Map();
    const stirs = this.stirs;
    this.stirs = new Map();
    const live = new Set<string>();
    if (!itemAnimsOn(useGame.getState().settings)) return live;
    for (const host of hosts) {
      if (!host.obj.scene) continue;
      const old = prev.get(host.uid);
      const list: Anim[] = [];
      host.def.parts.forEach((part, i) => {
        const frames = this.framesOf(part);
        if (frames.length === 0) return;
        const was = old?.[i];
        if (was && was.part.art === part.art && was.part.kind === part.kind) {
          was.host = host;
          was.part = part as never;
          was.frames = frames;
          list[i] = was;
        } else {
          list[i] = part.kind === "swim" ? this.fresh(host, part, frames) : this.mover(host, part, frames);
        }
      });
      const anims = list.filter(Boolean);
      if (anims.length === 0) continue;
      this.items.set(host.uid, anims);
      this.stirs.set(host.uid, stirs.get(host.uid) ?? { draft: 1, nextDraft: this.clock + rnd(1, MOTION.draft.every), poke: 0 });
      live.add(host.uid);
    }
    return live;
  }

  feed(uid: string) {
    for (const s of this.items.get(uid) ?? []) {
      if (!isSwim(s)) continue;
      const n = Math.round(rnd(FEED.count[0], FEED.count[1]));
      for (let i = 0; i < n; i++) {
        s.grains.push({
          gx: rnd(FEED.spanX[0], FEED.spanX[1]),
          gy: 0,
          age: -Math.random() * FEED.stagger,
          phase: Math.random() * Math.PI * 2,
          kind: 1 + Math.floor(Math.random() * 3),
          obj: null,
        });
      }
      s.hungry = false;
      s.mode = "eat";
    }
  }

  hungry(uid: string, on: boolean) {
    for (const s of this.items.get(uid) ?? []) if (isSwim(s)) s.hungry = on;
  }

  update(_time: number, delta: number) {
    if (this.items.size === 0) return;
    const dt = Math.min(delta / 1000, 0.1);
    this.clock += dt;
    for (const [uid, list] of this.items) {
      const st = this.stirs.get(uid);
      if (st && this.stir(st, dt) && Math.random() < MOTION.chime.chance && this.sways(uid)) {
        const host = list[0]?.host;
        if (host?.obj.scene && host.obj.visible && this.onScreen(host)) windChime(host.material, MOTION.chime.gustSound * (st.draft - 1) / (MOTION.draft.gust - 1));
      }
      for (const s of list) {
        const { host } = s;
        if (!host.obj.scene || !host.img.scene) continue;
        if (!host.obj.visible || host.obj.alpha <= 0.01) continue;
        if (isSwim(s)) this.step(s, dt);
        else this.move(s, st, dt);
      }
    }
  }

  destroy() {
    for (const list of this.items.values()) for (const s of list) this.dropSprites(s);
    this.items.clear();
    this.stirs.clear();
  }


  private mover(host: AnimHost, part: SpinPartDef | SwayPartDef | FramesPartDef, frames: string[]): Mover {
    return { part, frames, host, sprite: null, turn: Math.random() * 360, phase: Math.random() * Math.PI * 2, phase2: Math.random() * Math.PI * 2, frameT: Math.random() * frames.length };
  }

  private hourNow(): number {
    const fake = useLookOverride.getState().hour;
    if (fake !== null) return fake;
    const g = useGame.getState();
    if (g.now !== this.wall.now) this.wall = { now: g.now, at: this.clock };
    const ms = g.now + Math.min(1, this.clock - this.wall.at) * 1000;
    return localHour(ms, g.save?.timezone.id ?? "UTC");
  }

  private stir(st: Stir, dt: number): boolean {
    const d = MOTION.draft;
    let gust = false;
    if (this.clock >= st.nextDraft) {
      st.draft = Math.max(st.draft, rnd(1 + (d.gust - 1) * 0.5, d.gust));
      st.nextDraft = this.clock + rnd(d.every, d.every + d.spread);
      gust = true;
    }
    st.draft = 1 + (st.draft - 1) * Math.exp((-dt * 2.3) / d.decay);
    st.poke = Math.max(0, st.poke - dt / MOTION.poke.decay);
    return gust;
  }

  private move(m: Mover, st: Stir | undefined, dt: number) {
    const { host, part } = m;
    let sprite = m.sprite;
    if (!sprite?.scene) {
      sprite = this.scene.add.image(0, 0, this.art.key(m.frames[0] ?? part.art));
      if (part.under) host.obj.addAt(sprite, host.obj.getIndex(host.img));
      else host.obj.add(sprite);
      m.sprite = sprite;
    }
    const size = Math.max(1, part.cm * host.ppc);
    const k = size / Math.max(sprite.width, sprite.height, 1);
    const p = this.point(host, part.at[0], part.at[1]);
    const dir = host.flip ? -1 : 1;
    const ease = (st?.poke ?? 0) ** 2;
    sprite.setPosition(p.x, p.y).setScale(k).setFlipX(host.flip);
    if (part.kind === "spin" && part.clock) {
      sprite.setOrigin(0.5, 0.5);
      const h = this.hourNow();
      const turn = part.clock === "hour" ? (h % 12) * 30 : (h % 1) * 360;
      sprite.setAngle(host.img.angle + dir * turn);
    } else if (part.kind === "spin") {
      sprite.setOrigin(0.5, 0.5);
      m.turn = (m.turn + (part.speed ?? 0) * (1 + (MOTION.poke.spin - 1) * ease) * dt) % 360;
      sprite.setAngle(host.img.angle + dir * m.turn);
    } else if (part.kind === "sway") {
      sprite.setOrigin(0.5, 0);
      const w = (this.clock * Math.PI * 2) / part.period;
      const wave = (1 - MOTION.beatMix) * Math.sin(w + m.phase) + MOTION.beatMix * Math.sin(w / MOTION.beat + m.phase2);
      const amp = part.amp * (st?.draft ?? 1) * (1 + (MOTION.poke.sway - 1) * ease);
      sprite.setAngle(host.img.angle + dir * amp * wave);
    } else {
      sprite.setOrigin(host.flip ? 1 - part.pivot[0] : part.pivot[0], part.pivot[1]);
      sprite.setAngle(host.img.angle);
      m.frameT += dt * part.fps * (1 + (MOTION.poke.frames - 1) * ease);
      const key = this.art.key(m.frames[Math.floor(m.frameT) % m.frames.length] ?? part.art);
      if (sprite.texture.key !== key) sprite.setTexture(key);
    }
  }

  private fresh(host: AnimHost, part: SwimPartDef, frames: string[]): Swimmer {
    const s: Swimmer = {
      part,
      frames,
      host,
      sprite: null,
      nx: Math.random(),
      ny: Math.random(),
      vx: 0,
      vy: 0,
      face: Math.random() < 0.5 ? 1 : -1,
      mode: "swim",
      tx: 0.5,
      ty: 0.5,
      cruise: 0,
      until: 0,
      phase: Math.random() * Math.PI * 2,
      frameT: Math.random() * 4,
      nextBubble: this.clock + rnd(1, SWIM.bubble.every),
      hungry: false,
      grains: [],
      bubbles: [],
    };
    this.pickTarget(s);
    return s;
  }

  private dropSprites(s: Anim) {
    if (s.sprite?.scene) s.sprite.destroy();
    s.sprite = null;
    if (!isSwim(s)) return;
    for (const g of s.grains) {
      if (g.obj?.scene) g.obj.destroy();
      g.obj = null;
    }
    for (const b of s.bubbles) {
      if (b.obj?.scene) b.obj.destroy();
      b.obj = null;
    }
  }

  private point(host: AnimHost, u: number, v: number): { x: number; y: number } {
    const { img, box, flip } = host;
    const fu = flip ? 1 - (box.x + u * box.w) : box.x + u * box.w;
    const fv = box.y + v * box.h;
    const lx = (fu * img.width - img.displayOriginX) * img.scaleX;
    const ly = (fv * img.height - img.displayOriginY) * img.scaleY;
    const a = Phaser.Math.DegToRad(img.angle);
    return { x: img.x + lx * Math.cos(a) - ly * Math.sin(a), y: img.y + lx * Math.sin(a) + ly * Math.cos(a) };
  }

  private area(s: Swimmer): Rect {
    const [u0, v0, u1, v1] = s.part.area;
    const a = this.point(s.host, u0, v0);
    const b = this.point(s.host, u1, v1);
    return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
  }

  private pickTarget(s: Swimmer) {
    const { ppc } = s.host;
    const r = this.area(s);
    const aw = Math.max(1, r.x1 - r.x0);
    const ah = Math.max(1, r.y1 - r.y0);
    const glass = s.hungry && Math.random() < SWIM.hungry.glass;
    let tx = Math.random();
    let ty = glass ? rnd(SWIM.hungry.glassFrom, 1) : Math.random();
    for (let i = 0; i < 6; i++) {
      const d = Math.hypot((tx - s.nx) * aw, (ty - s.ny) * ah) / ppc;
      if (d >= SWIM.hopMin) break;
      tx = Math.random();
      ty = glass ? rnd(SWIM.hungry.glassFrom, 1) : Math.random();
    }
    s.tx = tx;
    s.ty = ty;
    s.cruise = (s.part.speed ?? SWIM.speedDefault) * rnd(SWIM.cruiseMin, SWIM.cruiseMax);
    s.mode = "swim";
  }

  private rest(s: Swimmer, factor = 1) {
    s.mode = "rest";
    s.until = this.clock + rnd(SWIM.restMin, SWIM.restMax) * factor;
  }

  private ensureSprite(s: Swimmer): Phaser.GameObjects.Image {
    if (s.sprite?.scene) return s.sprite;
    const sprite = this.scene.add.image(0, 0, this.art.key(s.frames[0] ?? s.part.art));
    s.host.obj.add(sprite);
    s.sprite = sprite;
    return sprite;
  }

  private step(s: Swimmer, dt: number) {
    const { host, part } = s;
    const { ppc } = host;
    const sprite = this.ensureSprite(s);
    const size = Math.max(1, part.cm * ppc);
    const k = size / Math.max(sprite.width, sprite.height, 1);

    const r = this.area(s);
    const aw = Math.max(1, r.x1 - r.x0);
    const ah = Math.max(1, r.y1 - r.y0);
    const insetX = Math.min(size * SWIM.inset, aw * 0.4);
    const insetY = Math.min(size * SWIM.inset, ah * 0.4);
    const iw = Math.max(1, aw - insetX * 2);
    const ih = Math.max(1, ah - insetY * 2);
    const px = r.x0 + insetX + s.nx * iw;
    const py = r.y0 + insetY + s.ny * ih;

    this.feeding(s, dt, r, aw, ah, px, py, size);

    if (s.mode === "rest" && this.clock >= s.until) this.pickTarget(s);
    const toX = (s.tx - s.nx) * iw;
    const toY = (s.ty - s.ny) * ih;
    const dist = Math.hypot(toX, toY) / ppc;
    let want = 0;
    const waiting = s.mode === "rest" || (s.mode === "eat" && this.clock < s.until);
    if (!waiting) {
      const mul = s.mode === "eat" ? FEED.speedMul : 1;
      want = s.cruise * mul * clamp(dist / SWIM.brake, SWIM.minBrake, 1);
    }
    const dirX = dist > 1e-6 ? toX / ppc / dist : 0;
    const dirY = dist > 1e-6 ? toY / ppc / dist : 0;
    let dvx = dirX * want - s.vx;
    let dvy = dirY * want - s.vy;
    const dv = Math.hypot(dvx, dvy);
    const maxDv = SWIM.accel * dt;
    if (dv > maxDv) {
      dvx *= maxDv / dv;
      dvy *= maxDv / dv;
    }
    s.vx += dvx;
    s.vy += dvy;
    s.nx = clamp(s.nx + (s.vx * ppc * dt) / iw, 0, 1);
    s.ny = clamp(s.ny + (s.vy * ppc * dt) / ih, 0, 1);

    if (s.mode === "swim" && dist < SWIM.arrive) {
      if (Math.random() < SWIM.restChance) this.rest(s, s.hungry && s.ty >= SWIM.hungry.glassFrom ? SWIM.hungry.restMul : 1);
      else this.pickTarget(s);
    }

    const speed = Math.hypot(s.vx, s.vy);
    if (Math.abs(s.vx) > SWIM.faceSpeed) {
      const aim = s.vx > 0 ? 1 : -1;
      s.face += clamp(aim - s.face, -SWIM.turn * dt, SWIM.turn * dt);
    }
    const width = Math.abs(s.face) < SWIM.faceMin ? (s.face < 0 ? -SWIM.faceMin : SWIM.faceMin) : s.face;
    const bob = Math.sin(this.clock * SWIM.bob.hz * Math.PI * 2 + s.phase) * SWIM.bob.cm * ppc;
    sprite.setPosition(px, py + bob);
    sprite.setScale(k * width, k);
    const ref = Math.max(0.1, s.cruise || s.part.speed || SWIM.speedDefault);
    sprite.setAngle(host.img.angle + (s.face >= 0 ? 1 : -1) * SWIM.tilt * clamp(s.vy / ref, -1, 1));

    const move = clamp(speed / Math.max(0.1, part.speed ?? SWIM.speedDefault), 0, 1);
    s.frameT += dt * (SWIM.fps.idle + (SWIM.fps.move - SWIM.fps.idle) * move);
    const seq = s.frames.length === 3 ? [0, 1, 2, 1] : s.frames.map((_, i) => i);
    const key = this.art.key(s.frames[seq[Math.floor(s.frameT) % seq.length] ?? 0] ?? s.part.art);
    if (sprite.texture.key !== key) sprite.setTexture(key);

    this.bubbles(s, r, px, py, size, width, dt);
  }

  private feeding(s: Swimmer, dt: number, r: Rect, aw: number, ah: number, px: number, py: number, size: number) {
    if (s.grains.length === 0) return;
    const { ppc, obj } = s.host;
    let near: Grain | null = null;
    let nearD = Infinity;
    for (let i = s.grains.length - 1; i >= 0; i--) {
      const g = s.grains[i];
      if (!g) continue;
      g.age += dt;
      if (g.age < 0) continue;
      g.gy = Math.min(1, g.gy + (FEED.sink * ppc * dt) / ah);
      const gx = r.x0 + g.gx * aw + Math.sin(g.age * FEED.hz * Math.PI * 2 + g.phase) * FEED.sway * ppc;
      const gy = r.y0 + g.gy * ah;
      if (g.age > FEED.life) {
        if (g.obj?.scene) g.obj.destroy();
        s.grains.splice(i, 1);
        continue;
      }
      if (!g.obj?.scene) {
        const name = `fx_food_${g.kind}`;
        if (this.art.has(name)) {
          const img = this.scene.add.image(0, 0, this.art.key(name));
          img.setData("k", (FEED.cm * ppc) / Math.max(img.width, img.height, 1));
          g.obj = img;
        } else {
          const c = FEED.colors[g.kind % FEED.colors.length];
          g.obj = this.scene.add.circle(0, 0, Math.max(1, (FEED.cm * ppc) / 2), c);
          g.obj.setData("k", 1);
        }
        obj.add(g.obj);
      }
      g.obj.setPosition(gx, gy).setScale(g.obj.getData("k") as number).setAlpha(clamp((FEED.life - g.age) / FEED.fade, 0, 1));
      const d = Math.hypot(gx - px, gy - py);
      if (d < size * FEED.eatReach) {
        g.obj.destroy();
        s.grains.splice(i, 1);
        s.until = this.clock + rnd(FEED.chomp[0], FEED.chomp[1]);
        this.puff(s, px, py, size);
        continue;
      }
      if (d < nearD) {
        nearD = d;
        near = g;
      }
    }
    if (near) {
      const insetX = Math.min(size * SWIM.inset, aw * 0.4);
      const insetY = Math.min(size * SWIM.inset, ah * 0.4);
      const gx = r.x0 + near.gx * aw + Math.sin(near.age * FEED.hz * Math.PI * 2 + near.phase) * FEED.sway * ppc;
      const gy = r.y0 + near.gy * ah;
      s.tx = clamp((gx - r.x0 - insetX) / Math.max(1, aw - insetX * 2), 0, 1);
      s.ty = clamp((gy - r.y0 - insetY) / Math.max(1, ah - insetY * 2), 0, 1);
      s.cruise = s.part.speed ?? SWIM.speedDefault;
      s.mode = "eat";
    } else if (s.mode === "eat" && s.grains.every((g) => g.age < 0)) {
      s.until = Math.max(s.until, this.clock + 0.1);
    }
    if (s.grains.length === 0 && s.mode === "eat") this.rest(s, 0.5);
  }

  private puff(s: Swimmer, px: number, py: number, size: number) {
    this.spawnBubble(s, px + (s.face >= 0 ? 1 : -1) * size * SWIM.bubble.mouth, py);
  }

  private spawnBubble(s: Swimmer, x: number, y: number) {
    if (!this.art.has("fx_bubble") || s.bubbles.length >= SWIM.bubble.max) return;
    s.bubbles.push({ x, y, x0: x, startY: y, age: 0, phase: Math.random() * Math.PI * 2, obj: null });
  }

  private bubbles(s: Swimmer, r: Rect, px: number, py: number, size: number, width: number, dt: number) {
    const { ppc, obj } = s.host;
    if (this.clock >= s.nextBubble) {
      s.nextBubble = this.clock + rnd(SWIM.bubble.every, SWIM.bubble.every + SWIM.bubble.spread);
      this.spawnBubble(s, px + (width >= 0 ? 1 : -1) * size * SWIM.bubble.mouth, py);
    }
    for (let i = s.bubbles.length - 1; i >= 0; i--) {
      const b = s.bubbles[i];
      if (!b) continue;
      b.age += dt;
      b.y -= SWIM.bubble.rise * ppc * dt;
      b.x = b.x0 + Math.sin(b.age * SWIM.bubble.hz * Math.PI * 2 + b.phase) * SWIM.bubble.wobble * ppc;
      if (b.y <= r.y0) {
        if (b.obj?.scene) b.obj.destroy();
        s.bubbles.splice(i, 1);
        continue;
      }
      if (!b.obj?.scene) {
        const img = this.scene.add.image(0, 0, this.art.key("fx_bubble"));
        img.setScale((SWIM.bubble.cm * ppc) / Math.max(img.width, img.height, 1));
        obj.add(img);
        b.obj = img;
      }
      const travelled = (b.startY - b.y) / Math.max(1, b.startY - r.y0);
      b.obj.setPosition(b.x, b.y).setAlpha(clamp((1 - travelled) / SWIM.bubble.fade, 0, 1) * 0.9);
    }
  }
}
