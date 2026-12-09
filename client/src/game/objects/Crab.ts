import * as Phaser from "phaser";
import { getArt } from "../art";
import { Colors } from "../theme";
import { appearanceOf, type CrabAppearance } from "@scrab/shared/appearance";
import { useGame } from "../../state/store";
import { crabOrigin } from "../crabFrame";
import { renderCrab } from "../crabLook";
import type { CrabRig, CrabGesture } from "../crabRig";
import type { ShadowSpec } from "../castShadow";
import { CRAB_MOTION, SPRITE, clipLength } from "../crabRig";
import { heldFlagDef, keyed, type ClipPlace } from "../crabClips";
import { CrabDirector } from "../crabDirector";
import { playCrabSound } from "../crabSfx";
import cues from "../crabCues.json";
import type { Flag } from "./Flag";

const SPRITE_WIDTH = 180;
export const CRAB_SPRITE_WIDTH = SPRITE_WIDTH;
export const CRAB_REF_SCALE = 0.5;
const WALK = { tilt: .6, bob: .8, stride: 86, settleMs: 140, minDuration: 220 };
const CLIP_FADE = 0.1;
const FACING = { dead: 4, ms: 140, narrow: 0.08 };
const SIDED_CLIPS = new Set(["plant_flag", "gull_grab", "gull_carry", "gull_fall", "land"]);
let nextTexture = 0;

interface ClipState {
  name: string; elapsed: number; dur: number; fade: number; stopAt: number | null; blink: boolean;
  loop: boolean;
  hardIn: boolean; hardOut: boolean;
  onDone?: () => void;
}
type Cue = { at?: number; atFrac?: number; sound?: string; fx?: string; power?: number };
const CUES = cues as unknown as { clips: Record<string, Cue[]>; gestures: Record<string, Cue[]>; events: Record<string, string> };

export const crabLocal = (x: number, y: number): [number, number] => {
  const k = SPRITE_WIDTH / SPRITE.w;
  return [(x - SPRITE.w / 2) * k, (y - SPRITE.h / 2) * k];
};
const GRIP_FALLBACK: [number, number] = [31.5, -38.1];

export class Crab extends Phaser.GameObjects.Container {
  readonly shell: Phaser.GameObjects.Image | Phaser.GameObjects.Graphics;
  private appearanceRevision = 0;
  private appearanceKey = "";
  private textureKey = `crab-look:${nextTexture++}`;
  private disposed = false;
  private walkTween: Phaser.Tweens.Tween | null = null;
  private walkPhase = 0;
  private walkAmount = 0;
  private stepping = false;
  private walkX = 0;
  private walkY = 0;
  private posingWalk = false;
  private rig: CrabRig | null = null;
  private rigClock = 0;
  private rigDirty = false;
  private gesture: { kind: CrabGesture; elapsed: number; duration: number; cued: number } | null = null;
  private held: Flag | null = null;
  onFx: ((name: string, clip: string) => void) | null = null;
  private lobe = 0;
  private broken = false;
  private clip: ClipState | null = null;
  private epochAnim = 0;
  private director = new CrabDirector(this);
  private mirror = false;
  private turning: Phaser.Tweens.Tween | null = null;
  private shadowProxy: Phaser.GameObjects.Image | null = null;
  private shadowTextures: [string, string] | null = null;
  private shadowSpecs: [ShadowSpec, ShadowSpec] | null = null;

  constructor(scene: Phaser.Scene, x: number, y: number, scale = 1, appearance?: CrabAppearance) {
    super(scene, x, y);
    const art = getArt(scene);
    if (art.has("crab")) {
      const sprite = scene.add.image(0, 0, art.key("crab"));
      sprite.setScale(SPRITE_WIDTH / sprite.width);
      this.add(sprite);
      this.shell = sprite;
    } else {
      const g = scene.add.graphics();
      this.draw(g);
      this.add(g);
      this.shell = g;
    }
    this.setScale(scale);
    scene.add.existing(this);
    this.walkX = x; this.walkY = y;
    const animate = (_time: number, delta: number) => {
      if (this.broken) return;
      try {
        this.animateWalk(delta);
        this.director.update(delta);
        this.animateRig(delta);
      } catch (e) {
        this.broken = true;
        console.error("[Crab] анимация остановлена из-за ошибки", e);
      }
    };
    scene.events.on(Phaser.Scenes.Events.POST_UPDATE, animate);
    const update = () => this.setAppearance(appearance ?? appearanceOf(useGame.getState().save?.crab ?? {}));
    update();
    const unsubscribe = appearance ? () => {} : useGame.subscribe(update);
    this.once(Phaser.GameObjects.Events.DESTROY, () => {
      this.disposed = true; unsubscribe();
      scene.events.off(Phaser.Scenes.Events.POST_UPDATE, animate);
      this.walkTween?.remove();
      this.turning?.remove();
      this.dropShadowTextures();
      if (scene.textures.exists(this.textureKey)) scene.textures.remove(this.textureKey);
    });
  }

  setAppearance(appearance: CrabAppearance): void {
    const key = JSON.stringify(appearance);
    if (this.disposed || key === this.appearanceKey || !(this.shell instanceof Phaser.GameObjects.Image)) return;
    this.appearanceKey = key;
    this.rig = null;
    const revision = ++this.appearanceRevision;
    const source = this.scene.textures.get(getArt(this.scene).key("crab")).getSourceImage() as HTMLImageElement;
    const origin = crabOrigin(source);
    void renderCrab(appearance).then(({ canvas, rig }) => {
      if (this.disposed || revision !== this.appearanceRevision || !(this.shell instanceof Phaser.GameObjects.Image)) return;
      if (!this.scene.textures.exists(this.textureKey)) this.scene.textures.addCanvas(this.textureKey, canvas);
      else {
        const texture = this.scene.textures.get(this.textureKey) as Phaser.Textures.CanvasTexture;
        texture.context.clearRect(0, 0, canvas.width, canvas.height);
        texture.context.drawImage(canvas, 0, 0);
        texture.refresh();
      }
      const baseScale = SPRITE_WIDTH / this.shell.width;
      const sx = this.shell.scaleX / baseScale, sy = this.shell.scaleY / baseScale;
      this.shell.setTexture(this.textureKey).setOrigin(.5, origin).setScale(SPRITE_WIDTH / canvas.width * sx, SPRITE_WIDTH / canvas.width * sy);
      this.rig = rig;
      this.makeShadowProxy(rig, revision, origin);
      this.rigDirty = true;
    }).catch(() => { if (!this.disposed && revision === this.appearanceRevision) this.appearanceKey = ""; });
  }

  private dropShadowTextures() {
    for (const k of this.shadowTextures ?? []) if (this.scene.textures.exists(k)) this.scene.textures.remove(k);
    this.shadowTextures = null;
  }

  private makeShadowProxy(rig: CrabRig, revision: number, origin: number) {
    const rest = (mirror: boolean) => {
      const frame = rig.draw({ phase: 0, amount: 0, mirror });
      const c = document.createElement("canvas");
      c.width = frame.width; c.height = frame.height;
      c.getContext("2d")!.drawImage(frame, 0, 0);
      return c;
    };
    const first = rest(false), second = rest(true);
    this.dropShadowTextures();
    const keys: [string, string] = [`${this.textureKey}:rest${revision}:0`, `${this.textureKey}:rest${revision}:1`];
    this.scene.textures.addCanvas(keys[0], first);
    this.scene.textures.addCanvas(keys[1], second);
    this.shadowTextures = keys;
    this.shadowSpecs = [rig.shadowSpec(false), rig.shadowSpec(true)];
    if (!this.shadowProxy) {
      this.shadowProxy = this.scene.add.image(0, 0, keys[0]).setVisible(false);
      this.add(this.shadowProxy);
    }
    this.shadowProxy.setTexture(keys[this.mirror ? 1 : 0]).setOrigin(.5, origin).setScale(SPRITE_WIDTH / first.width);
  }

  shadowCaster(): { image: Phaser.GameObjects.Image; spec: ShadowSpec } | null {
    if (!this.shadowProxy || !this.shadowSpecs) return null;
    return { image: this.shadowProxy, spec: this.shadowSpecs[this.mirror ? 1 : 0] };
  }

  get facingRight(): boolean {
    return this.mirror;
  }

  faceToward(dx: number) {
    if (Math.abs(dx) >= FACING.dead) this.setFacing(dx > 0);
  }

  setFacing(right: boolean, animate = true) {
    if (right === this.mirror && !this.turning) return;
    const swap = () => {
      this.mirror = right;
      this.rigDirty = true;
      if (this.shadowProxy && this.shadowTextures) this.shadowProxy.setTexture(this.shadowTextures[right ? 1 : 0]);
    };
    this.turning?.remove();
    this.turning = null;
    const shell = this.shell;
    if (!animate || !this.rig || !this.visible || !(shell instanceof Phaser.GameObjects.Image) || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      swap();
      return;
    }
    const full = shell.scaleX;
    this.turning = this.scene.tweens.add({
      targets: shell, scaleX: full * FACING.narrow, duration: FACING.ms / 2, yoyo: true, ease: "Sine.easeIn",
      onYoyo: swap,
      onComplete: () => { this.turning = null; shell.scaleX = full; },
      onStop: () => { shell.scaleX = full; },
    });
  }

  playGesture(kind: CrabGesture, duration = 1000): boolean {
    if (!this.rig) return false;
    this.clip = null;
    this.gesture = { kind, elapsed: 0, duration: Math.max(1, duration), cued: -1 };
    this.epochAnim++;
    this.rigDirty = true;
    return true;
  }

  playClip(name: string, o: { force?: boolean; blink?: boolean; loop?: boolean; hardIn?: boolean; hardOut?: boolean; onDone?: () => void } = {}): boolean {
    const dur = clipLength(name);
    const blocked = !!this.gesture || (!!this.clip && !this.clip.blink) || (!!this.clip && !!o.blink) || this.moving;
    if (!this.rig || dur === null || (!o.force && blocked)) return false;
    this.gesture = null;
    if (SIDED_CLIPS.has(name)) this.setFacing(false);
    this.clip = { name, elapsed: 0, dur, fade: Math.min(CLIP_FADE, dur / 4), stopAt: null, blink: !!o.blink, loop: !!o.loop, hardIn: !!o.hardIn, hardOut: !!o.hardOut, onDone: o.onDone };
    this.fireClipCues(this.clip, -1, 0);
    if (!o.blink) this.epochAnim++;
    this.rigDirty = true;
    return true;
  }

  clipMs(name: string): number | null {
    const dur = clipLength(name);
    return dur === null ? null : dur * 1000;
  }

  stopClip() {
    if (this.clip && this.clip.stopAt === null) this.clip.stopAt = this.clip.elapsed;
  }

  endClip() {
    this.clip = null;
    this.rigDirty = true;
  }

  clipTime(name: string): number | null {
    const c = this.clip;
    if (!c || c.name !== name) return null;
    return c.loop ? c.elapsed % c.dur : Math.min(c.elapsed, c.dur);
  }

  setHeldFlag(flag: Flag | null) {
    this.held?.destroy();
    this.held = flag;
    if (flag) { this.add(flag); flag.setVisible(false); }
  }

  flagBaseAt(clipName: string, t: number): [number, number] | null {
    const def = heldFlagDef(clipName);
    if (!this.rig || !def || !this.held) return null;
    const grip = this.rig.pointAt({ phase: 0, amount: 0, clip: { name: clipName, time: t, weight: 1 } }, def.part, def.grip[0], def.grip[1]);
    if (!grip) return null;
    return this.flagBase(grip, keyed(def.tilt, t), def.gripAt);
  }

  private flagBase(grip: [number, number], tiltDeg: number, gripAt: number): [number, number] {
    const [gx, gy] = crabLocal(grip[0], grip[1]);
    const len = (this.held?.poleHeight ?? 0) / CRAB_REF_SCALE;
    const a = (tiltDeg * Math.PI) / 180;
    return [gx - gripAt * len * Math.sin(a), gy + gripAt * len * Math.cos(a)];
  }

  gripLocal(): [number, number] {
    const def = heldFlagDef("plant_flag");
    const g = this.rig && def ? this.rig.pointAt({ phase: 0, amount: 0, clip: { name: "gull_carry", time: 0, weight: 1 } }, def.part, def.grip[0], def.grip[1]) : null;
    return g ? crabLocal(g[0], g[1]) : GRIP_FALLBACK;
  }

  cancelGesture() {
    this.gesture = null;
    this.clip = null;
    this.rigDirty = true;
  }

  get animationEpoch(): number {
    return this.epochAnim;
  }

  get busy(): boolean {
    return !!this.gesture || !!this.clip;
  }

  get moving(): boolean {
    return this.posingWalk || this.stepping || !!this.walkTween?.isPlaying();
  }

  get free(): boolean {
    return !!this.rig && this.visible && this.active && !this.busy && !this.moving;
  }

  setIdle(place: ClipPlace, canIdle: () => boolean) {
    this.director.setIdle(place, canIdle);
  }

  private clipWeight(c: ClipState): number {
    const stop = c.stopAt === null ? 1 : 1 - (c.elapsed - c.stopAt) / c.fade;
    const fadeIn = c.hardIn ? 1 : c.elapsed / c.fade;
    const fadeOut = c.hardOut || c.loop ? 1 : (c.dur - c.elapsed) / c.fade;
    return Math.max(0, Math.min(1, fadeIn, fadeOut, stop));
  }

  private animateRig(delta: number) {
    if (!this.rig) return;
    const clip = this.clip;
    if (clip) {
      const before = clip.elapsed;
      clip.elapsed += delta / 1000;
      this.fireClipCues(clip, before, clip.elapsed);
      const finished = (!clip.loop && clip.elapsed >= clip.dur) || (clip.stopAt !== null && clip.elapsed - clip.stopAt >= clip.fade);
      if (finished && this.clip === clip) {
        this.clip = null;
        try { clip.onDone?.(); } catch (e) { console.error("[Crab] ошибка в конце клипа", e); }
      }
      this.rigDirty = true;
    }
    const gesture = this.gesture;
    if (gesture) {
      gesture.elapsed += delta;
      this.fireGestureCues(gesture);
      if (gesture.elapsed >= gesture.duration) this.gesture = null;
      this.rigDirty = true;
    }
    if (this.posingWalk) this.rigDirty = true;
    this.rigClock += delta;
    if (!this.rigDirty || this.rigClock < 1000 / CRAB_MOTION.fps) return;
    this.rigClock = 0;
    this.rigDirty = false;
    const frame = this.rig.draw({
      phase: this.walkPhase, amount: this.walkAmount,
      mirror: this.mirror,
      gesture: this.gesture?.kind,
      progress: this.gesture ? this.gesture.elapsed / this.gesture.duration : 0,
      clip: this.clip ? { name: this.clip.name, time: this.clip.loop ? this.clip.elapsed % this.clip.dur : Math.min(this.clip.elapsed, this.clip.dur), weight: this.clipWeight(this.clip) } : undefined,
    });
    this.placeHeldFlag();
    const texture = this.scene.textures.get(this.textureKey) as Phaser.Textures.CanvasTexture;
    texture.context.clearRect(0, 0, frame.width, frame.height);
    texture.context.drawImage(frame, 0, 0);
    texture.refresh();
  }

  private fireClipCues(clip: ClipState, from: number, to: number) {
    const list = CUES.clips[clip.name];
    if (!list || clip.loop) return;
    for (const c of list) {
      const at = c.at ?? 0;
      if (at > from && at <= to) this.fireCue(c, clip.name);
    }
  }

  private fireGestureCues(g: { kind: CrabGesture; elapsed: number; duration: number; cued: number }) {
    const list = CUES.gestures[g.kind];
    if (!list) return;
    const now = g.elapsed / g.duration;
    for (const c of list) {
      const at = c.atFrac ?? 0;
      if (at > g.cued && at <= now) this.fireCue(c, g.kind);
    }
    g.cued = now;
  }

  private fireCue(c: Cue, source: string) {
    if (c.sound) playCrabSound(c.sound, c.power ?? 1);
    if (c.fx) this.onFx?.(c.fx, source);
  }

  private placeHeldFlag() {
    const flag = this.held, clip = this.clip, rig = this.rig;
    if (!flag) return;
    const def = heldFlagDef(clip?.name);
    if (!clip || !def || !rig) { flag.setVisible(false); return; }
    const t = Math.min(clip.elapsed, clip.dur);
    if (t < def.show[0] || t >= def.show[1]) { flag.setVisible(false); return; }
    const grip = rig.partPoint(def.part, def.grip[0], def.grip[1]);
    if (!grip) { flag.setVisible(false); return; }
    const tilt = keyed(def.tilt, t);
    const [bx, by] = this.flagBase(grip, tilt, def.gripAt);
    flag.setPosition(bx, by).setAngle(tilt).setScale(1 / CRAB_REF_SCALE).setVisible(true);
  }

  private draw(g: Phaser.GameObjects.Graphics) {
    g.lineStyle(4, Colors.outline, 1);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        g.lineBetween(side * 22, 8 + i * 8, side * (44 + i * 3), 18 + i * 10);
      }
    }
    g.fillStyle(Colors.coral, 1);
    g.fillCircle(-40, -18, 11).strokeCircle(-40, -18, 11);
    g.fillCircle(46, -22, 16).strokeCircle(46, -22, 16);
    g.fillStyle(Colors.coral, 1);
    g.fillEllipse(0, 6, 64, 44).strokeEllipse(0, 6, 64, 44);
    for (const ex of [-10, 10]) {
      g.lineBetween(ex, -14, ex, -30);
      g.fillStyle(Colors.white, 1);
      g.fillCircle(ex, -34, 7).strokeCircle(ex, -34, 7);
      g.fillStyle(0x222222, 1);
      g.fillCircle(ex + 1, -33, 3);
    }
  }

  step(dx: number, dy: number, _time: number) {
    if (dx !== 0 || dy !== 0) {
      this.stopClip();
      this.walkTween?.remove();
      this.walkTween = null;
      this.stepping = true;
    }
    this.faceToward(dx);
    this.x += dx;
    this.y += dy;
  }

  stopWalk() {
    this.walkTween?.remove();
    this.walkTween = null;
    this.stepping = false;
    this.walkAmount = 0;
    this.walkPhase = 0;
    this.rigDirty = true;
    if (this.posingWalk) this.shell.setAngle(0).setY(0);
    this.posingWalk = false;
  }

  private animateWalk(delta: number) {
    const distance = Math.hypot(this.x - this.walkX, this.y - this.walkY);
    this.walkX = this.x; this.walkY = this.y;
    const moving = (this.stepping || !!this.walkTween?.isPlaying()) && distance > 0.001;
    this.stepping = false;
    if (!moving && !this.posingWalk) return;
    this.posingWalk = true;
    const blend = 1 - Math.exp(-Math.min(delta, 50) / WALK.settleMs);
    this.walkAmount += ((moving ? 1 : 0) - this.walkAmount) * blend;
    if (moving) this.walkPhase += distance / Math.max(0.01, Math.abs(this.scaleX)) / WALK.stride * Math.PI * 2;
    const lobe = Math.floor(this.walkPhase / Math.PI);
    if (lobe !== this.lobe) {
      this.lobe = lobe;
      if (moving && this.walkAmount > 0.4 && CUES.events.step && this.visible) playCrabSound(CUES.events.step, 0.6);
    }
    this.shell.setAngle(Math.sin(this.walkPhase) * WALK.tilt * this.walkAmount);
    this.shell.y = -Math.abs(Math.sin(this.walkPhase)) * WALK.bob * this.walkAmount;
    if (!moving && this.walkAmount < 0.005) {
      this.walkAmount = 0; this.walkPhase = 0;
      this.rigDirty = true;
      this.shell.setAngle(0).setY(0);
      this.posingWalk = false;
    }
  }

  walkTo(x: number, y: number, onDone?: () => void, duration?: number) {
    const dist = Phaser.Math.Distance.Between(this.x, this.y, x, y);
    this.faceToward(x - this.x);
    this.stopClip();
    this.walkTween?.remove();
    this.walkX = this.x; this.walkY = this.y;
    this.walkTween = this.scene.tweens.add({
      targets: this,
      x,
      y,
      duration: duration ?? Math.max(WALK.minDuration, dist * 3),
      ease: "Sine.easeInOut",
      onComplete: () => {
        this.walkTween = null;
        try { onDone?.(); } catch (e) { console.error("[Crab] ошибка в конце маршрута", e); }
      },
    });
  }

  walkPath(points: readonly { x: number; y: number }[], onDone?: () => void) {
    if (points.length === 0) return;
    if (points.length === 1) return this.walkTo(points[0]!.x, points[0]!.y, onDone);
    const pts = [{ x: this.x, y: this.y }, ...points];
    const lens = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y));
    const total = lens.reduce((a, b) => a + b, 0);
    this.stopClip();
    this.walkTween?.remove();
    this.walkX = this.x; this.walkY = this.y;
    let seg = -1;
    const progress = { d: 0 };
    this.walkTween = this.scene.tweens.add({
      targets: progress,
      d: total,
      duration: Math.max(WALK.minDuration, total * 3),
      ease: "Sine.easeInOut",
      onUpdate: () => {
        let i = 0, rest = progress.d;
        while (i < lens.length - 1 && rest > lens[i]!) rest -= lens[i++]!;
        if (i !== seg) {
          seg = i;
          this.faceToward(pts[i + 1]!.x - pts[i]!.x);
        }
        const k = lens[i]! > 0 ? Math.min(1, rest / lens[i]!) : 1;
        this.x = pts[i]!.x + (pts[i + 1]!.x - pts[i]!.x) * k;
        this.y = pts[i]!.y + (pts[i + 1]!.y - pts[i]!.y) * k;
      },
      onComplete: () => {
        this.walkTween = null;
        const end = pts[pts.length - 1]!;
        this.x = end.x;
        this.y = end.y;
        try { onDone?.(); } catch (e) { console.error("[Crab] ошибка в конце маршрута", e); }
      },
    });
  }
}
