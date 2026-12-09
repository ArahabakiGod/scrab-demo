import * as Phaser from "phaser";
import type { Art } from "./art";
import type { ViewRect } from "./FieldCamera";
import type { ShadowSpec } from "./castShadow";
import type { Caster, ShadowLayer } from "./shadows";
import { rockGrab, rockLand, rockPlop, rockThrow } from "./rockSfx";
import type { WaterLife } from "./waterLife";

export const ROCK = {
  holdMs: 260,
  grabPad: 14,
  lift: 22,
  liftScale: 1.25,
  follow: 24,
  velWindow: 110,
  minSpeed: 120,
  maxSpeed: 1500,
  reach: 0.4,
  maxRange: 320,
  flight: [0.4, 0.85] as [number, number],
  peak: [16, 54] as [number, number],
  bounce: 0.32,
  bounceMin: 60,
  rollKeep: 0.55,
  drag: 4.5,
  stop: 7,
  sinkS: 0.3,
  respawnS: 14,
  fadeS: 1,
  slideS: 0.45,
};

const ROCK_TEXTURE_SIDE = 64;

function rockTexture(scene: Phaser.Scene, art: Art, name: string): string {
  const key = `rock:${name}:${ROCK_TEXTURE_SIDE}`;
  if (scene.textures.exists(key)) return key;
  const src = scene.textures.get(art.key(name)).getSourceImage() as HTMLImageElement;
  const k = Math.min(1, ROCK_TEXTURE_SIDE / Math.max(src.width, src.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(src.width * k));
  canvas.height = Math.max(1, Math.round(src.height * k));
  const ctx = canvas.getContext("2d");
  if (!ctx) return art.key(name);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  scene.textures.addCanvas(key, canvas);
  return key;
}

export interface RockSpec {
  sprite: string;
  x: number;
  y: number;
  size: number;
  turn: number;
}

export interface RocksEnv {
  field: () => ViewRect;
  view: () => ViewRect;
  water: () => WaterLife | null;
  zoom: () => number;
}

type State = "rest" | "held" | "move" | "slide" | "sink" | "gone" | "back";

const SPEC: ShadowSpec = { view: "lie", pivot: [0.5, 0.5], h: 0.28 };

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
const inRect = (r: ViewRect | null, x: number, y: number, pad: number) => !!r && x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;

class Rock {
  state: State = "rest";
  x: number;
  y: number;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  g = 900;
  spin = 0;
  rot: number;
  timer = 0;
  from = { x: 0, y: 0 };
  to = { x: 0, y: 0 };
  aim = { x: 0, y: 0 };
  readonly r: number;
  readonly k: number;
  readonly caster: Caster;

  constructor(readonly img: Phaser.GameObjects.Image, readonly home: { x: number; y: number }, size: number, turn: number) {
    this.x = home.x;
    this.y = home.y;
    this.rot = turn;
    this.r = size / 2;
    this.k = img.scaleX;
    this.caster = { spec: SPEC, rest: { x: home.x, y: home.y }, altitude: 0 };
  }
}

export class Rocks {
  private rocks: Rock[] = [];
  private press: { rock: Rock; at: number; held: boolean; samples: { t: number; x: number; y: number }[] } | null = null;
  private now = 0;
  private readonly active: boolean;

  private get u() {
    return 1 / Math.max(0.05, this.env.zoom());
  }

  constructor(
    scene: Phaser.Scene,
    art: Art,
    specs: RockSpec[],
    origin: { x: number; y: number },
    px: number,
    private depth: number,
    private topDepth: number,
    private env: RocksEnv,
    shadow: ShadowLayer | null,
  ) {
    this.active = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    for (const s of specs) {
      if (!art.has(s.sprite)) continue;
      const img = scene.add.image(origin.x + s.x * px, origin.y + s.y * px, rockTexture(scene, art, s.sprite)).setDepth(depth).setRotation(s.turn);
      const size = s.size * px;
      img.setScale(size / Math.max(img.width, img.height));
      const rock = new Rock(img, { x: img.x, y: img.y }, size, s.turn);
      shadow?.follow(img, rock.caster);
      this.rocks.push(rock);
    }
  }


  down(x: number, y: number) {
    this.press = null;
    if (!this.active) return;
    let best: Rock | null = null;
    for (const r of this.rocks) {
      if (r.state !== "rest") continue;
      const d = dist(x, y, r.x, r.y);
      if (d <= r.r + ROCK.grabPad * this.u && (!best || d < dist(x, y, best.x, best.y))) best = r;
    }
    if (best) this.press = { rock: best, at: this.now, held: false, samples: [{ t: this.now, x, y }] };
  }

  move(x: number, y: number, slipped: boolean) {
    const p = this.press;
    if (!p) return;
    if (!p.held) {
      if (slipped) this.press = null;
      return;
    }
    p.rock.aim.x = x;
    p.rock.aim.y = y;
    p.samples.push({ t: this.now, x, y });
    while (p.samples.length > 2 && this.now - p.samples[0]!.t > ROCK.velWindow * 2) p.samples.shift();
  }

  up(x: number, y: number): boolean {
    const p = this.press;
    this.press = null;
    if (!p || !p.held) return false;
    p.samples.push({ t: this.now, x, y });
    this.release(p.rock, p.samples);
    return true;
  }

  private release(r: Rock, samples: { t: number; x: number; y: number }[]) {
    const last = samples[samples.length - 1]!;
    let first = samples[0]!;
    for (const s of samples) {
      if (last.t - s.t <= ROCK.velWindow) {
        first = s;
        break;
      }
    }
    const dt = Math.max(0.03, (last.t - first.t) / 1000);
    let vx = (last.x - first.x) / dt;
    let vy = (last.y - first.y) / dt;
    const u = this.u;
    vx /= u;
    vy /= u;
    const speed = Math.hypot(vx, vy);
    r.state = "move";
    if (speed < ROCK.minSpeed) {
      r.vx = r.vy = 0;
      r.vz = 0;
      r.g = 900;
      r.spin = 0;
      return;
    }
    if (speed > ROCK.maxSpeed) {
      vx *= ROCK.maxSpeed / speed;
      vy *= ROCK.maxSpeed / speed;
    }
    const power = Math.min(1, speed / ROCK.maxSpeed);
    const range = Math.min(ROCK.maxRange, power * ROCK.maxSpeed * ROCK.reach) * u;
    const flight = ROCK.flight[0] + (ROCK.flight[1] - ROCK.flight[0]) * power;
    const peak = (ROCK.peak[0] + (ROCK.peak[1] - ROCK.peak[0]) * power) * u;
    const dir = Math.atan2(vy, vx);
    r.vx = (Math.cos(dir) * range) / flight;
    r.vy = (Math.sin(dir) * range) / flight;
    r.vz = (4 * peak) / flight;
    r.spin = (Math.random() < 0.5 ? -1 : 1) * (4 + power * 10);
    r.g = (8 * peak) / (flight * flight);
    rockThrow(power);
  }


  update(time: number, delta: number) {
    this.now = time;
    const dt = Math.min(0.05, delta / 1000);
    const p = this.press;
    if (p && !p.held && time - p.at >= ROCK.holdMs) {
      p.held = true;
      p.rock.state = "held";
      p.rock.aim.x = p.samples[p.samples.length - 1]!.x;
      p.rock.aim.y = p.samples[p.samples.length - 1]!.y;
      rockGrab();
    }
    for (const r of this.rocks) this.step(r, dt);
  }

  private step(r: Rock, dt: number) {
    switch (r.state) {
      case "rest":
        break;
      case "held": {
        const k = Math.min(1, ROCK.follow * dt);
        r.x += (r.aim.x - r.x) * k;
        r.y += (r.aim.y - r.y) * k;
        r.z += (ROCK.lift * this.u - r.z) * Math.min(1, 14 * dt);
        break;
      }
      case "move":
        this.fly(r, dt);
        break;
      case "slide": {
        r.timer += dt / ROCK.slideS;
        const q = Math.min(1, r.timer);
        const e = 1 - (1 - q) * (1 - q);
        r.x = r.from.x + (r.to.x - r.from.x) * e;
        r.y = r.from.y + (r.to.y - r.from.y) * e;
        r.rot += ((r.to.x - r.from.x) / r.r) * dt / ROCK.slideS;
        if (q >= 1) r.state = "rest";
        break;
      }
      case "sink": {
        r.timer += dt / ROCK.sinkS;
        const q = Math.min(1, r.timer);
        r.img.setAlpha(1 - q).setScale(r.k * (1 - 0.5 * q));
        if (q >= 1) {
          r.state = "gone";
          r.timer = ROCK.respawnS;
          r.img.setVisible(false);
        }
        this.sync(r, true);
        return;
      }
      case "gone":
        r.timer -= dt;
        if (r.timer <= 0) {
          r.x = r.home.x;
          r.y = r.home.y;
          r.z = 0;
          r.rot += 1;
          r.timer = 0;
          r.state = "back";
          r.img.setVisible(true).setAlpha(0).setScale(r.k);
        }
        this.sync(r, true);
        return;
      case "back":
        r.timer += dt / ROCK.fadeS;
        r.img.setAlpha(Math.min(1, r.timer));
        if (r.timer >= 1) r.state = "rest";
        break;
    }
    this.sync(r);
  }

  private fly(r: Rock, dt: number) {
    const water = this.env.water();
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.rot += r.spin * dt;
    const v = this.env.view();
    if (r.x < v.x + r.r || r.x > v.x + v.w - r.r) {
      r.x = Phaser.Math.Clamp(r.x, v.x + r.r, v.x + v.w - r.r);
      r.vx *= -0.5;
    }
    if (r.y < v.y + r.r || r.y > v.y + v.h - r.r) {
      r.y = Phaser.Math.Clamp(r.y, v.y + r.r, v.y + v.h - r.r);
      r.vy *= -0.5;
    }
    if (r.z > 0 || r.vz !== 0) {
      r.vz -= r.g * dt;
      r.z += r.vz * dt;
      if (r.z <= 0) {
        r.z = 0;
        const hit = -r.vz / this.u;
        if (water?.inWater(r.x, r.y)) {
          this.sink(r, water, Math.min(1.5, 0.6 + hit / 500));
          return;
        }
        rockLand(Math.min(1, hit / 520));
        if (hit > ROCK.bounceMin) r.vz = hit * ROCK.bounce * this.u;
        else r.vz = 0;
        r.vx *= ROCK.rollKeep;
        r.vy *= ROCK.rollKeep;
        r.spin *= ROCK.rollKeep;
      }
    } else {
      const k = Math.exp(-ROCK.drag * dt);
      r.vx *= k;
      r.vy *= k;
      r.spin = (Math.hypot(r.vx, r.vy) / Math.max(1, r.r)) * Math.sign(r.spin || 1);
      if (water?.inWater(r.x, r.y)) {
        this.sink(r, water, 0.7);
        return;
      }
      if (Math.hypot(r.vx, r.vy) < ROCK.stop * this.u) {
        r.vx = r.vy = r.spin = 0;
        this.settle(r);
      }
    }
  }

  private sink(r: Rock, water: WaterLife, size: number) {
    water.dropStone(r.x, r.y, size);
    rockPlop(size);
    r.state = "sink";
    r.timer = 0;
    r.vx = r.vy = r.vz = 0;
    r.z = 0;
  }

  private settle(r: Rock) {
    const f = this.env.field();
    const pad = r.r;
    const water = this.env.water();
    const bad = (x: number, y: number) => inRect(f, x, y, pad) || !!water?.inWater(x, y);
    if (!bad(r.x, r.y)) {
      r.state = "rest";
      return;
    }
    const m = r.r + 10;
    const outs: { x: number; y: number }[] = [];
    for (const b of [f]) {
      if (!b || !inRect(b, r.x, r.y, pad)) continue;
      outs.push({ x: b.x - m, y: r.y }, { x: b.x + b.w + m, y: r.y }, { x: r.x, y: b.y - m }, { x: r.x, y: b.y + b.h + m });
    }
    const view = this.env.view();
    const okOut = outs.filter((o) => !bad(o.x, o.y) && o.x > view.x + r.r && o.x < view.x + view.w - r.r && o.y > view.y + r.r && o.y < view.y + view.h - r.r);
    const pick = okOut.sort((a, b) => dist(a.x, a.y, r.x, r.y) - dist(b.x, b.y, r.x, r.y))[0];
    if (!pick) {
      r.from = { x: r.x, y: r.y };
      r.to = { x: r.home.x, y: r.home.y };
    } else {
      r.from = { x: r.x, y: r.y };
      r.to = pick;
    }
    r.timer = 0;
    r.state = "slide";
  }

  private sync(r: Rock, hidden = false) {
    if (hidden && r.state !== "back") return;
    const boost = r.state === "held" ? 1 + (ROCK.liftScale - 1) * Math.min(1, r.z / (ROCK.lift * this.u)) : 1 + Math.min(0.3, (r.z / this.u) * 0.004);
    r.img.setPosition(r.x, r.y - r.z).setRotation(r.rot);
    if (r.state !== "sink" && r.state !== "back") r.img.setScale(r.k * boost);
    const over = r.z > 1 || inRect(this.env.field(), r.x, r.y, r.r) || r.state === "held";
    const want = over ? this.topDepth : this.depth;
    if (r.img.depth !== want) r.img.setDepth(want);
    r.caster.rest!.x = r.x;
    r.caster.rest!.y = r.y;
    r.caster.altitude = r.z;
  }

  destroy() {
    for (const r of this.rocks) r.img.destroy();
    this.rocks = [];
    this.press = null;
  }
}
