import * as Phaser from "phaser";
import { createRng, type Rng } from "@scrab/shared/rng";
import type { Art } from "./art";
import type { ShorePoint, WaterField } from "./flatWater";
import { critterSound, splashSound } from "./sfx";
import { Flat, groundMat } from "./groundView";
import type { Caster, ShadowLayer } from "./shadows";
import { hubSkyNow } from "../state/world";
import { Glints, Surf, waterSheetTexture, type GlintLook, type GlintSpot, type SurfLook } from "./surf";

const SIZE = { gull: 13, rowboat: 26, barrel: 8, rope: 8, post: 9, seal: 18, sandpiper: 14, fish: 12, bottle: 15, buoy: 12, lily: 13 } as const;
const SURF: SurfLook = {
  period: 6.5,
  runup: 7,
  runupJitter: 0.3,
  retreat: 0.6,
  up: 0.3,
  down: 1.05,
  surfWidth: 9,
  surfAlpha: 1,
  oblique: 0.6,
  angle: 0.5,
  arrivalNoise: 0.12,
  noiseLength: 70,
  wet: 0.35,
  sheet: 0.95,
  sheetFront: 0.55,
  breakerFrom: 22,
  breakerLead: 0.8,
  breakerWidth: 7,
  breakerAlpha: 0.85,
  breakerCover: 0.6,
  breakerLength: 60,
  breakerWisp: 0.35,
  step: 2,
};
const GLINT: GlintLook = { count: 0, size: [6, 11], life: [1.4, 2.6], alpha: 0.9, drift: 0.8 };
const POOL_GLINT: GlintLook = { count: 0, size: [5, 8], life: [1.4, 2.8], alpha: 0.95, drift: 0 };
const DRIP = { every: [3, 7] as [number, number], size: 11, alpha: 0.45 };
const BEACH_GAP = 3;
const CALM_AT = 0.3;
const RIPPLE = { size: 24, life: 1.3, alpha: 0.85 };
const SPLASH = { size: 15, life: 0.6 };
const ROCK = { size: [32, 42] as [number, number], depth: 0.6, gap: 70, foamSeconds: 3.4 };
const RIM = 2;
const PIER = { section: 40, end: 50, land: 9, boat: 18, minSea: 30 };
const NIGHT = { leave: 0.6, back: 0.4, every: 1 };
const WET = 2.5;

const frac = (x: number) => x - Math.floor(x);

interface Critter {
  update(t: number, dt: number): void;
  tap(cx: number, cy: number): boolean;
  destroy(): void;
}

interface Mover {
  img: { setAlpha(a: number): unknown; destroy(): void };
  update(t: number): void;
  keep?: boolean;
}

export class WaterLife {
  private critters: Critter[] = [];
  private movers: Mover[] = [];
  private still: { destroy(): void }[] = [];
  private rocks: { x: number; y: number; w: number; h: number }[] = [];
  private keepOff: { x: number; y: number; r: number }[] = [];
  private rng: Rng;
  private fishTimer = 2.5;
  private dripTimer = DRIP.every[0];
  private calm = false;
  away = false;
  private nightTimer = 0;
  private surf: Surf | null = null;
  private glints: Glints | null = null;

  constructor(
    private scene: Phaser.Scene,
    private art: Art,
    private field: WaterField,
    private origin: { x: number; y: number },
    private px: number,
    private depth: number,
    private shadow: ShadowLayer | null = null,
  ) {
    this.rng = createRng(`life|${field.seed}`);
    this.buildPools();
    this.buildSea();
    this.buildGlints();
    if (field.zone.critters.includes("pier")) this.buildPier();
    this.spawnCritters();
    this.calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (this.calm) {
      this.surf?.update(CALM_AT * field.style.surf.period);
      this.glints?.destroy();
      this.glints = null;
      for (const c of this.critters) c.destroy();
      this.critters = [];
      this.movers = this.movers.filter((m) => {
        if (!m.keep) m.img.destroy();
        else m.update(0);
        return m.keep;
      });
    }
  }


  cast(img: Phaser.GameObjects.Image, c: Caster = {}) {
    this.shadow?.follow(img, c);
    return img;
  }

  private wx = (cx: number) => this.origin.x + cx * this.px;
  private wy = (cy: number) => this.origin.y + cy * this.px;

  avoid(x: number, y: number): boolean {
    return this.field.at((x - this.origin.x) / this.px, (y - this.origin.y) / this.px) > -1.5;
  }


  private variants(prefix: string, n: number): string[] {
    const out: string[] = [];
    for (let i = 1; i <= n; i++) if (this.art.has(`${prefix}_${i}`)) out.push(`${prefix}_${i}`);
    return out;
  }

  private place(name: string, cx: number, cy: number, size: number, rot = 0, d = 0): Phaser.GameObjects.Image {
    const img = this.scene.add.image(this.wx(cx), this.wy(cy), this.art.key(name)).setDepth(this.depth + d).setRotation(rot);
    img.setScale((size * this.px) / Math.max(img.width, img.height));
    return img;
  }

  flatSprite(name: string, size: number, d = 0): Flat | null {
    if (!this.art.has(name)) return null;
    return new Flat(this.scene, this.art.key(name), size * this.px, this.depth + d);
  }

  private onGround(x: number, y: number, gx: number, gy: number, d: number, side = 0) {
    const G = groundMat();
    const ux = gx * d - gy * side;
    const uy = gy * d + gx * side;
    return { x: x + G[0] * ux + G[1] * uy, y: y + G[2] * ux + G[3] * uy };
  }

  private buildPools() {
    for (const p of this.field.pools) {
      const f = this.flatSprite(p.name, Math.max(p.w, p.h));
      if (!f) continue;
      f.setPosition(this.wx(p.x), this.wy(p.y)).setRotation(p.angle);
      this.still.push(f);
    }
  }

  private groundToWorld = (u: number, v: number) => {
    const [x, y] = this.field.toScreen(u, v);
    return { x: this.wx(x), y: this.wy(y) };
  };

  private buildSea() {
    const f = this.field;
    if (!f.side || f.style.surf.runup <= 0) return;
    const line = f.shoreline(2);
    if (line.length < 2) return;
    const pts = line.map((p) => {
      const [x, y] = f.toGround(p.x, p.y);
      return { x, y, nx: p.gx, ny: p.gy, land: Math.max(0.5, f.beach(p.x, p.y) - BEACH_GAP) };
    });
    const s = f.style.surf;
    const look: SurfLook = { ...SURF, period: s.period, runup: s.runup, breakerAlpha: SURF.breakerAlpha * s.breakers };
    const sh = f.style.shallow;
    const sheet = waterSheetTexture(this.scene, `surf-sheet-${f.zone.style}`, (r, g, b) => [r * 0.55 + sh[0] * 0.55, g * 0.55 + sh[1] * 0.55, b * 0.55 + sh[2] * 0.55]);
    this.surf = new Surf(this.scene, this.art, { pts, closed: false }, this.groundToWorld, this.depth, look, f.seed, sheet);
  }

  private buildPier() {
    const f = this.field;
    if (!f.side) return;
    const line = f.shoreline(2);
    if (line.length < 8) return;
    const decks = this.variants("amb_pier", 2);
    if (decks.length === 0 || !this.art.has("amb_pier_end")) return;
    const order = line.map((_, i) => i).sort((a, b) => Math.abs(a - line.length / 2) - Math.abs(b - line.length / 2));
    let o: ShorePoint | null = null;
    let sea = 0;
    for (const i of order.slice(0, Math.ceil(line.length * 0.6))) {
      const c = line[i]!;
      let d = 0;
      for (; d < 140; d += 2) {
        const q = this.onGround(c.x, c.y, c.gx, c.gy, d);
        if (!(f.at(q.x, q.y) > 0 && f.free.y0 < q.y - 4 && f.free.x0 < q.x - 4 && f.free.x1 > q.x + 4 && f.free.y1 > q.y + 4)) break;
      }
      if (d >= PIER.minSea) {
        o = c;
        sea = d;
        break;
      }
    }
    if (!o) return;
    const base0 = o;
    const rot = Math.atan2(base0.gy, base0.gx);
    const sections = Math.max(0, Math.min(2, Math.floor((sea - PIER.end - PIER.land - 10) / PIER.section)));
    const endLen = Math.min(PIER.end, sea + PIER.land - 4 - sections * PIER.section);
    const at = (d: number, side = 0) => this.onGround(base0.x, base0.y, base0.gx, base0.gy, d, side);
    const thick = (PIER.section * 125) / 384;
    let d = -PIER.land;
    for (let k = 0; k <= sections; k++) {
      const isEnd = k === sections;
      const len = isEnd ? endLen : PIER.section;
      const c = at(d + len / 2 - 0.5);
      const deck = this.flatSprite(isEnd ? "amb_pier_end" : decks[k % decks.length]!, len, 0.36);
      if (deck) {
        deck.setPosition(this.wx(c.x), this.wy(c.y)).setRotation(rot);
        this.cast(deck.image);
        this.still.push(deck);
      }
      d += len - 1;
    }
    const endStart = -PIER.land + sections * (PIER.section - 1);
    const mid = at(endStart * 0.5 + 14);
    this.keepOff.push({ x: mid.x, y: mid.y, r: 46 });
    if (this.art.has("amb_pier_post")) {
      for (let k = 1; k <= sections; k++) {
        for (const side of [-1, 1]) {
          const c = at(-PIER.land + k * (PIER.section - 1), side * (thick / 2 + 0.5));
          this.still.push(this.cast(this.place("amb_pier_post", c.x, c.y, SIZE.post, 0, 0.4)));
        }
      }
    }
    if (this.art.has("amb_rowboat")) {
      const side = this.rng.next() < 0.5 ? -1 : 1;
      const out = thick / 2 + PIER.boat;
      let along = endStart * 0.5 + 14;
      for (let k = 0; k < 20; k++) {
        const q = at(along, side * out);
        if (f.at(q.x, q.y) >= 23) break;
        along += 3;
      }
      const c = at(along, side * out);
      const a = at(along + 1, side * out);
      this.keepOff.push({ x: c.x, y: c.y, r: 24 });
      const img = this.cast(this.place("amb_rowboat", c.x, c.y, SIZE.rowboat, 0, 0.38), { turn: true });
      this.critters.push(new Floater(this, img, c.x, c.y, false, Math.atan2(a.y - c.y, a.x - c.x)));
    }
    const base = at(-PIER.land - 4, thick / 2 + 7);
    if (this.art.has("amb_barrel") && f.at(base.x, base.y) < -3) this.still.push(this.cast(this.place("amb_barrel", base.x, base.y, SIZE.barrel, 0, 0.45)));
    const platform = at(endStart + endLen * 0.5, 3);
    const rope = this.flatSprite("amb_rope", SIZE.rope, 0.45);
    if (rope) {
      rope.setPosition(this.wx(platform.x), this.wy(platform.y)).setRotation(0.5);
      this.still.push(rope);
    }
    for (let i = 0; i < 2; i++) {
      const spot = at(endStart + endLen * (i === 0 ? 0.28 : 0.82), (i === 0 ? -1 : 1) * thick * 0.35);
      const g = PierGull.make(this, spot.x, spot.y);
      if (g) this.critters.push(g);
    }
  }

  private buildGlints() {
    const f = this.field;
    if (f.style.glints <= 0) return;
    const sea = f.pools.length === 0;
    const count = sea ? Math.round(((f.shoreline(8).length * 8) / 100) * f.style.glints) : Math.round(f.pools.length * f.style.glints);
    if (count <= 0) return;
    const coast = this.surf?.stations ?? [];
    const spots: GlintSpot[] = f.spots(this.rng, count * 6, sea ? 4 : 2.5 + RIM, sea ? 7 : 4).map((s) => {
      const [x, y] = f.toGround(s.x, s.y);
      if (!sea || coast.length === 0) return { x, y, angle: this.rng.next() * Math.PI, dx: 0, dy: 0 };
      let best = coast[0]!;
      for (const q of coast) if ((q.x - x) ** 2 + (q.y - y) ** 2 < (best.x - x) ** 2 + (best.y - y) ** 2) best = q;
      return { x, y, angle: Math.atan2(best.nx, -best.ny), dx: -best.nx, dy: -best.ny };
    });
    const look = { ...(sea ? GLINT : POOL_GLINT), count };
    this.glints = new Glints(spots, this.groundToWorld, look, this.art, (name, size) => this.flatSprite(name, size, 0.015));
  }


  ripple(cx: number, cy: number, size = RIPPLE.size, quiet = false) {
    const names = this.variants("amb_ripple", 3);
    if (names.length === 0) return;
    const img = this.ringFlat(names[Math.floor(Math.random() * names.length)]!, 0.4);
    if (!img) return;
    img.setPosition(this.wx(cx), this.wy(cy)).setAlpha(0);
    this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: RIPPLE.life * 1000,
      ease: "Sine.easeOut",
      onUpdate: (tw) => {
        const q = tw.getValue()!;
        img.setSize(this.px * size * (0.15 + 0.85 * q)).setAlpha((quiet ? DRIP.alpha : RIPPLE.alpha) * (1 - q));
      },
      onComplete: () => img.destroy(),
    });
  }

  private ringFlat(name: string, d = 0): Flat | null {
    const f = this.flatSprite(name, 2, d);
    if (!f) return null;
    f.setScale(1, f.image.width / f.image.height);
    return f;
  }

  splash(cx: number, cy: number, size = SPLASH.size) {
    if (!this.art.has("amb_splash")) return;
    const img = this.place("amb_splash", cx, cy, 2, 0, 0.6).setOrigin(0.5, 0.8);
    const full = (size * this.px) / Math.max(img.width, img.height);
    img.setScale(full * 0.4).setFlipX(Math.random() < 0.5);
    this.scene.tweens.add({ targets: img, scaleX: full, scaleY: full, alpha: { from: 1, to: 0 }, y: img.y - 2 * this.px, duration: SPLASH.life * 1000, ease: "Quad.easeOut", onComplete: () => img.destroy() });
  }


  private sprite(name: string, size: number, depth = 0.55, shadow = true) {
    if (!this.art.has(name)) return null;
    const img = this.scene.add.image(0, 0, this.art.key(name)).setDepth(this.depth + depth);
    img.setScale((size * this.px) / Math.max(img.width, img.height));
    if (shadow) this.cast(img);
    return img;
  }

  private spawnCritters() {
    const f = this.field;
    const r = this.rng;
    const kinds = f.zone.critters;
    const rim = f.pools.length > 0 ? RIM : 0;
    for (const kind of kinds) {
      if (kind === "sandpiper" && f.side) {
        for (const p of f.shore(r, 3, 36)) {
          const bird = Bird.make(this, p);
          if (bird) this.critters.push(bird);
        }
      } else if (kind === "bottle" || kind === "buoy") {
        const p = f.spots(r, 6, f.style.deepAt * 0.35, 30).find((c) => this.keepOff.every((k) => Math.hypot(k.x - c.x, k.y - c.y) > k.r));
        const s = p && this.sprite(kind === "bottle" ? "amb_bottle" : "amb_buoy", kind === "bottle" ? SIZE.bottle : SIZE.buoy);
        if (p && s) this.critters.push(new Floater(this, s, p.x, p.y, kind === "bottle"));
      } else if (kind === "lily") {
        for (const p of f.spots(r, 3, 3.5 + rim, 18)) {
          const s = this.flatSprite("amb_lilypad", SIZE.lily, 0.4);
          if (s) this.critters.push(new Still(this, s, p.x, p.y, kind));
        }
      } else if (kind === "searock") {
        for (const p of f.spots(r, 2, f.style.deepAt * ROCK.depth, ROCK.gap)) {
          const names = this.variants("amb_sea_rock", 2);
          if (names.length === 0) break;
          const size = ROCK.size[0] + r.next() * (ROCK.size[1] - ROCK.size[0]);
          const img = this.cast(this.place(names[this.rocks.length % names.length]!, p.x, p.y, size, 0, 0.35));
          this.rocks.push({ x: p.x, y: p.y, w: size, h: size * (img.height / img.width) });
          this.keepOff.push({ x: p.x, y: p.y, r: size * 0.9 });
          for (let i = 0; i < 2; i++) {
            const ring = this.ringFlat("amb_ripple_1", 0.28);
            if (!ring) continue;
            ring.setPosition(this.wx(p.x), this.wy(p.y + size * 0.14));
            this.movers.push({
              img: ring,
              update: (t) => {
                const q = frac(t / ROCK.foamSeconds + i * 0.5 + p.x * 0.01);
                ring.setSize(size * 1.5 * this.px * (0.62 + 0.42 * q)).setAlpha(Math.sin(Math.PI * q) * 0.85);
              },
            });
          }
        }
      } else if (kind === "seal") {
        const rock = this.rocks[0];
        const s = rock && this.sprite("amb_seal", SIZE.seal, 0.5);
        if (rock && s) this.critters.push(new Seal(this, s, rock.x, rock.y - rock.h * 0.12, rock));
      }
    }
  }

  jumpFish(cx: number, cy: number) {
    const s = this.sprite("amb_fish_jump", SIZE.fish, 0.7, false);
    if (!s) return;
    const dir = Math.random() < 0.5 ? 1 : -1;
    s.setFlipX(dir < 0).setAlpha(0);
    const dist = (7 + Math.random() * 5) * dir;
    const height = (8 + Math.random() * 4) * this.px;
    this.ripple(cx, cy, 10);
    this.splash(cx, cy, 8);
    splashSound(0.7);
    this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 700,
      onUpdate: (tw) => {
        const p = tw.getValue()!;
        s.setPosition(this.wx(cx + dist * p), this.wy(cy) - Math.sin(p * Math.PI) * height);
        s.setAngle(dir * (-45 + 90 * p));
        s.setAlpha(Math.min(1, p * 12, (1 - p) * 12));
      },
      onComplete: () => {
        s.destroy();
        this.ripple(cx + dist, cy, 10);
        this.splash(cx + dist, cy, 8);
        splashSound(0.5);
      },
    });
  }


  tap(wx: number, wy: number): boolean {
    const cx = (wx - this.origin.x) / this.px;
    const cy = (wy - this.origin.y) / this.px;
    for (const c of this.critters) if (c.tap(cx, cy)) return true;
    const v = this.field.at(cx, cy);
    if (v > 0.5) {
      this.ripple(cx, cy);
      this.splash(cx, cy, 7);
      splashSound(0.5);
      if (this.field.zone.critters.includes("fish") && !this.away && v > 5 && Math.random() < 0.5) this.jumpFish(cx + (Math.random() - 0.5) * 6, cy + (Math.random() - 0.5) * 4);
      return true;
    }
    return false;
  }

  inWater(wx: number, wy: number): boolean {
    return this.field.at((wx - this.origin.x) / this.px, (wy - this.origin.y) / this.px) > 0.5;
  }

  dropStone(wx: number, wy: number, size = 1) {
    const cx = (wx - this.origin.x) / this.px;
    const cy = (wy - this.origin.y) / this.px;
    this.ripple(cx, cy, RIPPLE.size * (0.8 + size * 0.4));
    this.splash(cx, cy, 7 * (0.9 + size * 0.5));
  }


  update(time: number, delta: number) {
    if (this.calm) return;
    const t = time / 1000;
    const dt = Math.min(0.1, delta / 1000);
    this.nightTimer -= dt;
    if (this.nightTimer <= 0) {
      this.nightTimer = NIGHT.every;
      const n = hubSkyNow().night;
      this.away = this.away ? n > NIGHT.back : n > NIGHT.leave;
    }
    this.surf?.update(t);
    this.glints?.update(t);
    for (const m of this.movers) m.update(t);
    for (const c of this.critters) c.update(t, dt);
    if (this.field.zone.critters.includes("fish") && !this.away) {
      this.fishTimer -= dt;
      if (this.fishTimer <= 0) {
        this.fishTimer = 4 + Math.random() * 6;
        const spot = this.field.spots(this.rng, 1, 7, 1)[0];
        if (spot) this.jumpFish(spot.x, spot.y);
      }
    }
    if (this.field.pools.length > 0) {
      this.dripTimer -= dt;
      if (this.dripTimer <= 0) {
        this.dripTimer = DRIP.every[0] + Math.random() * (DRIP.every[1] - DRIP.every[0]);
        const spot = this.field.spots(this.rng, 1, 3 + RIM, 1)[0];
        if (spot) this.ripple(spot.x, spot.y, DRIP.size, true);
      }
    }
  }

  destroy() {
    this.surf?.destroy();
    this.surf = null;
    this.glints?.destroy();
    this.glints = null;
    for (const c of this.critters) c.destroy();
    this.critters = [];
    for (const m of this.movers) m.img.destroy();
    this.movers = [];
    for (const s of this.still) s.destroy();
    this.still = [];
  }

  get at() {
    return this.field.at;
  }
  get cell() {
    return { wx: this.wx, wy: this.wy, px: this.px };
  }
  get sprites() {
    return { make: (name: string, size: number, depth?: number) => this.sprite(name, size, depth), cast: (img: Phaser.GameObjects.Image, c?: Caster) => this.cast(img, c), has: (n: string) => this.art.has(n), key: (n: string) => this.art.key(n) };
  }
  size(name: string): { w: number; h: number } {
    if (!this.art.has(name)) return { w: 0, h: 0 };
    const src = this.scene.textures.get(this.art.key(name)).getSourceImage() as { width: number; height: number };
    return { w: src.width, h: src.height };
  }
  openWater(x: number, y: number, own: { x: number; y: number }): boolean {
    const f = this.field.free;
    if (this.field.at(x, y) < 8 || x < f.x0 + 6 || x > f.x1 - 6 || y < SEAL_TOP || y > f.y1 - 6) return false;
    return this.rocks.every((r) => r.x === own.x && r.y === own.y || Math.hypot(r.x - x, r.y - y) > r.w * 0.55);
  }
  normal(x: number, y: number) {
    const gx = this.field.at(x + 1, y) - this.field.at(x - 1, y);
    const gy = this.field.at(x, y + 1) - this.field.at(x, y - 1);
    const l = Math.hypot(gx, gy) || 1;
    return { nx: gx / l, ny: gy / l };
  }
  get view() {
    return { W: this.field.W, H: this.field.H, wet: WET };
  }
  chirp() {
    critterSound();
  }
  plop(cx: number, cy: number, size = 12) {
    this.ripple(cx, cy, size * 1.4);
    this.splash(cx, cy, size);
    splashSound(0.9);
  }
  get wxy() {
    return { x: this.wx, y: this.wy };
  }
}


const BIRD = {
  run: 15,
  flee: 46,
  accel: 60,
  fleeAccel: 220,
  slowZone: 6,
  stride: 3.2,
  fleeStride: 6,
  bob: 0.8,
  lean: { run: 6, flee: 11, peck: 12, wind: -5 },
  squat: { wind: 0.06, peck: 0.04 },
  ease: 14,
  windup: 0.16,
  peckPeriod: 0.5,
  pecks: [1, 3] as [number, number],
  pause: [0.5, 1.8] as [number, number],
  breath: { amp: 0.012, rate: 2.2 },
  watch: 0.4,
};

class Bird implements Critter {
  private img: Phaser.GameObjects.Image;
  private state: "idle" | "wind" | "run" | "flee" | "gone" = "idle";
  private timer = 1 + Math.random() * 2;
  private x: number;
  private y: number;
  private tx = 0;
  private ty = 0;
  private face = 1;
  private vel = 0;
  private phase = 0;
  private peckLeft = 0;
  private peckT = 0;
  private pause = BIRD.pause[0] + Math.random();
  private watch = false;
  private lean = 0;
  private squash = 1;
  private frame = "";
  private ph = Math.random() * 6.28;

  static make(life: WaterLife, p: { x: number; y: number }): Bird | null {
    const img = life.sprites.make("amb_bird_stand", SIZE.sandpiper);
    return img ? new Bird(life, img, p.x, p.y) : null;
  }

  private constructor(private life: WaterLife, img: Phaser.GameObjects.Image, x: number, y: number) {
    this.img = img.setOrigin(0.5, 0.9);
    this.x = x;
    this.y = y;
    this.face = Math.random() < 0.5 ? 1 : -1;
    this.frame = "amb_bird_stand";
    this.draw(0, 0);
  }

  private fit(im: Phaser.GameObjects.Image) {
    im.setScale((SIZE.sandpiper * this.life.cell.px) / im.width);
  }

  private show(name: string) {
    const s = this.life.sprites;
    if (!s.has(name)) name = "amb_bird_stand";
    if (name === this.frame) return;
    this.frame = name;
    this.img.setTexture(s.key(name));
    this.fit(this.img);
  }

  private draw(bob: number, breath: number) {
    const { wx, wy, px } = this.life.cell;
    const k = this.squash + breath;
    this.img.setPosition(wx(this.x), wy(this.y) - bob * px);
    this.img.setFlipX(this.face < 0);
    this.img.setAngle(this.lean * this.face);
    this.img.setScale(this.img.scaleX, Math.abs(this.img.scaleX) * k);
  }

  private onStrip(x: number, y: number) {
    for (let i = 0; i < 3; i++) {
      const v = this.life.at(x, y);
      const { nx, ny } = this.life.normal(x, y);
      const want = -this.life.view.wet * 0.6;
      x -= nx * (v - want) * 0.6;
      y -= ny * (v - want) * 0.6;
    }
    return { x, y };
  }

  private snap() {
    const p = this.onStrip(this.x, this.y);
    this.x = p.x;
    this.y = p.y;
  }

  private pickRun(far = false) {
    const { nx, ny } = this.life.normal(this.x, this.y);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const len = far ? 70 : 8 + Math.random() * 16;
    const p = this.onStrip(this.x - ny * dir * len, this.y + nx * dir * len);
    this.tx = p.x;
    this.ty = p.y;
    this.face = this.tx >= this.x ? 1 : -1;
  }

  private leave(dir = Math.random() < 0.5 ? 1 : -1) {
    const { nx, ny } = this.life.normal(this.x, this.y);
    this.tx = this.x - ny * dir * 90;
    this.ty = this.y + nx * dir * 90;
    this.face = this.tx >= this.x ? 1 : -1;
    this.state = "flee";
  }

  private settle(dt: number, lean: number, squash: number) {
    const a = 1 - Math.exp(-BIRD.ease * dt);
    this.lean += (lean - this.lean) * a;
    this.squash += (squash - this.squash) * a;
  }

  update(t: number, dt: number) {
    let bob = 0;
    let breath = 0;
    if (this.state === "idle") {
      this.vel = 0;
      let lean = 0;
      let squash = 1;
      if (this.life.away) {
        this.leave();
      } else if (this.peckLeft > 0) {
        this.peckT += dt / BIRD.peckPeriod;
        const dip = this.peckT < 0.55 ? Math.sin((this.peckT / 0.55) * Math.PI) : 0;
        this.show(dip > 0.7 ? "amb_bird_peck" : dip > 0.2 ? "amb_bird_peck_mid" : this.peckT > 0.55 && this.peckT < 0.8 ? "amb_bird_peck_up" : "amb_bird_stand");
        lean = BIRD.lean.peck * dip;
        squash = 1 - BIRD.squat.peck * dip;
        if (this.peckT >= 1) {
          this.peckT = 0;
          this.peckLeft--;
          if (this.peckLeft === 0) {
            this.pause = BIRD.pause[0] + Math.random() * (BIRD.pause[1] - BIRD.pause[0]);
            this.watch = Math.random() < BIRD.watch;
          }
        }
      } else {
        this.show(this.watch ? "amb_bird_look" : "amb_bird_stand");
        breath = Math.sin(t * BIRD.breath.rate + this.ph) * BIRD.breath.amp;
        this.pause -= dt;
        if (this.pause <= 0) this.peckLeft = Math.round(BIRD.pecks[0] + Math.random() * (BIRD.pecks[1] - BIRD.pecks[0]));
      }
      this.timer -= dt;
      if (this.timer <= 0 && this.peckLeft === 0 && this.state === "idle") {
        this.pickRun();
        this.state = "wind";
        this.timer = BIRD.windup;
      }
      this.settle(dt, lean, squash);
    } else if (this.state === "wind") {
      this.show("amb_bird_crouch");
      this.settle(dt, BIRD.lean.wind, 1 - BIRD.squat.wind);
      this.timer -= dt;
      if (this.timer <= 0) this.state = "run";
    } else if (this.state === "run" || this.state === "flee") {
      const flee = this.state === "flee";
      const dx = this.tx - this.x;
      const dy = this.ty - this.y;
      const dist = Math.hypot(dx, dy);
      const cruise = flee ? BIRD.flee : BIRD.run;
      const want = flee ? cruise : cruise * Math.max(0.35, Math.min(1, dist / BIRD.slowZone));
      const acc = (flee ? BIRD.fleeAccel : BIRD.accel) * dt;
      this.vel += Math.max(-acc, Math.min(acc, want - this.vel));
      const step = this.vel * dt;
      this.phase += step / (flee ? BIRD.fleeStride : BIRD.stride);
      const fast = this.vel / cruise;
      const q = this.phase % 1;
      const air = this.life.sprites.has("amb_bird_run_air") ? "amb_bird_run_air" : "amb_bird_stand";
      const other = this.life.sprites.has("amb_bird_run_b") ? "amb_bird_run_b" : "amb_bird_run";
      this.show(q < 0.25 ? "amb_bird_run" : q < 0.5 || q >= 0.75 ? air : other);
      bob = Math.abs(Math.sin(this.phase * Math.PI * 2)) * BIRD.bob * Math.min(1, fast);
      this.settle(dt, (flee ? BIRD.lean.flee : BIRD.lean.run) * Math.min(1, fast), 1);
      if (dist <= Math.max(step, flee ? 0.01 : 0.8)) {
        this.x = this.tx;
        this.y = this.ty;
        if (flee) {
          this.state = "gone";
          this.timer = 5 + Math.random() * 6;
          this.vel = 0;
          this.img.setVisible(false);
        } else {
          this.state = "idle";
          this.timer = 1.2 + Math.random() * 2.5;
          this.peckLeft = 0;
          this.pause = 0.2 + Math.random() * 0.6;
          this.watch = false;
        }
      } else {
        this.x += (dx / dist) * step;
        this.y += (dy / dist) * step;
        if (!flee) this.snap();
      }
    } else {
      if (!this.life.away) this.timer -= dt;
      if (this.timer <= 0 && !this.life.away) {
        const { nx, ny } = this.life.normal(this.x, this.y);
        const dir = Math.random() < 0.5 ? 1 : -1;
        this.x = this.x - ny * dir * 70;
        this.y = this.y + nx * dir * 70;
        this.snap();
        this.state = "run";
        this.vel = 0;
        this.tx = this.x + ny * dir * 40;
        this.ty = this.y - nx * dir * 40;
        this.face = this.tx >= this.x ? 1 : -1;
        this.lean = 0;
        this.img.setVisible(true);
      }
      return;
    }
    this.draw(bob, breath);
  }

  tap(cx: number, cy: number): boolean {
    if (this.state === "gone" || Math.hypot(cx - this.x, cy - (this.y - 6)) > 13) return false;
    const { nx, ny } = this.life.normal(this.x, this.y);
    this.leave((-ny) * (this.x - cx) + nx * (this.y - cy) >= 0 ? 1 : -1);
    this.peckLeft = 0;
    this.life.chirp();
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}

class Floater implements Critter {
  private ph = Math.random() * 6.28;
  private kick = 0;
  constructor(private life: WaterLife, private img: Phaser.GameObjects.Image, private x: number, private y: number, private bottle: boolean, private rot = 0) {
    this.img.setOrigin(0.5, 0.55);
  }

  update(t: number, dt: number) {
    this.kick = Math.max(0, this.kick - dt * 1.4);
    const { wx, wy, px } = this.life.cell;
    const bob = Math.sin(t * 1.3 + this.ph);
    this.img.setPosition(wx(this.x + Math.sin(t * 0.22 + this.ph) * 2.5), wy(this.y) + bob * 0.7 * px - Math.sin(this.kick * Math.PI) * 5 * px);
    this.img.setAngle((this.rot * 180) / Math.PI + (this.bottle ? -12 : 0) + Math.sin(t * 0.9 + this.ph) * (this.bottle ? 7 : 5) + this.kick * 360 * (this.bottle ? 1 : 0.25));
  }

  tap(cx: number, cy: number): boolean {
    if (Math.hypot(cx - this.x, cy - this.y) > 11) return false;
    this.kick = 1;
    this.life.ripple(this.x, this.y, 12);
    splashSound(0.8);
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}

class Still implements Critter {
  private pop = 0;
  private ph = Math.random() * 6.28;
  constructor(private life: WaterLife, private img: Flat, private x: number, private y: number, private kind: string) {
    this.img.setAngle(Math.random() * 360);
  }

  update(t: number, dt: number) {
    this.pop = Math.max(0, this.pop - dt * 2);
    const { wx, wy, px } = this.life.cell;
    const sway = this.kind === "lily" ? Math.sin(t * 0.8 + this.ph) * 0.6 * px : 0;
    this.img.setPosition(wx(this.x) + sway, wy(this.y) + (this.kind === "lily" ? Math.cos(t * 0.6 + this.ph) * 0.4 * px : 0));
    const breath = this.kind === "anemone" ? 1 + Math.sin(t * 1.6 + this.ph) * 0.04 : 1;
    this.img.setScale(breath * (1 + Math.sin(this.pop * Math.PI) * 0.16));
  }

  tap(cx: number, cy: number): boolean {
    if (Math.hypot(cx - this.x, cy - this.y) > 8) return false;
    this.pop = 1;
    this.life.ripple(this.x, this.y, 8);
    splashSound(0.3);
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}

const SEAL = {
  crouchS: 0.3,
  flyS: 0.8,
  arc: 9,
  sinkS: 0.4,
  under: [2.5, 4] as [number, number],
  surfaceS: 1.4,
  swimS: 1.1,
  climbS: 0.9,
  reach: 12,
  launchTo: 0.22,
  flyTo: 0.62,
  splash: 12,
  oldAway: [7, 12] as [number, number],
};
const SEAL_TOP = 12;
const SEAL_ORIGIN: Record<string, [number, number]> = {
  amb_seal: [0.5, 0.6],
  amb_seal_crouch: [0.5, 1],
  amb_seal_launch: [0.5, 0.5],
  amb_seal_fly: [0.5, 0.5],
  amb_seal_dive: [0.5, 0.5],
  amb_seal_surface: [0.5, 1],
  amb_seal_climb: [0.5, 1],
};

class Seal implements Critter {
  private state: "rest" | "crouch" | "jump" | "sink" | "under" | "surface" | "swim" | "climb" | "gone" = "rest";
  private ts = 0;
  private timer = 0;
  private ph = Math.random() * 6.28;
  private base: number;
  private frame = "amb_seal";
  private face = 1;
  private land = { x: 0, y: 0 };
  private edge = { x: 0, y: 0 };
  private quiet = 0;

  constructor(private life: WaterLife, private img: Phaser.GameObjects.Image, private x: number, private y: number, private rock: { x: number; y: number; w: number; h: number }) {
    this.base = img.scaleX;
    this.img.setOrigin(0.5, 0.6);
  }

  private show(name: string) {
    const s = this.life.sprites;
    if (!s.has(name)) name = "amb_seal";
    if (name !== this.frame) {
      this.frame = name;
      this.img.setTexture(s.key(name));
      const o = SEAL_ORIGIN[name] ?? [0.5, 0.6];
      this.img.setOrigin(o[0], o[1]);
    }
    this.img.setFlipX(this.face < 0);
  }

  private has(...names: string[]) {
    return names.every((n) => this.life.sprites.has(n));
  }

  private hOf(name: string) {
    return this.life.sprites.has(name) ? this.life.size(name).h * this.base : 0;
  }

  update(t: number, dt: number) {
    const { wx, wy, px } = this.life.cell;
    const b = this.base;
    this.ts += dt;
    if (this.state === "rest" || this.state === "gone") {
      if (this.state === "gone") {
        this.timer -= dt;
        if (this.timer <= 0) this.state = "rest";
      }
      const a = this.state === "rest" ? 1 : 0;
      this.show("amb_seal");
      const breath = 1 + Math.sin(t * 1.4 + this.ph) * 0.02;
      this.img.setPosition(wx(this.x), wy(this.y) - Math.sin(t * 1.4 + this.ph) * 0.15 * px);
      this.img.setScale(b * breath, b).setAngle(Math.sin(t * 0.5 + this.ph) * 2);
      this.img.setAlpha(this.img.alpha + (a - this.img.alpha) * Math.min(1, dt * (a ? 1.2 : 9)));
      return;
    }
    const restH = this.life.size("amb_seal").h * b;
    const gx = wx(this.x);
    const gy = wy(this.y) + 0.4 * restH;
    this.img.setAngle(0).setScale(b).setAlpha(1);
    if (this.state === "crouch") {
      this.show("amb_seal_crouch");
      this.img.setPosition(gx, gy);
      if (this.ts >= SEAL.crouchS) this.to("jump");
    } else if (this.state === "jump") {
      const p = Math.min(1, this.ts / SEAL.flyS);
      const name = p < SEAL.launchTo ? "amb_seal_launch" : p < SEAL.flyTo ? "amb_seal_fly" : "amb_seal_dive";
      this.show(name);
      const c0 = { x: gx, y: gy - 0.5 * this.hOf("amb_seal_launch") };
      const c1 = { x: wx(this.land.x), y: wy(this.land.y) - 0.5 * this.hOf("amb_seal_dive") };
      const e = p * p * (3 - 2 * p) * 0.35 + p * 0.65;
      this.img.setPosition(c0.x + (c1.x - c0.x) * e, c0.y + (c1.y - c0.y) * e - 4 * SEAL.arc * px * p * (1 - p));
      if (p >= 1) {
        this.life.plop(this.land.x, this.land.y, SEAL.splash);
        this.to("sink");
      }
    } else if (this.state === "sink") {
      const q = Math.min(1, this.ts / SEAL.sinkS);
      this.show("amb_seal_dive");
      this.img.setPosition(wx(this.land.x), wy(this.land.y) - 0.5 * this.hOf("amb_seal_dive") + q * 0.9 * this.hOf("amb_seal_dive"));
      this.img.setAlpha(1 - q);
      if (q >= 1) {
        this.timer = SEAL.under[0] + Math.random() * (SEAL.under[1] - SEAL.under[0]);
        this.to("under");
      }
    } else if (this.state === "under") {
      this.img.setAlpha(0);
      if (this.ts >= this.timer) {
        this.face = -this.side();
        this.life.ripple(this.land.x, this.land.y, 9, true);
        this.to("surface");
      }
    } else if (this.state === "surface") {
      const q = Math.min(1, this.ts / 0.3);
      this.show("amb_seal_surface");
      this.img.setPosition(wx(this.land.x), wy(this.land.y) + (1 - q) * 0.45 * this.hOf("amb_seal_surface") + Math.sin(t * 2.2) * 0.25 * px);
      this.img.setAlpha(q);
      if (this.ts >= SEAL.surfaceS) this.to("swim");
    } else if (this.state === "swim") {
      const q = Math.min(1, this.ts / SEAL.swimS);
      const e = q * q * (3 - 2 * q);
      const x = this.land.x + (this.edge.x - this.land.x) * e;
      const y = this.land.y + (this.edge.y - this.land.y) * e;
      this.show("amb_seal_surface");
      this.img.setPosition(wx(x), wy(y) + Math.sin(t * 5) * 0.3 * px);
      this.quiet -= dt;
      if (this.quiet <= 0) {
        this.quiet = 0.35;
        this.life.ripple(x, y, 7, true);
      }
      if (q >= 1) this.to("climb");
    } else if (this.state === "climb") {
      const q = Math.min(1, this.ts / SEAL.climbS);
      const e = q * q * (3 - 2 * q);
      this.show("amb_seal_climb");
      this.img.setPosition(wx(this.edge.x) + (gx - wx(this.edge.x)) * e, wy(this.edge.y) + (gy - wy(this.edge.y)) * e);
      if (q >= 1) {
        this.show("amb_seal");
        this.to("rest");
      }
    }
  }

  private to(state: Seal["state"]) {
    this.state = state;
    this.ts = 0;
  }

  private side() {
    return this.face;
  }

  tap(cx: number, cy: number): boolean {
    if (this.state !== "rest" || Math.hypot(cx - this.x, cy - this.y) > 14) return false;
    const r = this.rock;
    const jumps = this.has("amb_seal_crouch", "amb_seal_launch", "amb_seal_fly", "amb_seal_dive");
    const away = cx >= this.x ? -1 : 1;
    const spot = (s: number) => ({ x: r.x + s * (r.w * 0.5 + SEAL.reach), y: r.y + r.h * 0.15 });
    const pick = jumps ? [away, -away].map((s) => ({ s, p: spot(s) })).find((c) => this.life.openWater(c.p.x, c.p.y, r)) : undefined;
    if (!pick) {
      this.state = "gone";
      this.timer = SEAL.oldAway[0] + Math.random() * (SEAL.oldAway[1] - SEAL.oldAway[0]);
      this.life.plop(this.x + 4, this.y + 6);
      return true;
    }
    this.face = pick.s;
    this.land = pick.p;
    this.edge = { x: r.x + pick.s * r.w * 0.25, y: r.y + r.h * 0.42 };
    this.to("crouch");
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}

class PierGull implements Critter {
  private state: "sit" | "fly" | "away" | "land" = "sit";
  private timer = 0;
  private fx = 0;
  private fy = 0;
  private tx = 0;
  private ty = 0;
  private flap = 0;
  private ph = Math.random() * 6.28;
  private size: number;

  static make(life: WaterLife, x: number, y: number): PierGull | null {
    const img = life.sprites.make("amb_gull_stand", SIZE.gull, 0.62);
    return img ? new PierGull(life, img, x, y) : null;
  }

  private constructor(private life: WaterLife, private img: Phaser.GameObjects.Image, private x: number, private y: number) {
    this.img.setOrigin(0.5, 0.9);
    this.size = img.scaleX;
    this.place();
  }

  private place() {
    const { wx, wy } = this.life.cell;
    this.img.setPosition(wx(this.x), wy(this.y));
  }

  private frame(name: string, flip: boolean) {
    const s = this.life.sprites;
    if (!s.has(name)) return;
    if (this.img.texture.key !== s.key(name)) {
      this.img.setTexture(s.key(name));
      this.img.setScale((SIZE.gull * this.life.cell.px * (name === "amb_gull_stand" ? 1 : 1.5)) / Math.max(this.img.width, this.img.height));
    }
    this.img.setFlipX(flip);
  }

  update(t: number, dt: number) {
    const { wx, wy, px } = this.life.cell;
    if (this.state === "sit" && this.life.away) {
      this.state = "fly";
      this.timer = 0;
      this.fx = this.x;
      this.fy = this.y;
      this.tx = this.x + 95;
      this.ty = this.y - 80;
    }
    if (this.state === "sit") {
      this.frame("amb_gull_stand", Math.sin(t * 0.3 + this.ph) > 0.4);
      if (this.img.texture.key.endsWith("amb_gull_stand")) this.life.sprites.cast(this.img, {});
      this.img.setScale(this.size, this.size * (1 + Math.sin(t * 2 + this.ph) * 0.012));
      this.place();
    } else if (this.state === "fly" || this.state === "land") {
      this.timer += dt;
      const dur = this.state === "fly" ? 2.4 : 1.8;
      const q = Math.min(1, this.timer / dur);
      const e = this.state === "fly" ? q * q : 1 - (1 - q) * (1 - q);
      const x = this.fx + (this.tx - this.fx) * e;
      const y = this.fy + (this.ty - this.fy) * e;
      this.flap += dt * 11;
      this.frame(this.state === "land" && q > 0.92 ? "amb_gull_stand" : Math.floor(this.flap) % 2 === 0 ? "prop_gull" : "prop_gull_down", this.tx < this.fx);
      this.life.sprites.cast(this.img, { altitude: 26 * Math.sin(q * Math.PI) * px * 0.5 });
      this.img.setPosition(wx(x), wy(y) - Math.sin(q * Math.PI) * 6 * px);
      if (q >= 1) {
        if (this.state === "fly") {
          this.state = "away";
          this.timer = 7 + Math.random() * 6;
          this.img.setVisible(false);
        } else {
          this.state = "sit";
          this.img.setScale(this.size);
        }
      }
    } else {
      if (!this.life.away) this.timer -= dt;
      if (this.timer <= 0 && !this.life.away) {
        this.state = "land";
        this.timer = 0;
        this.fx = this.x + 90;
        this.fy = this.y - 70;
        this.tx = this.x;
        this.ty = this.y;
        this.img.setVisible(true);
      }
    }
  }

  tap(cx: number, cy: number): boolean {
    if (this.state !== "sit" || Math.hypot(cx - this.x, cy - (this.y - 5)) > 11) return false;
    this.state = "fly";
    this.timer = 0;
    this.fx = this.x;
    this.fy = this.y;
    this.tx = this.x + 95;
    this.ty = this.y - 80;
    this.life.chirp();
    return true;
  }

  destroy() {
    this.img.destroy();
  }
}
