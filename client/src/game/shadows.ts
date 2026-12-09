import * as Phaser from "phaser";
import type { ShadowLook } from "./look";
import { shadowNow } from "../state/world";
import { CAST, SHADOW_RGB, SHADOW_SPECS, feetOf, lieOffset, skew, svd2, type ShadowSpec } from "./castShadow";
import { mul, type Mat } from "./flatSprite";

const BLOB = { contact: { alpha: 0.75, grow: 1.15, flat: 0.22 }, hard: 0.6 };
const SIL = { max: 160, pad: 10, blur: 6 };
const BAKE = { scale: 0.5, blur: 5, angle: 2, len: 0.03, fadeMs: 800 };
const LIFT = { shift: 0.7, fade: 0.3, fadeMax: 0.5, shrink: 0.2, shrinkMax: 0.3 };
const SHADOW_EASE = 1.2;
const POLL_MS = 500;
const TEX = { sharp: "shadow-blob:sharp", soft: "shadow-blob:soft", size: 128 };
const RGB = SHADOW_RGB.join(",");

export class SunShadow {
  readonly look: ShadowLook;
  private target: ShadowLook;
  private poll = 0;
  private fresh = true;

  constructor() {
    this.target = shadowNow();
    this.look = { ...this.target };
  }

  get aim(): ShadowLook {
    return this.target;
  }

  update(delta: number): ShadowLook {
    this.poll -= delta;
    if (this.poll <= 0) {
      this.poll = POLL_MS;
      this.target = shadowNow();
    }
    const l = this.look;
    const t = this.target;
    if (this.fresh) {
      Object.assign(l, t);
      this.fresh = false;
      return l;
    }
    const k = Math.min(1, (delta / 1000) * SHADOW_EASE);
    const vx = l.dx + (t.dx - l.dx) * k;
    const vy = l.dy + (t.dy - l.dy) * k;
    const n = Math.hypot(vx, vy) || 1;
    l.dx = vx / n;
    l.dy = vy / n;
    l.len += (t.len - l.len) * k;
    l.alpha += (t.alpha - l.alpha) * k;
    l.sharp += (t.sharp - l.sharp) * k;
    return l;
  }

  snap() {
    this.fresh = true;
    this.poll = 0;
  }
}

function ensureBlobTextures(scene: Phaser.Scene) {
  const s = TEX.size;
  const make = (key: string, stops: [number, number][]) => {
    if (scene.textures.exists(key)) return;
    const tex = scene.textures.createCanvas(key, s, s)!;
    const g = tex.context.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    for (const [at, a] of stops) g.addColorStop(at, `rgba(${RGB},${a})`);
    tex.context.fillStyle = g;
    tex.context.fillRect(0, 0, s, s);
    tex.refresh();
  };
  make(TEX.sharp, [[0, 1], [BLOB.hard, 1], [0.92, 0.25], [1, 0]]);
  make(TEX.soft, [[0, 1], [0.35, 0.75], [0.7, 0.25], [1, 0]]);
}

function shrunk(src: HTMLCanvasElement, k: number): HTMLCanvasElement {
  const small = document.createElement("canvas");
  small.width = Math.max(2, Math.round(src.width / k));
  small.height = Math.max(2, Math.round(src.height / k));
  const sc = small.getContext("2d", { willReadFrequently: true })!;
  sc.imageSmoothingEnabled = true;
  sc.imageSmoothingQuality = "high";
  sc.drawImage(src, 0, 0, small.width, small.height);
  return small;
}


interface Silhouette {
  sharp: string;
  soft: string;
  w: number;
  h: number;
  q: number;
}

const silhouettes = new Map<string, Silhouette>();
const autoSpecs = new Map<string, ShadowSpec>();
let silCount = 0;

function frameCanvas(img: Phaser.GameObjects.Image): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; w: number; h: number; q: number } | null {
  const frame = img.frame;
  const source = frame.source.image as CanvasImageSource | undefined;
  const fw = frame.cutWidth;
  const fh = frame.cutHeight;
  if (!source || fw <= 0 || fh <= 0) return null;
  const q = Math.min(1, SIL.max / Math.max(fw, fh));
  const w = Math.max(1, Math.round(fw * q));
  const h = Math.max(1, Math.round(fh * q));
  const canvas = document.createElement("canvas");
  canvas.width = w + SIL.pad * 2;
  canvas.height = h + SIL.pad * 2;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(source, frame.cutX, frame.cutY, fw, fh, SIL.pad, SIL.pad, w, h);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = `rgb(${RGB})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-over";
  return { canvas, ctx, w, h, q };
}

function autoSpec(img: Phaser.GameObjects.Image): ShadowSpec {
  const id = `${img.texture.key}#${img.frame.name}`;
  const hit = autoSpecs.get(id);
  if (hit) return hit;
  const f = frameCanvas(img);
  let spec: ShadowSpec = { view: "stand", pivot: [0.5, 1], foot: [0.5, 1, 0.35, 0.05] };
  if (f) {
    const { ctx, w, h } = f;
    const data = ctx.getImageData(SIL.pad, SIL.pad, w, h).data;
    const opaque = (x: number, y: number) => data[(y * w + x) * 4 + 3]! > 110;
    let bottom = -1;
    for (let y = h - 1; y >= 0 && bottom < 0; y--) {
      let n = 0;
      for (let x = 0; x < w; x++) if (opaque(x, y)) n++;
      if (n >= Math.max(1, w * 0.02)) bottom = y;
    }
    if (bottom >= 0) {
      const top = Math.max(0, Math.floor(bottom - h * 0.06));
      let x0 = w;
      let x1 = -1;
      let sx = 0;
      let n = 0;
      for (let y = top; y <= bottom; y++) {
        for (let x = 0; x < w; x++) {
          if (!opaque(x, y)) continue;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          sx += x + 0.5;
          n++;
        }
      }
      const pv = (bottom + 1 - h * 0.03) / h;
      const cu = n ? sx / n / w : 0.5;
      spec = { view: "stand", pivot: [cu, pv], foot: [(x0 + x1 + 1) / 2 / w, pv, Math.max(0.05, (x1 + 1 - x0) / 2 / w), 0.05] };
    }
  }
  autoSpecs.set(id, spec);
  return spec;
}

export function specOf(img: Phaser.GameObjects.Image): ShadowSpec {
  const parts = img.texture.key.split(":");
  const spec = parts.includes("flat") ? SHADOW_SPECS[parts[parts.length - 1]!] : undefined;
  return spec ?? autoSpec(img);
}

function silhouetteOf(scene: Phaser.Scene, img: Phaser.GameObjects.Image, spec: ShadowSpec): Silhouette | null {
  const pv = spec.pivot?.[1] ?? 1;
  const id = `${img.texture.key}#${img.frame.name}|${spec.view}|${pv.toFixed(3)}|${spec.band ?? ""}`;
  const hit = silhouettes.get(id);
  if (hit && scene.textures.exists(hit.sharp)) return hit;
  const f = frameCanvas(img);
  if (!f) return null;
  const { canvas, ctx, w, h, q } = f;
  const H = canvas.height;
  if (spec.view === "stand" || spec.view === "lamp") {
    const py = SIL.pad + pv * h;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const at = (y: number) => Math.max(0, Math.min(1, y / H));
    if (spec.view === "lamp") {
      const top = py - (spec.band ?? 0.2) * h;
      g.addColorStop(at(top - 1), "rgba(0,0,0,0)");
      g.addColorStop(at(top), "rgba(0,0,0,1)");
    } else {
      g.addColorStop(at(SIL.pad), `rgba(0,0,0,${CAST.far})`);
    }
    g.addColorStop(at(py), "rgba(0,0,0,1)");
    g.addColorStop(at(py + 1.5), "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, H);
    ctx.globalCompositeOperation = "source-over";
  }
  const n = ++silCount;
  const sil: Silhouette = { sharp: `shadow-sil:${n}:sharp`, soft: `shadow-sil:${n}:soft`, w, h, q };
  scene.textures.addCanvas(sil.sharp, canvas);
  scene.textures.addCanvas(sil.soft, shrunk(canvas, SIL.blur));
  silhouettes.set(id, sil);
  return sil;
}

export interface Caster {
  spec?: ShadowSpec;
  rest?: { x: number; y: number };
  turn?: boolean;
  altitude?: number;
  ghost?: boolean;
}

interface Live {
  src: Phaser.GameObjects.Image;
  c: Caster;
  frameId: string;
  spec: ShadowSpec;
  sil: Silhouette | null;
  cast: Phaser.GameObjects.Container | null;
  castSharp: Phaser.GameObjects.Image | null;
  castSoft: Phaser.GameObjects.Image | null;
  softScale: number;
  softScaleY: number;
  blobs: { sharp: Phaser.GameObjects.Image; soft: Phaser.GameObjects.Image }[];
}

const tmp = new Phaser.GameObjects.Components.TransformMatrix();
const tmpParent = new Phaser.GameObjects.Components.TransformMatrix();
const tmp2 = new Phaser.GameObjects.Components.TransformMatrix();
const tmp2Parent = new Phaser.GameObjects.Components.TransformMatrix();

function shownAlpha(o: Phaser.GameObjects.Image, ghost = false): number {
  let a = ghost ? 1 : o.visible ? o.alpha : 0;
  let p = o.parentContainer;
  while (p && a > 0) {
    a *= p.visible ? p.alpha : 0;
    p = p.parentContainer;
  }
  return o.active ? a : 0;
}

export class ShadowLayer {
  private layer: Phaser.GameObjects.Container;
  private list: Live[] = [];
  private crabs: { shadowCaster(): { image: Phaser.GameObjects.Image; spec: ShadowSpec } | null }[] = [];
  private fixed: { sharp: Phaser.GameObjects.Image; soft: Phaser.GameObjects.Image; x: number; y: number; w: number }[] = [];

  constructor(
    private scene: Phaser.Scene,
    depth: number,
    private tilt: number,
  ) {
    ensureBlobTextures(scene);
    this.layer = scene.add.container(0, 0).setDepth(depth);
  }

  follow(src: Phaser.GameObjects.Image, c: Caster = {}) {
    const had = this.list.find((b) => b.src === src);
    if (had) {
      if (had.c.spec !== c.spec) had.frameId = "";
      had.c = c;
      return;
    }
    this.list.push({ src, c, frameId: "", spec: { view: "none" }, sil: null, cast: null, castSharp: null, castSoft: null, softScale: 1, softScaleY: 1, blobs: [] });
  }

  followCrab(crab: { shadowCaster(): { image: Phaser.GameObjects.Image; spec: ShadowSpec } | null }) {
    this.crabs.push(crab);
  }

  place(x: number, y: number, w: number) {
    const sharp = this.scene.add.image(0, 0, TEX.sharp);
    const soft = this.scene.add.image(0, 0, TEX.soft);
    this.layer.add([soft, sharp]);
    this.fixed.push({ sharp, soft, x, y, w });
  }

  private drop(b: Live) {
    b.cast?.destroy();
    for (const f of b.blobs) { f.sharp.destroy(); f.soft.destroy(); }
    b.blobs = [];
    b.cast = b.castSharp = b.castSoft = null;
  }

  private build(b: Live) {
    this.drop(b);
    b.frameId = `${b.src.texture.key}#${b.src.frame.name}`;
    b.spec = b.c.spec ?? specOf(b.src);
    const v = b.spec.view;
    if (v === "none") return;
    if (v !== "light") {
      b.sil = silhouetteOf(this.scene, b.src, b.spec);
      if (b.sil) {
        b.castSoft = this.scene.add.image(0, 0, b.sil.soft);
        b.softScale = this.scene.textures.getFrame(b.sil.sharp).width / this.scene.textures.getFrame(b.sil.soft).width;
        b.softScaleY = this.scene.textures.getFrame(b.sil.sharp).height / this.scene.textures.getFrame(b.sil.soft).height;
        b.castSharp = this.scene.add.image(0, 0, b.sil.sharp);
        b.cast = this.scene.add.container(0, 0, [b.castSoft, b.castSharp]);
        this.layer.add(b.cast);
      }
    }
    if (v !== "air") {
      for (let i = 0; i < feetOf(b.spec).length; i++) {
        const f = { soft: this.scene.add.image(0, 0, TEX.soft), sharp: this.scene.add.image(0, 0, TEX.sharp) };
        this.layer.add([f.soft, f.sharp]);
        b.blobs.push(f);
      }
    }
  }

  private hide(b: Live) {
    b.cast?.setVisible(false);
    for (const f of b.blobs) { f.sharp.setVisible(false); f.soft.setVisible(false); }
  }

  update(s: ShadowLook) {
    const t = this.tilt;
    for (const crab of this.crabs) {
      const c = crab.shadowCaster();
      if (c) this.follow(c.image, { spec: c.spec, ghost: true });
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i]!;
      const src = b.src;
      if (!src.scene) {
        this.drop(b);
        this.list.splice(i, 1);
        continue;
      }
      const a = shownAlpha(src, b.c.ghost);
      if (a <= 0.01) {
        this.hide(b);
        continue;
      }
      if (b.frameId !== `${src.texture.key}#${src.frame.name}`) this.build(b);
      const spec = b.spec;
      if (spec.view === "none") continue;
      const m = src.getWorldTransformMatrix(tmp, tmpParent);
      let A = m.a;
      let B = m.c;
      let C = m.b;
      let D = m.d;
      let tx = m.tx;
      let ty = m.ty;
      if (b.c.rest) {
        const p = src.parentContainer?.getWorldTransformMatrix(tmp2, tmp2Parent);
        const ddx = b.c.rest.x - src.x;
        const ddy = b.c.rest.y - src.y;
        tx += p ? p.a * ddx + p.c * ddy : ddx;
        ty += p ? p.b * ddx + p.d * ddy : ddy;
      }
      if (!b.c.turn && spec.view !== "lie") {
        let r = Math.atan2(C, A);
        let sX = Math.hypot(A, C);
        let sY = (A * D - B * C) / (sX || 1);
        if (Math.abs(r) > Math.PI / 2) {
          r -= Math.PI * Math.sign(r);
          sX = -sX;
          sY = -sY;
        }
        const fw0 = src.frame.realWidth;
        const fh0 = src.frame.realHeight;
        const lx = ((src.flipX ? 1 - (spec.pivot?.[0] ?? 0.5) : spec.pivot?.[0] ?? 0.5) - src.originX) * fw0;
        const ly = ((spec.pivot?.[1] ?? 1) - src.originY) * fh0;
        const wx = tx + A * lx + B * ly;
        const wy = ty + C * lx + D * ly;
        A = sX;
        B = 0;
        C = 0;
        D = sY;
        tx = wx - A * lx;
        ty = wy - D * ly;
        void r;
      }
      const fw = src.frame.realWidth;
      const fh = src.frame.realHeight;
      const U = (u: number) => (src.flipX ? 1 - u : u);
      const world = (u: number, v: number) => {
        const lx = (U(u) - src.originX) * fw;
        const ly = (v - src.originY) * fh;
        return { x: tx + A * lx + B * ly, y: ty + C * lx + D * ly };
      };
      const pu = spec.pivot?.[0] ?? 0.5;
      const pv = spec.pivot?.[1] ?? 1;
      const P = world(pu, pv);
      const M: Mat = [A, B, C, D];
      const sharpShare = s.sharp;

      if (b.cast && b.sil && b.castSharp && b.castSoft) {
        const sil = b.sil;
        const toFrame: Mat = [fw / sil.w, 0, 0, fh / sil.h];
        let lin: Mat;
        let pos = P;
        let liftScale = 1;
        let alpha = a * s.alpha;
        if (spec.view === "lie") {
          lin = mul(M, toFrame);
          const hh = (spec.h ?? 0.25) * Math.max(fw * Math.hypot(A, C), fh * Math.hypot(B, D));
          const o = lieOffset(s, t, hh);
          pos = { x: P.x + o.x, y: P.y + o.y };
          const alt = b.c.altitude ?? 0;
          if (alt > 0) {
            const hv = Math.max(1, fh * Math.hypot(B, D));
            const up = alt / hv;
            pos = { x: pos.x + up * LIFT.shift * hv * s.dx, y: pos.y + up * LIFT.shift * hv * s.dy * t };
            alpha *= 1 - Math.min(LIFT.fadeMax, up * LIFT.fade);
            liftScale = 1 - Math.min(LIFT.shrinkMax, up * LIFT.shrink);
          }
        } else if (spec.view === "air") {
          lin = mul([1, 0, 0, CAST.air.squash * t], mul(M, toFrame));
          const alt = b.c.altitude ?? 0;
          const o = lieOffset(s, t, alt / Math.max(t, 0.1));
          pos = { x: P.x + o.x, y: P.y + alt + o.y };
          alpha *= CAST.air.alpha;
        } else {
          lin = mul(skew(s, t), mul(M, toFrame));
        }
        const d = svd2(lin);
        b.cast.setVisible(true).setPosition(pos.x, pos.y).setRotation(d.outer).setScale(d.sx * liftScale, d.sy * liftScale);
        const ox = (SIL.pad + U(pu) * sil.w) / (sil.w + SIL.pad * 2);
        const oy = (SIL.pad + pv * sil.h) / (sil.h + SIL.pad * 2);
        const share = spec.view === "air" ? sharpShare * 0.3 : sharpShare;
        for (const [img, k] of [[b.castSharp, share], [b.castSoft, 1 - share]] as const) {
          img.setFlipX(src.flipX).setOrigin(ox, oy).setRotation(d.inner).setAlpha(alpha * k).setVisible(k > 0.01);
        }
        b.castSoft.setScale(b.softScale, b.softScaleY);
      }

      const feet = feetOf(spec);
      for (let i = 0; i < b.blobs.length && i < feet.length; i++) {
        const blob = b.blobs[i]!;
        const [cu, cv, ru, rv] = feet[i]!;
        const c = world(cu, cv);
        const ew = 2 * ru * fw * Math.hypot(A, C) * BLOB.contact.grow;
        const eh = Math.max(2 * rv * fh * Math.hypot(B, D) * BLOB.contact.grow, ew * BLOB.contact.flat);
        const k = TEX.size;
        const alpha = a * (spec.view === "light" ? 0.5 : s.alpha * BLOB.contact.alpha);
        const share = sharpShare * 0.5;
        for (const [img, w] of [[blob.sharp, share], [blob.soft, 1 - share]] as const) {
          img.setVisible(w > 0.01).setPosition(c.x, c.y).setScale(ew / k, eh / k).setAlpha(alpha * w);
        }
      }
    }
    for (const f of this.fixed) {
      const k = TEX.size;
      const share = s.sharp * 0.5;
      for (const [img, w] of [[f.sharp, share], [f.soft, 1 - share]] as const) {
        img.setVisible(w > 0.01).setPosition(f.x, f.y).setScale(f.w / k, (f.w * BLOB.contact.flat * 1.6) / k).setAlpha(s.alpha * BLOB.contact.alpha * w);
      }
    }
  }

  destroy() {
    this.layer.destroy();
    this.list = [];
    this.fixed = [];
  }
}


export type ShadowPainter = (s: ShadowLook, tilt: number, scale: number) => { data: Uint8ClampedArray; w: number; h: number };

interface Bake {
  sharp: Phaser.GameObjects.Image;
  soft: Phaser.GameObjects.Image;
  keys: [string, string];
  look: ShadowLook;
  fade: number;
}

let bakeCount = 0;

export class BakedShadows {
  private bakes: Bake[] = [];

  constructor(
    private scene: Phaser.Scene,
    private depth: number,
    private tilt: number,
    private rect: { x: number; y: number; w: number; h: number },
    private painter: ShadowPainter,
  ) {}

  private stale(s: ShadowLook): boolean {
    const last = this.bakes[this.bakes.length - 1];
    if (!last) return true;
    const l = last.look;
    const angle = (Math.acos(Math.max(-1, Math.min(1, l.dx * s.dx + l.dy * s.dy))) * 180) / Math.PI;
    return angle > BAKE.angle || Math.abs(l.len - s.len) > BAKE.len * Math.max(l.len, 0.2);
  }

  private bake(s: ShadowLook, instant: boolean) {
    const { data, w, h } = this.painter(s, this.tilt, BAKE.scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d", { willReadFrequently: true })!.putImageData(new ImageData(data as ImageDataArray, w, h), 0, 0);
    const n = ++bakeCount;
    const keys: [string, string] = [`shadow-bake:${n}:sharp`, `shadow-bake:${n}:soft`];
    this.scene.textures.addCanvas(keys[0], canvas);
    this.scene.textures.addCanvas(keys[1], shrunk(canvas, BAKE.blur));
    const r = this.rect;
    const img = (key: string) => this.scene.add.image(r.x, r.y, key).setOrigin(0, 0).setDisplaySize(r.w, r.h).setDepth(this.depth);
    this.bakes.push({ soft: img(keys[1]), sharp: img(keys[0]), keys, look: { ...s }, fade: instant ? 1 : 0 });
  }

  private free(b: Bake) {
    b.sharp.destroy();
    b.soft.destroy();
    for (const k of b.keys) if (this.scene.textures.exists(k)) this.scene.textures.remove(k);
  }

  update(look: ShadowLook, aim: ShadowLook, delta: number) {
    if (this.stale(aim)) this.bake(aim, this.bakes.length === 0);
    const top = this.bakes[this.bakes.length - 1]!;
    top.fade = Math.min(1, top.fade + delta / BAKE.fadeMs);
    if (top.fade >= 1) while (this.bakes.length > 1) this.free(this.bakes.shift()!);
    for (const b of this.bakes) {
      const k = b === top ? top.fade : 1;
      b.sharp.setAlpha(look.alpha * look.sharp * k).setVisible(look.sharp > 0.01);
      b.soft.setAlpha(look.alpha * (1 - look.sharp) * k).setVisible(look.sharp < 0.99);
    }
  }

  reset(rect: { x: number; y: number; w: number; h: number }, painter: ShadowPainter) {
    this.rect = rect;
    this.painter = painter;
    while (this.bakes.length) this.free(this.bakes.shift()!);
  }

  destroy() {
    while (this.bakes.length) this.free(this.bakes.shift()!);
  }
}
