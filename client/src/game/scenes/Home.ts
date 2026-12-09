import * as Phaser from "phaser";
import { getItem, itemsData, progressionData } from "@scrab/shared/data";
import {
  allowsMode, canPlaceDecor, currentHomeId, decorUid, dependents, floorMode, freeSlots, homeDef, homeItem, hostUid, isFixed, isLit, layoutOf,
  groupMembers, normAngle, placeDepth, placedByUid, scaleOf, scaleRange, shiftDecor, slotsOf, storedScale, targetOf, type DecorTarget, type HomeLayout, type HomeOp, type Placement,
  type PlaceMode, type Surface,
} from "@scrab/shared/home";
import type { ShelfDef } from "@scrab/shared/data";
import { HomeFlames, type FlameHost } from "../flame";
import { ItemAnims, itemAnimsOn, type AnimHost } from "../itemAnim";
import { materialTap } from "../materialSfx";
import { useHomeTap } from "../../state/homeTap";
import { useHomeFun } from "../../state/homeFun";
import { runItemAction } from "../../ui/HomeInteract";
import type { ItemAction } from "../../ui/ItemActions";
import { loadPhoto, myUuid } from "../../state/photos";
import { homePreset, presetFits, presetOps, presetRange } from "@scrab/shared/homePresets";
import { useGame } from "../../state/store";
import { useHomeEdit, type HomeRing, type TrayDrag } from "../../state/homeEdit";
import { toastOutcome } from "../../ui/outcome";
import { getArt, preloadArt, type Art } from "../art";
import { EventBus, GameEvents } from "../EventBus";
import { Crab } from "../objects/Crab";
import { Joystick } from "../objects/Joystick";
import { Colors } from "../theme";
import { clearLights, itemLight, publishLights, worldToClient, type LightSpot } from "../lights";
import { itemArtName, traitScale, traitTexture } from "../itemLook";
import { partsAt } from "../partsLook";
import { npcHomeOf } from "@scrab/shared/npcHomes";
import { hangClampY, hangContact, hangMaxScale, setHangFit, type HangExtent } from "../hangFit";
import { traitsKey, type ItemTraits } from "@scrab/shared/traits";
import { useArrival } from "../../state/arrival";
import { useVisit } from "../../state/visit";
import { VisitLayer } from "../homeVisit";
import { doorbell } from "../sfx";
import { edgeTick } from "../uiSfx";
import { useEdgeLines, type EdgeLine } from "../../state/edgeLines";
import { visitorNow } from "@scrab/shared/merchants";
import { HOME_BACKDROP } from "../homeBackdrop";
import { useCrabAnchor } from "../../ui/crabAnchor";
import { HOME_TOUCH, pickClip } from "../crabClips";
import { playCrabSound } from "../crabSfx";
import { floorObstacles, floorPath, nearestFree, slideStep, type FloorBody, type FloorBounds, type FloorObstacle, type FloorPoint } from "@scrab/shared/home-collide";

const MERCHANT = {
  at: [0.66, 0.22] as const,
  cm: { turtle: 17, gull: 18, hermit: 12, octopus: 16, jellyfish: 17, seal: 18 } as Record<string, number>,
  defaultCm: 16,
  bob: 0.02,
  bobMs: 1500,
  checkMs: 2000,
};

const SPEED_CM = 14;

const CRAB_CM = 9;
const CRAB_LOOK = 1.7;
const CRAB_OVER_STEP = 0.01;
const CRAB_BODY: FloorBody = { half: CRAB_CM * CRAB_LOOK * 0.33, depth: CRAB_CM * CRAB_LOOK * 0.25 };
const CRAB_SPRITE_WIDTH = 180;
const FLOOR_VIEW = { viewCm: 56, sideCm: 8, bottomCss: 112, tilt: 0.5 };
const CAMERA = { follow: 0.08, panCss: 12, edgeCss: 56, edgeSpeed: 900 };
const CRAB_TOUCH = { holdMs: 500, hit: { side: 0.08, top: 0.2, bottom: 0.04 } };
const ARRIVAL = {
  path: { dune_burrow: [[0.36, 1.04], [0.33, 0.72], [0.45, 0.5], [0.58, 0.34]] } as Record<string, [number, number][]>,
  walkMs: 1700,
  diveMs: 380,
  fadeMs: 320,
  insideMs: 650,
  crab: 0.22,
  far: 0.65,
};
const TRACKS = { step: 0.14, side: 0.26, dots: 2, dot: 0.035, spread: 0.12, color: 0x8a5a32, alpha: 0.4 };
const BACKDROP = HOME_BACKDROP;
const CEILING = { band: 0.05, dark: 0.75 };
const DEPTH = { wall: 2, shelf: 6 };
const SURFACE_TOP = 0.08;
const SURFACE_GRAB = 1.6;
const SHELF_GRAB = { side: 1.5, above: 7, below: 2 };
const SNAP_CSS = 34;
const TOUCH_PAD = 22;
const EDIT_MARGIN = 24;
const EDIT_TOP_CSS = 36;
const EDIT_SLIDE_MS = 200;
const DRAG_ALPHA = 0.35;
const GHOST_ALPHA = 0.75;
const RING = { pad: 26, minR: 58, grab: 34, knob: 17, snap: 6, width: 5 };
const LIFT = { px: 84, left: 28, full: 36, none: 110, ramp: 36 };

const PINCH = { minCss: 16, stick: 0.04 };

const EDGE_TOUCH = 0.3;

interface EdgeContact {
  active: boolean;
  floor: boolean;
  top: boolean;
  left: boolean;
  right: boolean;
  back: boolean;
  front: boolean;
}
const GRID_LINES = { color: 0xffffff, alpha: 0.22, width: 2 };
const OK_COLOR = 0x6fd36f;
const BAD_COLOR = 0xe8554a;
const SELECT_COLOR = 0xffd24a;
const GRID_COLOR = 0xffffff;
const CONTACT = { width: 0.8, flat: 0.35, alpha: 0.2, color: 0x3b2418 };
const TAP = { squash: 0.88, stretch: 1.06, ms: 90 };
const SLEEP = { size: 1.05, at: 0.45, zzzEvery: 1500, zzzCm: 4, zzzRise: 7, zzzMs: 1800 };
const FRAME_PHOTO = { bleed: 0.06 };

const CAVE = {
  wall: 0xc99d63, wallDark: 0xa77c48, wallLight: 0xddb57c, floor: 0xf0d9a8, floorEdge: 0xe2c48c,
  root: 0xe8d6b0, sky: 0x9fdcef, grass: 0x7fae4a, line: 0x5b3a29,
};

interface Lifted {
  from?: { x: number; y: number };
  lift?: number;
  liftX?: number;
}

type Gesture =
  | ({ kind: "place"; itemId: string; traits: ItemTraits | null; target: DecorTarget | null; tray?: boolean } & Lifted)
  | ({ kind: "move"; uid: string; itemId: string; grab: { x: number; y: number }; target: DecorTarget | null } & Lifted)
  | {
      kind: "rotate"; uid: string; itemId: string; base: number; from: number; angle: number;
      scale: number; cx: number; cy: number; r0: number; flat: number;
    }
  | { kind: "pinch"; uid: string; itemId: string; base: number; d0: number; a: Phaser.Input.Pointer; b: Phaser.Input.Pointer }
  | { kind: "pan"; x: number; scroll: number; moved: boolean }
  | { kind: "group"; uids: string[]; moving: string[]; sx: number; sy: number; dx: number; dd: number; dh: number; ok: boolean; base?: Map<string, { x: number; y: number }> }
  | { kind: "preset"; presetId: string };

type Pose = { mode: PlaceMode; on: Surface; x: number; y: number; angle: number; flip: boolean; z?: number; scale?: number };

interface Drawn {
  obj: Phaser.GameObjects.Container;
  img: Phaser.GameObjects.Image | Phaser.GameObjects.Graphics;
  box: OpaqueBox | null;
  p: Placement;
}

type OpaqueBox = { x: number; y: number; w: number; h: number };

interface FloorView {
  x: number;
  y: number;
  ppc: number;
  tilt: number;
  w: number;
  h: number;
}

const opaqueBoxes = new Map<string, { x: number; y: number; w: number; h: number }>();
function opaqueBox(scene: Phaser.Scene, key: string) {
  const had = opaqueBoxes.get(key);
  if (had) return had;
  const src = scene.textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
  const W = src.width;
  const H = src.height;
  let box = { x: 0, y: 0, w: 1, h: 1 };
  if (W > 0 && H > 0) {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(src, 0, 0);
    const d = g.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (d[(y * W + x) * 4 + 3]! > 24) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 >= x0) box = { x: x0 / W, y: y0 / H, w: (x1 - x0 + 1) / W, h: (y1 - y0 + 1) / H };
  }
  opaqueBoxes.set(key, box);
  return box;
}

const frameU = (box: OpaqueBox, u: number, flip: boolean): number => {
  const fu = box.x + u * box.w;
  return flip ? 1 - fu : fu;
};

function originOf(box: OpaqueBox, pose: Pick<Pose, "mode" | "angle" | "flip">): { x: number; y: number } {
  const cx = frameU(box, 0.5, pose.flip);
  const cy = box.y + box.h / 2;
  if (pose.mode === "stand" && pose.angle === 0) return { x: cx, y: box.y + box.h };
  return { x: cx, y: cy };
}

export class Home extends Phaser.Scene {
  private crab!: Crab;
  private merchant: Phaser.GameObjects.Image | null = null;
  private merchantId: string | null = null;
  private merchantCheck = 0;
  private merchantSpot: Phaser.GameObjects.Ellipse | null = null;
  private joystick: Joystick | null = null;
  private obstacleCache: FloorObstacle[] | null = null;
  private fv!: FloorView;
  private cssK = 2;
  private art!: Art;
  private drawn = new Map<string, Drawn>();
  private ghost: ({ key: string } & Omit<Drawn, "p">) | null = null;
  private pendingMove: { x: number; y: number } | null = null;
  private pendingTray: TrayDrag | null = null;
  private overlay!: Phaser.GameObjects.Graphics;
  private gesture: Gesture | null = null;
  private crabSpot: Phaser.GameObjects.Ellipse | null = null;
  private worldW = 0;
  private followCrab = true;
  private pan: { id: number; x: number; scroll: number; moved: boolean } | null = null;
  private crabTouch: { id: number; x: number; y: number; held: boolean; timer: Phaser.Time.TimerEvent } | null = null;
  private trayDrag: TrayDrag | null = null;
  private arriving = false;
  private lit: { uid: string; img: Phaser.GameObjects.Image; light: NonNullable<ReturnType<typeof itemLight>> }[] = [];
  private flames: HomeFlames | null = null;
  private itemAnims: ItemAnims | null = null;
  private visitLayer: VisitLayer | null = null;

  constructor() {
    super("Home");
  }

  preload() {
    preloadArt(this);
  }

  create() {
    this.cameras.main.setBackgroundColor(CAVE.wallDark);
    const w = this.scale.width;
    this.gesture = null;
    this.ghost = null;
    this.pendingMove = null;
    this.pendingTray = null;
    this.drawn.clear();
    this.sleepObjs = null;
    this.presetGhost = null;
    const rect = this.game.canvas.getBoundingClientRect();
    this.cssK = rect.height > 0 ? this.scale.height / rect.height : this.scale.width / Math.max(1, window.innerWidth);
    this.fv = this.floorView();
    this.pan = null;
    this.trayDrag = null;
    this.followCrab = true;
    this.arriving = false;

    this.art = getArt(this);
    const bgKey = `home_${this.homeId()}`;
    if (this.art.has(bgKey)) this.drawBackdrop(bgKey);
    else this.drawCave();
    const f = this.fv;

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      clearLights("home");
      this.lit = [];
      useHomeEdit.setState({ ring: null });
    });
    this.overlay = this.add.graphics().setDepth(100000);
    this.flames = new HomeFlames(this, this.art);
    this.itemAnims = new ItemAnims(this, this.art);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.flames?.destroy();
      this.flames = null;
      this.itemAnims?.destroy();
      this.itemAnims = null;
      this.dropPresetGhost();
    });
    this.redrawDecor();
    this.drawOverlay();

    const start = this.crabStart();
    this.crab = new Crab(this, start.x, start.y, (CRAB_CM * CRAB_LOOK * f.ppc) / CRAB_SPRITE_WIDTH);
    this.crab.setIdle("home", () => this.crab.visible && !this.sleeping && !this.arriving && !useHomeEdit.getState().editing);
    this.crabTouch = null;
    this.crabSpot = this.contactSpot(CRAB_CM * CRAB_LOOK * f.ppc);
    this.cameras.main.scrollX = this.clampScroll(start.x - w / 2);
    this.merchant = null;
    this.merchantId = null;
    this.placeMerchant();
    this.setupControls();
    this.setupEditing();
    this.visitLayer = new VisitLayer(this, {
      crab: this.crab,
      crabPx: CRAB_CM * CRAB_LOOK * f.ppc,
      crabScale: (CRAB_CM * CRAB_LOOK * f.ppc) / CRAB_SPRITE_WIDTH,
      floor: homeDef(this.homeId()).floor,
      toScreen: (cx, cy) => this.toScreen(cx, cy),
      toFloor: (x, y) => ({ x: (x - f.x) / f.ppc, y: (y - f.y) / (f.ppc * f.tilt) }),
      contactSpot: (size) => this.contactSpot(size),
      itemAt: (x, y) => {
        const hit = this.decorAt(x, y);
        const d = hit ? this.drawn.get(hit.uid) : undefined;
        return hit && d ? { itemId: hit.itemId, bounds: d.obj.getBounds() } : null;
      },
    });

    const unsubscribe = useGame.subscribe((s, prev) => {
      if (s.settings.controls !== prev.settings.controls) this.scene.restart();
      else if (s.settings.homeGrid !== prev.settings.homeGrid) this.drawOverlay();
      // анимации вещей включили или выключили: картинка вещи (основа item_<id>_anim или обычная) выбирается при отрисовке
      else if (s.settings.itemAnims !== prev.settings.itemAnims) {
        this.redrawDecor();
        this.drawOverlay();
      }
    });
    const unsubscribeHome = useGame.subscribe((s, prev) => {
      if (s.save?.home !== prev.save?.home && !this.visiting()) {
        this.redrawDecor();
        this.drawOverlay();
      }
    });
    const unsubscribeVisit = useVisit.subscribe((s, prev) => {
      if (s.guest?.host.uuid !== prev.guest?.host.uuid) {
        this.scene.restart();
        return;
      }
      if (s.guest?.layout !== prev.guest?.layout) {
        this.redrawDecor();
        this.drawOverlay();
      }
    });
    const unsubscribeEdit = useHomeEdit.subscribe((s, prev) => {
      if (s.liveScale !== prev.liveScale) {
        const live = s.liveScale;
        const cur = live ? placedByUid(this.layout(), live.uid) : undefined;
        if (live && cur) this.turnLive(live.uid, cur.angle, live.scale);
        else if (!live) this.redrawDecor();
        this.drawOverlay();
        return;
      }
      if (s.placingPreset !== prev.placingPreset || (!s.editing && prev.editing)) {
        if (s.placingPreset && s.editing) this.showPresetGhost(s.placingPreset, this.cameras.main.scrollX + this.scale.width / 2);
        else this.dropPresetGhost();
      }
      if (s.drag !== prev.drag) {
        this.onTrayDrag(s.drag);
        if (s.editing === prev.editing && s.selected === prev.selected && s.picked === prev.picked) return;
      }
      if (s.editing !== prev.editing) {
        if (s.editing) {
          this.wake();
          useHomeTap.getState().close();
          if (!this.input.pointer2) this.input.addPointer(1);
        }
        this.gesture = null;
        this.pendingMove = null;
        this.slideForEditing();
      }
      if (s.ring !== prev.ring && s.editing === prev.editing && s.selected === prev.selected && s.picked === prev.picked && s.drag === prev.drag) return;
      this.redrawDecor();
      this.drawOverlay();
    });
    const unsubscribeTap = useHomeTap.subscribe((s, prev) => {
      if (s.request && s.request !== prev.request) this.onRequest(s.request.kind, s.request.uid);
    });
    setHangFit((itemId, traits) => this.hangExtent(itemId, traits));
    const cleanup = () => {
      setHangFit(null);
      useEdgeLines.getState().set([]);
      unsubscribeTap();
      unsubscribe();
      unsubscribeHome();
      unsubscribeVisit();
      unsubscribeEdit();
    };
    const onResize = () => this.scene.restart();
    this.scale.once(Phaser.Scale.Events.RESIZE, onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off(Phaser.Scale.Events.RESIZE, onResize));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);

    if (useHomeEdit.getState().editing) this.slideForEditing();

    const { save, settings } = useGame.getState();
    if (useArrival.getState().pending && !this.visiting()) {
      const onboarding = !save?.crab.name || settings.controls === null;
      useArrival.setState({ pending: false });
      if (!onboarding) this.playArrival();
    }

    EventBus.emit(GameEvents.SceneReady, this.scene.key);
  }


  private merchantStandIn(): string {
    const key = "merchant_stand_in";
    if (this.textures.exists(key)) return key;
    const g = this.make.graphics({ x: 0, y: 0 }, false);
    const W = 160, H = 200;
    g.fillStyle(0x3b2418, 1).fillEllipse(W / 2, H * 0.57, W * 0.9 + 8, H * 0.78 + 8);
    g.fillStyle(0x8fa3b0, 1).fillEllipse(W / 2, H * 0.57, W * 0.9, H * 0.78);
    g.fillStyle(0xc9d5dc, 1).fillEllipse(W / 2, H * 0.72, W * 0.55, H * 0.45);
    g.fillStyle(0x3b2418, 1).fillCircle(W * 0.38, H * 0.42, 9).fillCircle(W * 0.62, H * 0.42, 9).fillEllipse(W / 2, H * 0.52, 18, 12);
    g.fillStyle(0xffffff, 1).fillCircle(W * 0.36, H * 0.4, 3).fillCircle(W * 0.6, H * 0.4, 3);
    g.lineStyle(3, 0x3b2418, 1);
    for (const s of [-1, 1]) for (const dy of [-4, 4]) g.lineBetween(W / 2 + s * 14, H * 0.55 + dy, W / 2 + s * 44, H * 0.53 + dy * 2);
    g.generateTexture(key, W, H);
    g.destroy();
    return key;
  }

  private placeMerchant() {
    const save = useGame.getState().save;
    this.merchant?.destroy();
    this.merchant = null;
    this.merchantSpot?.destroy();
    this.merchantSpot = null;
    const guest = this.visiting();
    if (guest && !guest.npc) return;
    this.merchantId = guest?.npc ?? (save ? visitorNow(save, useGame.getState().now).id : null);
    if (!this.merchantId) return;
    const key = this.art.has(`merchant_${this.merchantId}`) ? this.art.key(`merchant_${this.merchantId}`) : this.merchantStandIn();
    const [cw, cd] = homeDef(this.homeId()).floor;
    const spot = guest?.npc ? npcHomeOf(guest.npc)?.host : undefined;
    const at = spot ? this.toScreen(spot[0], spot[1]) : this.toScreen(cw * MERCHANT.at[0], cd * MERCHANT.at[1]);
    const img = this.add.image(at.x, at.y, key).setOrigin(0.5, 1);
    const cm = MERCHANT.cm[this.merchantId] ?? MERCHANT.defaultCm;
    img.setScale((cm * this.fv.ppc) / img.height);
    img.setDepth(at.y);
    img.setInteractive({ useHandCursor: true });
    img.on("pointerup", () => {
      if (!useHomeEdit.getState().editing && !this.pan?.moved && !this.arriving && !this.visiting()) useGame.getState().setTradeOpen(true);
    });
    this.tweens.add({ targets: img, scaleY: img.scaleY * (1 + MERCHANT.bob), duration: MERCHANT.bobMs / 2, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    this.merchantSpot = this.contactSpot(cm * 0.8 * this.fv.ppc).setPosition(at.x, at.y);
    this.merchant = img;
  }


  private floorView(): FloorView {
    const w = this.scale.width;
    const h = this.scale.height;
    const [cw, cd] = homeDef(this.homeId()).floor;
    const ppc = w / FLOOR_VIEW.viewCm;
    const fw = cw * ppc;
    this.worldW = Math.max(w, fw + 2 * FLOOR_VIEW.sideCm * ppc);
    const x = Math.round((this.worldW - fw) / 2);
    const bottom = h - FLOOR_VIEW.bottomCss * this.cssK;
    const tilt = FLOOR_VIEW.tilt;
    const fh = cd * ppc * tilt;
    return { x, y: Math.round(bottom - fh), ppc, tilt, w: fw, h: fh };
  }

  private contactSpot(size: number): Phaser.GameObjects.Ellipse {
    const w = size * CONTACT.width;
    return this.add.ellipse(0, 0, w, w * CONTACT.flat * this.fv.tilt * 2, CONTACT.color, CONTACT.alpha).setDepth(0.5);
  }

  private crabStart(): { x: number; y: number } {
    const [cw, cd] = homeDef(this.homeId()).floor;
    const want = this.visiting() ? { x: cw * 0.34, y: cd * 0.8 } : { x: cw / 2, y: cd * 0.62 };
    const at = nearestFree(this.obstacles(), CRAB_BODY, this.walkBounds(), want);
    return this.toScreen(at.x, at.y);
  }

  private crabDepth(): number {
    let depth = this.crab.y;
    if (!this.crab.visible) return depth;
    const at = this.floorCm(this.crab.x, this.crab.y);
    const cb = this.crab.getBounds();
    for (const d of this.drawn.values()) {
      const p = d.p;
      if (p.on.kind !== "floor" || d.obj.depth < depth) continue;
      if (!(p.mode === "lay" || p.y < at.y)) continue;
      const b = d.obj.getBounds();
      if (b.right < cb.x || b.x > cb.right || b.bottom < cb.y || b.y > cb.bottom) continue;
      depth = d.obj.depth + CRAB_OVER_STEP;
    }
    return depth;
  }


  private floorCm(px: number, py: number): FloorPoint {
    const f = this.fv;
    return { x: (px - f.x) / f.ppc, y: (py - f.y) / (f.ppc * f.tilt) };
  }

  private walkBounds(): FloorBounds {
    const [cw, cd] = homeDef(this.homeId()).floor;
    const half = (CRAB_CM * CRAB_LOOK) / 2;
    return { x0: half, x1: cw - half, y0: (half * 0.5) / this.fv.tilt, y1: cd };
  }

  private obstacles(): FloorObstacle[] {
    if (this.obstacleCache) return this.obstacleCache;
    const ppc = this.fv.ppc;
    this.obstacleCache = floorObstacles(this.layout().items, (p) => {
      const d = this.drawn.get(p.uid);
      return d ? (d.obj.getBounds().width * (d.box?.w ?? 1)) / ppc : undefined;
    });
    return this.obstacleCache;
  }

  private walkCrab(px: number, py: number, ignore?: ReadonlySet<string>, onDone?: () => void) {
    const path = floorPath(this.obstacles(), CRAB_BODY, this.walkBounds(), this.floorCm(this.crab.x, this.crab.y), this.floorCm(px, py), ignore);
    if (path.length === 0) {
      onDone?.();
      return;
    }
    this.crab.walkPath(path.map((q) => this.toScreen(q.x, q.y)), onDone);
  }

  private clampScroll(x: number): number {
    return Phaser.Math.Clamp(x, 0, Math.max(0, this.worldW - this.scale.width));
  }

  private followCamera(delta: number) {
    const cam = this.cameras.main;
    if (!this.followCrab || this.pan?.moved || useHomeEdit.getState().editing) return;
    const want = this.clampScroll(this.crab.x - this.scale.width / 2);
    const k = 1 - Math.pow(1 - CAMERA.follow, delta / (1000 / 60));
    cam.scrollX = Math.abs(want - cam.scrollX) < 0.5 ? want : cam.scrollX + (want - cam.scrollX) * k;
  }

  private edgeScroll(screenX: number, delta: number): number {
    const edge = CAMERA.edgeCss * this.cssK;
    const w = this.scale.width;
    const dir = screenX < edge ? -1 : screenX > w - edge ? 1 : 0;
    if (!dir) return 0;
    const cam = this.cameras.main;
    const before = cam.scrollX;
    cam.scrollX = this.clampScroll(before + (dir * CAMERA.edgeSpeed * delta) / 1000);
    return cam.scrollX - before;
  }

  private toScreen(cx: number, cy: number): { x: number; y: number } {
    const f = this.fv;
    return { x: f.x + cx * f.ppc, y: f.y + cy * f.ppc * f.tilt };
  }


  private drawBackdrop(bgKey: string) {
    const W = this.worldW;
    const h = this.scale.height;
    const key = this.art.key(bgKey);
    const bg = this.add.image(W / 2, 0, key).setOrigin(0.5, 0);
    const drop = BACKDROP[this.homeId()];
    const k = drop ? (drop.widthCm * this.fv.ppc) / bg.width : W / bg.width;
    const y = drop ? this.fv.y - drop.floorTop * bg.height * k : (h - bg.height * k) / 2;
    bg.setScale(k).setY(y);
    const src = this.textures.get(key).getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    if (y > 0) {
      const ckey = `${key}~ceiling`;
      const band = Math.max(2, Math.round(src.height * CEILING.band));
      if (!this.textures.exists(ckey)) {
        const c = document.createElement("canvas");
        c.width = src.width;
        c.height = 256;
        const g = c.getContext("2d")!;
        g.drawImage(src, 0, 0, src.width, band, 0, 0, src.width, c.height);
        const grad = g.createLinearGradient(0, 0, 0, c.height);
        grad.addColorStop(0, `rgba(40,24,14,${CEILING.dark})`);
        grad.addColorStop(1, "rgba(40,24,14,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, src.width, c.height);
        this.textures.addCanvas(ckey, c);
      }
      const reach = y + h * 0.5;
      this.add.image(W / 2, y + 1, ckey).setOrigin(0.5, 1).setDisplaySize(bg.width * k, reach + 1);
    }
    const bottom = y + bg.height * k;
    if (bottom < h) {
      const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      g.canvas.width = 1;
      g.canvas.height = 1;
      g.drawImage(src, src.width / 2, src.height - 2, 1, 1, 0, 0, 1, 1);
      const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
      this.add.rectangle(0, bottom, W, h - bottom + 4, Phaser.Display.Color.GetColor(r!, gg!, b!)).setOrigin(0, 0);
    }
  }

  private drawCave() {
    const w = this.worldW;
    const h = this.scale.height;
    const f = this.fv;
    const g = this.add.graphics().setDepth(0);
    g.fillStyle(CAVE.wallDark, 1).fillRect(0, 0, w, h);
    g.fillStyle(CAVE.wall, 1).fillEllipse(w / 2, f.y + f.h * 0.35, w * 1.25, f.h * 1.9 + f.y * 1.4);
    g.lineStyle(10, CAVE.wallLight, 0.45);
    for (let i = 1; i <= 4; i++) g.strokeEllipse(w / 2, f.y + f.h * 0.35, w * (1.25 - i * 0.07), f.h * 1.9 + f.y * 1.4 - i * 70);
    const ex = w / 2, ey = f.y - 70;
    g.fillStyle(CAVE.sky, 1).fillEllipse(ex, ey, 170, 110);
    g.fillStyle(CAVE.grass, 1);
    for (let i = -3; i <= 3; i++) g.fillTriangle(ex + i * 22 - 8, ey - 30, ex + i * 22 + 8, ey - 30, ex + i * 22 + (i % 2) * 6, ey - 62);
    g.lineStyle(6, CAVE.line, 1).strokeEllipse(ex, ey, 170, 110);
    g.fillStyle(CAVE.floorEdge, 1).fillEllipse(w / 2, f.y + f.h / 2, f.w * 1.12, f.h * 1.18);
    g.fillStyle(CAVE.floor, 1).fillEllipse(w / 2, f.y + f.h / 2, f.w * 1.04, f.h * 1.08);
    g.lineStyle(5, CAVE.root, 0.9);
    const rng = new Phaser.Math.RandomDataGenerator(["dune-burrow"]);
    for (let i = 0; i < 9; i++) {
      const rx = w * (0.12 + i * 0.095) + rng.between(-14, 14);
      let y = 0, x = rx;
      const len = rng.between(60, 170);
      for (let s = 0; s < 6; s++) {
        const nx = x + rng.between(-10, 10), ny = y + len / 6;
        g.lineBetween(x, y, nx, ny);
        x = nx;
        y = ny;
      }
    }
  }

  private slideForEditing() {
    const editing = useHomeEdit.getState().editing;
    const move = () => {
      if (!this.sys.isActive()) return;
      const shift = editing ? this.editShift() : 0;
      this.tweens.add({ targets: this.cameras.main, scrollY: shift, duration: EDIT_SLIDE_MS, ease: "Sine.easeInOut" });
    };
    if (!editing) return move();
    requestAnimationFrame(() => requestAnimationFrame(move));
  }

  private editShift(): number {
    const panel = document.querySelector(".home-editor");
    const canvas = this.game.canvas.getBoundingClientRect();
    if (!panel || canvas.height === 0) return 0;
    const toGame = this.scale.height / canvas.height;
    const panelTop = (panel.getBoundingClientRect().top - canvas.top) * toGame;
    const need = this.fv.y + this.fv.h + EDIT_MARGIN - panelTop;
    const limit = this.wallTop() - EDIT_TOP_CSS * toGame;
    return Math.round(Math.max(0, Math.min(need, limit)));
  }

  private setupControls() {
    const scheme = useGame.getState().settings.controls ?? "tap";
    this.joystick = null;

    if (scheme === "joystick") {
      this.joystick = new Joystick(this, (_x, y) => y > 200 && !useHomeEdit.getState().editing && !this.arriving);
      let down: { x: number; y: number; at: number } | null = null;
      this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
        down = useHomeEdit.getState().editing || this.arriving ? null : { x: p.x, y: p.y, at: this.time.now };
        if (down) this.beginCrabTouch(p);
      });
      this.input.on("pointerup", (p: Phaser.Input.Pointer) => {
        const d = down;
        down = null;
        const still = !!d && Math.hypot(p.x - d.x, p.y - d.y) <= CAMERA.panCss * this.cssK;
        if (this.finishCrabTouch(p, still, !!d && this.time.now - d.at <= 400)) return;
        if (!d || !still || this.time.now - d.at > 400) return;
        if (this.sleeping) return this.wake();
        const hit = this.decorAt(p.worldX, p.worldY);
        if (hit) this.tapItem(hit);
      });
      return;
    }

    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      if (useHomeEdit.getState().editing || this.arriving) return;
      if (this.sleeping) {
        this.wake();
        return;
      }
      this.pan = { id: p.id, x: p.x, scroll: this.cameras.main.scrollX, moved: false };
      this.beginCrabTouch(p);
    });
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      const pan = this.pan;
      if (!pan || p.id !== pan.id) return;
      if (!pan.moved && Math.abs(p.x - pan.x) > CAMERA.panCss * this.cssK) {
        pan.moved = true;
        this.followCrab = false;
        this.endCrabTouch();
      }
      if (pan.moved) this.cameras.main.scrollX = this.clampScroll(pan.scroll - (p.x - pan.x));
    });
    this.input.on("pointerup", (p: Phaser.Input.Pointer) => {
      const pan = this.pan;
      if (!pan || p.id !== pan.id) return;
      this.time.delayedCall(0, () => {
        if (this.pan === pan) this.pan = null;
      });
      if (pan.moved || useHomeEdit.getState().editing) {
        this.endCrabTouch();
        return;
      }
      if (this.finishCrabTouch(p, true, true)) return;
      if (this.merchant?.getBounds().contains(p.worldX, p.worldY)) return;
      const hit = this.decorAt(p.worldX, p.worldY);
      if (hit) {
        this.tapItem(hit);
        return;
      }
      this.followCrab = true;
      this.walkCrab(p.worldX, p.worldY);
    });
  }

  private crabHit(wx: number, wy: number): boolean {
    if (!this.crab.visible || this.sleeping) return false;
    const b = this.crab.getBounds(), k = CRAB_TOUCH.hit;
    return wx >= b.x + b.width * k.side && wx <= b.right - b.width * k.side && wy >= b.y + b.height * k.top && wy <= b.bottom - b.height * k.bottom;
  }

  private beginCrabTouch(p: Phaser.Input.Pointer) {
    this.endCrabTouch();
    if (!this.crabHit(p.worldX, p.worldY)) return;
    const touch = {
      id: p.id, x: p.x, y: p.y, held: false,
      timer: this.time.delayedCall(CRAB_TOUCH.holdMs, () => {
        if (this.crabTouch !== touch || Math.hypot(p.x - touch.x, p.y - touch.y) > CAMERA.panCss * this.cssK) return;
        touch.held = true;
        const name = pickClip(HOME_TOUCH.hold);
        if (name) this.crab.playClip(name);
      }),
    };
    this.crabTouch = touch;
  }

  private endCrabTouch() {
    this.crabTouch?.timer.remove();
    this.crabTouch = null;
  }

  private finishCrabTouch(p: Phaser.Input.Pointer, still: boolean, quick: boolean): boolean {
    const touch = this.crabTouch;
    if (!touch || touch.id !== p.id) return false;
    this.endCrabTouch();
    if (touch.held) return true;
    if (!still || !quick || this.crab.moving) return false;
    const name = pickClip(HOME_TOUCH.tap);
    if (name) this.crab.playClip(name);
    playCrabSound("tap_reaction");
    return true;
  }

  update(time: number, delta: number) {
    if (useCrabAnchor.getState().active) {
      const bounds = this.crab.getBounds();
      const point = worldToClient(this, bounds.centerX, bounds.top);
      const old = useCrabAnchor.getState();
      if (Math.abs(old.x - point.x) > 1 || Math.abs(old.y - point.y) > 1) useCrabAnchor.setState({ x: point.x, y: point.y });
    }
    this.crabSpot?.setPosition(this.crab.x, this.crab.y).setVisible(this.crab.visible);
    this.merchantCheck -= delta;
    if (this.merchantCheck <= 0) {
      this.merchantCheck = MERCHANT.checkMs;
      const { save, now } = useGame.getState();
      if (save && !this.visiting() && visitorNow(save, now).id !== this.merchantId) this.placeMerchant();
    }
    this.visitLayer?.update(time, delta);
    this.merchant?.setVisible(!useHomeEdit.getState().editing);
    this.merchantSpot?.setVisible(!!this.merchant?.visible);
    this.flames?.update(time, delta);
    this.itemAnims?.update(time, delta);
    this.publishLamps();
    this.crab.setDepth(this.crabDepth());
    this.followCamera(delta);
    this.scrollWhileDragging(delta);
    if (this.pendingTray) {
      const d = this.pendingTray;
      this.pendingTray = null;
      this.trayStep(d);
      this.drawOverlay();
    }
    if (this.pendingMove) {
      const m = this.pendingMove;
      this.pendingMove = null;
      this.moveTo(m.x, m.y);
    }
    this.publishRing();
    if (!this.joystick || this.arriving) return;
    const v = this.joystick.vector;
    if (this.sleeping && Math.hypot(v.x, v.y) > 0.2) this.wake();
    if (this.sleeping) return;
    const dist = (SPEED_CM * this.fv.ppc * delta) / 1000;
    if (v.x === 0 && v.y === 0) return;
    const from = this.floorCm(this.crab.x, this.crab.y);
    const to = this.floorCm(this.crab.x + v.x * dist, this.crab.y + v.y * dist);
    const at = slideStep(this.obstacles(), CRAB_BODY, this.walkBounds(), from, to);
    const c = this.toScreen(at.x, at.y);
    this.crab.step(c.x - this.crab.x, c.y - this.crab.y, time);
  }


  private visiting() {
    return useVisit.getState().guest;
  }

  private homeId(): string {
    const visit = this.visiting();
    if (visit) return visit.homeId;
    const save = useGame.getState().save;
    return save ? currentHomeId(save) : "dune_burrow";
  }

  private layout(): HomeLayout {
    const visit = this.visiting();
    if (visit) return visit.layout;
    const edit = useHomeEdit.getState();
    if (edit.editing && edit.draft) return layoutOf(edit.draft, this.homeId());
    const save = useGame.getState().save;
    return save ? layoutOf(save, this.homeId()) : { items: [] };
  }

  private wallTop(): number {
    return this.fv.y - homeDef(this.homeId()).wall_cm * this.fv.ppc;
  }

  private wallPoint(x: number, h: number): { x: number; y: number } {
    return { x: this.fv.x + x * this.fv.ppc, y: this.fv.y - h * this.fv.ppc };
  }

  private shelfPoint(s: ShelfDef, x: number, d: number): { x: number; y: number } {
    const f = this.fv;
    return { x: f.x + x * f.ppc, y: f.y - s.h * f.ppc + d * f.ppc * f.tilt };
  }

  private hostPoint(host: Drawn, u: number, v: number): { x: number; y: number } {
    const img = host.img;
    if (!(img instanceof Phaser.GameObjects.Image) || !host.box) return { x: host.obj.x, y: host.obj.y };
    const lx = frameU(host.box, u, host.p.flip) * img.width - img.displayOriginX;
    const ly = (host.box.y + v * host.box.h) * img.height - img.displayOriginY;
    const m = img.getWorldTransformMatrix();
    return { x: m.getX(lx, ly), y: m.getY(lx, ly) };
  }

  private surfaceOf(host: Drawn): { x: number; y: number; hw: number; hd: number; k: number } | null {
    const size = getItem(host.p.itemId).surface;
    if (!size || host.p.mode !== "stand" || host.p.angle !== 0) return null;
    const top = this.hostPoint(host, 0.5, getItem(host.p.itemId).surface_y ?? SURFACE_TOP);
    const f = this.fv;
    const k = scaleOf(host.p);
    return { x: top.x, y: top.y, hw: (size[0] / 2) * f.ppc * k, hd: (size[1] / 2) * f.ppc * f.tilt * k, k };
  }

  private anchorOf(on: Surface, x: number, y: number, drawn: Map<string, Drawn> = this.drawn): { x: number; y: number } | null {
    switch (on.kind) {
      case "floor":
        return this.toScreen(x, y);
      case "wall":
        return this.wallPoint(x, y);
      case "shelf": {
        const s = homeDef(this.homeId()).shelves[on.shelf];
        return s ? this.shelfPoint(s, x, y) : null;
      }
      case "item": {
        const host = drawn.get(on.uid);
        const top = host ? this.surfaceOf(host) : null;
        return top ? { x: top.x + x * this.fv.ppc * top.k, y: top.y + y * this.fv.ppc * this.fv.tilt * top.k } : null;
      }
      case "slot": {
        const host = drawn.get(on.uid);
        const slot = host ? slotsOf(getItem(host.p.itemId)).find((s) => s.id === on.slot) : undefined;
        return host && slot ? this.hostPoint(host, slot.x, slot.y) : null;
      }
    }
  }

  private depthOf(p: Pick<Placement, "on" | "z">): number {
    switch (p.on.kind) {
      case "wall":
        return DEPTH.wall + p.z * 0.001;
      case "shelf": {
        const s = homeDef(this.homeId()).shelves[p.on.shelf];
        return DEPTH.shelf - (s?.h ?? 0) * 0.01 + p.z * 0.0001;
      }
      case "floor":
        return this.toScreen(0, p.z).y;
      case "item": {
        const host = this.drawn.get(p.on.uid);
        return (host?.obj.depth ?? 0) + 0.002 + (p.z + 50) * 0.00001;
      }
      case "slot": {
        const host = this.drawn.get(p.on.uid);
        const slot = host ? slotsOf(getItem(host.p.itemId)).find((s) => s.id === (p.on as { slot: string }).slot) : undefined;
        return (host?.obj.depth ?? 0) + (slot?.front === false ? -0.001 : 0.001);
      }
    }
  }

  private publishLamps() {
    const spots: LightSpot[] = [];
    for (const { uid, img, light } of this.lit) {
      const d = this.drawn.get(uid);
      if (!img.scene || !img.visible || !d) continue;
      const fire = light.flame ? this.flamePoint(d, light.flame) : null;
      const m = d.obj.getWorldTransformMatrix();
      const wx = fire ? m.getX(fire.x, fire.y) : img.getWorldTransformMatrix().tx;
      const wy = fire ? m.getY(fire.x, fire.y) : img.getWorldTransformMatrix().ty;
      const p = worldToClient(this, wx, wy);
      const r = light.cm * this.fv.ppc * scaleOf(d.p) * p.k;
      spots.push({ x: p.x, y: p.y, r, color: light.color, power: light.power * d.obj.alpha, flicker: light.kind === "flame" ? light.flicker : 0 });
    }
    publishLights("home", spots);
  }

  private flamePoint(d: Drawn, flame: { at: [number, number] }): { x: number; y: number } | null {
    if (!(d.img instanceof Phaser.GameObjects.Image) || !d.box) return null;
    return HomeFlames.hostPoint(d.img, frameU(d.box, flame.at[0], d.p.flip), d.box.y + flame.at[1] * d.box.h);
  }

  private framesLoading = new Set<string>();

  private framePhoto(d: Drawn) {
    const area = getItem(d.p.itemId).photo_area;
    const img = d.img;
    if (!area || area.length !== 4 || !d.box || !(img instanceof Phaser.GameObjects.Image) || !d.p.photo) return;
    const owner = this.visiting()?.host.uuid ?? myUuid();
    const key = `fphoto_${owner}_${d.p.photo}_${img.texture.key}_${d.p.flip ? 1 : 0}`;
    if (this.textures.exists(key)) {
      const ph = this.add.image(0, 0, key).setOrigin(img.originX, img.originY).setScale(img.scaleX, img.scaleY).setFlipX(img.flipX).setAngle(img.angle);
      d.obj.addAt(ph, 0);
      return;
    }
    if (this.framesLoading.has(key)) return;
    this.framesLoading.add(key);
    const src = img.texture.getSourceImage() as HTMLImageElement | HTMLCanvasElement;
    const W = src.width;
    const H = src.height;
    const box = d.box;
    const flip = d.p.flip;
    const pt = (q: [number, number]) => {
      const u = (box.x + q[0] * box.w) * W;
      return { x: flip ? W - u : u, y: (box.y + q[1] * box.h) * H };
    };
    let [p0, p1, , p3] = area.map((q) => pt(q as [number, number]));
    if (flip) [p0, p1] = [p1!, p0!];
    void loadPhoto(owner, d.p.photo)
      .then(
        (url) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const pic = new Image();
            pic.onload = () => resolve(pic);
            pic.onerror = reject;
            pic.src = url;
          }),
      )
      .then((pic) => {
        if (!this.sys.isActive() || this.textures.exists(key)) return;
        const c = document.createElement("canvas");
        c.width = W;
        c.height = H;
        const g = c.getContext("2d")!;
        const mid = { x: (p1!.x + p3!.x) / 2, y: (p1!.y + p3!.y) / 2 };
        const grow = (q: { x: number; y: number }) => ({ x: mid.x + (q.x - mid.x) * (1 + FRAME_PHOTO.bleed), y: mid.y + (q.y - mid.y) * (1 + FRAME_PHOTO.bleed) });
        const [a0, a1, a3] = [grow(p0!), grow(p1!), grow(p3!)];
        const ww = Math.hypot(a1.x - a0.x, a1.y - a0.y);
        const wh = Math.hypot(a3.x - a0.x, a3.y - a0.y);
        const ratio = ww / Math.max(1, wh);
        let sw = pic.naturalWidth;
        let sh = pic.naturalHeight;
        if (sw / sh > ratio) sw = sh * ratio;
        else sh = sw / ratio;
        const sx = (pic.naturalWidth - sw) / 2;
        const sy = (pic.naturalHeight - sh) / 2;
        g.setTransform((a1.x - a0.x) / sw, (a1.y - a0.y) / sw, (a3.x - a0.x) / sh, (a3.y - a0.y) / sh, a0.x, a0.y);
        if (flip) {
          g.translate(sw, 0);
          g.scale(-1, 1);
        }
        g.drawImage(pic, sx, sy, sw, sh, 0, 0, sw, sh);
        this.textures.addCanvas(key, c);
        this.redrawDecor();
        this.drawOverlay();
      })
      .catch(() => undefined)
      .finally(() => this.framesLoading.delete(key));
  }


  private sleepObjs: { img: Phaser.GameObjects.Image | null; timer: Phaser.Time.TimerEvent } | null = null;

  private get sleeping(): boolean {
    return this.sleepObjs !== null;
  }

  private tapItem(p: Placement) {
    const it = getItem(p.itemId);
    const d = this.drawn.get(p.uid);
    if (it.material) materialTap(it.material, it.cm * scaleOf(p));
    this.itemAnims?.poke(p.uid);
    if (d) {
      const k = scaleOf(p);
      const sx = k;
      const sy = p.mode === "lay" ? k * this.fv.tilt : k;
      this.tweens.killTweensOf(d.obj);
      d.obj.setScale(sx, sy);
      this.tweens.add({ targets: d.obj, scaleX: sx * TAP.stretch, scaleY: sy * TAP.squash, duration: TAP.ms, yoyo: true, ease: "Sine.easeOut", onComplete: () => d.obj.setScale(sx, sy) });
    }
    const guest = !!this.visiting();
    const actions: ItemAction[] = (it.interact ?? []).filter((a) => !guest || a !== "sleep");
    if (it.light && !guest) actions.push(isLit(p) ? "light_off" : "light_on");
    if (actions.length === 0) return;
    if (actions.length === 1 && (actions[0] === "light_on" || actions[0] === "light_off")) return runItemAction(p.uid, actions[0]);
    const b = d?.obj.getBounds();
    const at = b ? worldToClient(this, b.centerX, b.y) : worldToClient(this, 0, 0);
    useHomeTap.setState({ bubble: { uid: p.uid, itemId: p.itemId, x: at.x, y: at.y, actions } });
  }

  private onRequest(kind: "feed" | "sleep", uid: string) {
    if (kind === "feed") {
      this.crab.playGesture("reach", 900);
      this.itemAnims?.feed(uid);
      this.itemAnims?.hungry(uid, false);
      return;
    }
    this.sleepOn(uid);
  }

  private sleepOn(uid: string) {
    const d = this.drawn.get(uid);
    if (!d || this.arriving) return;
    this.wake();
    const b = d.obj.getBounds();
    this.followCrab = true;
    this.walkCrab(b.centerX, b.bottom, new Set([uid]), () => {
      if (!this.drawn.has(uid) || useHomeEdit.getState().editing) return;
      this.crab.setVisible(false);
      const size = CRAB_CM * CRAB_LOOK * this.fv.ppc * SLEEP.size;
      let img: Phaser.GameObjects.Image | null = null;
      if (this.art.has("crab_sleep")) {
        img = this.add.image(b.centerX, b.y + b.height * SLEEP.at, this.art.key("crab_sleep")).setDepth(d.obj.depth + 0.001);
        img.setScale(size / img.width);
      }
      const zzz = () => {
        if (!this.art.has("fx_zzz")) return;
        const z = this.add.image(b.centerX + size * 0.3, b.y + b.height * SLEEP.at - size * 0.4, this.art.key("fx_zzz")).setDepth(d.obj.depth + 0.002);
        const k = (SLEEP.zzzCm * this.fv.ppc) / z.width;
        z.setScale(k * 0.6).setAlpha(0);
        this.tweens.add({ targets: z, y: z.y - SLEEP.zzzRise * this.fv.ppc, x: z.x + SLEEP.zzzRise * this.fv.ppc * 0.3, scale: k, alpha: { from: 0.9, to: 0 }, duration: SLEEP.zzzMs, ease: "Sine.easeOut", onComplete: () => z.destroy() });
      };
      zzz();
      this.sleepObjs = { img, timer: this.time.addEvent({ delay: SLEEP.zzzEvery, loop: true, callback: zzz }) };
      useHomeTap.setState({ sleeping: true });
    });
  }

  private wake() {
    const s = this.sleepObjs;
    if (!s) return;
    this.sleepObjs = null;
    s.timer.remove();
    s.img?.destroy();
    this.crab.setVisible(true);
    useHomeTap.setState({ sleeping: false });
  }


  private redrawDecor() {
    if (!this.overlay?.scene) return;
    for (const d of this.drawn.values()) d.obj.destroy();
    this.drawn.clear();
    this.obstacleCache = null;
    const layout = this.layout();
    let todo = [...layout.items];
    for (let pass = 0; pass < 8 && todo.length > 0; pass++) {
      const later: Placement[] = [];
      for (const p of todo) {
        const host = hostUid(p);
        if (host && !this.drawn.has(host)) {
          later.push(p);
          continue;
        }
        const obj = this.makeDecor(p.itemId, p, p.traits);
        if (obj) this.drawn.set(p.uid, { ...obj, p });
      }
      todo = later;
    }
    this.lit = [];
    const fires: FlameHost[] = [];
    const off = new Set<string>();
    for (const p of layout.items) {
      const light = itemLight(p.itemId, p.traits);
      const d = this.drawn.get(p.uid);
      if (!light || !d || !(d.img instanceof Phaser.GameObjects.Image)) continue;
      if (!isLit(p)) {
        off.add(p.uid);
        continue;
      }
      this.lit.push({ uid: p.uid, img: d.img, light });
      const at = light.kind === "flame" && light.flame ? this.flamePoint(d, light.flame) : null;
      if (at && light.flame) fires.push({ uid: p.uid, obj: d.obj, x: at.x, y: at.y, h: HomeFlames.height(light.flame, this.fv.ppc) });
    }
    this.flames?.sync(fires, off);
    const hosts: AnimHost[] = [];
    for (const [uid, d] of this.drawn) {
      const def = getItem(d.p.itemId).anim;
      if (!def || !d.box || !(d.img instanceof Phaser.GameObjects.Image) || !this.animated(d.p.itemId, d.p.traits)) continue;
      hosts.push({ uid, obj: d.obj, img: d.img, box: d.box, flip: d.p.flip, def, material: getItem(d.p.itemId).material, ppc: this.fv.ppc });
    }
    this.itemAnims?.sync(hosts);
    for (const d of this.drawn.values()) if (d.p.photo) this.framePhoto(d);
    for (const h of hosts) if ((getItem(this.drawn.get(h.uid)!.p.itemId).interact ?? []).includes("feed")) this.itemAnims?.hungry(h.uid, useHomeFun.getState().hungry(h.uid));
    const ge = this.gesture;
    const moving = ge?.kind === "move" ? new Set([ge.uid, ...dependents(layout, ge.uid).map((p) => p.uid)]) : null;
    for (const [uid, d] of this.drawn) d.obj.setAlpha(moving?.has(uid) ? DRAG_ALPHA : 1);
    if (ge?.kind === "rotate") this.turnLive(ge.uid, ge.angle, ge.scale);
    else {
      const live = useHomeEdit.getState().liveScale;
      const cur = live ? placedByUid(layout, live.uid) : undefined;
      if (live && cur) this.turnLive(live.uid, cur.angle, live.scale);
    }
  }

  private animated(itemId: string, traits?: ItemTraits | null): boolean {
    const def = getItem(itemId).anim;
    if (traits?.parts?.length && partsAt(itemId) && this.art.has(`item_${itemId}_base`)) return false;
    return !!def && !!this.itemAnims && itemAnimsOn(useGame.getState().settings) && this.art.has(`item_${itemId}_anim`) && this.itemAnims.canAnimate(def);
  }

  private itemImage(itemId: string, mode: PlaceMode, traits?: ItemTraits | null): { img: Phaser.GameObjects.Image | Phaser.GameObjects.Graphics; box: OpaqueBox | null } {
    const cm = getItem(itemId).cm * traitScale(traits ?? undefined);
    const target = cm * this.fv.ppc;
    if (this.art.hasItem(itemId)) {
      const lay = `item_${itemId}_lay`;
      const anim = this.animated(itemId, traits);
      const name = anim ? `item_${itemId}_anim` : mode === "lay" && this.art.has(lay) ? lay : itemArtName(this.art, itemId, traits);
      const tex = traitTexture(this, this.art.key(name), itemId, traits, this.art);
      const img = this.add.image(0, 0, tex);
      const box = opaqueBox(this, anim && this.art.has(`item_${itemId}`) ? this.art.key(`item_${itemId}`) : tex);
      img.setScale(target / Math.max(box.w * img.width, box.h * img.height));
      return { img, box };
    }
    const color = Phaser.Display.Color.HexStringToColor(itemsData.rarities[getItem(itemId).rarity].color).color;
    const s = Math.max(10, target);
    const top = mode === "stand" ? -s : mode === "hang" ? 0 : -s / 2;
    const img = this.add.graphics().fillStyle(color, 1).lineStyle(3, Colors.outline, 1).fillRoundedRect(-s / 2, top, s, s, s * 0.2).strokeRoundedRect(-s / 2, top, s, s, s * 0.2);
    return { img, box: null };
  }

  private makeDecor(itemId: string, pose: Pose, traits?: ItemTraits | null, drawn: Map<string, Drawn> = this.drawn): Omit<Drawn, "p"> | null {
    const at = this.anchorOf(pose.on, pose.x, pose.y, drawn);
    if (!at) return null;
    const { img, box } = this.itemImage(itemId, pose.mode, traits);
    const obj = this.add.container(at.x, at.y, [img]);
    const d = { obj, img, box };
    this.applyPose(d, pose, at);
    return d;
  }

  private applyPose(d: Omit<Drawn, "p">, pose: Pose, at: { x: number; y: number }) {
    d.obj.setPosition(at.x, at.y);
    const k = pose.scale ?? 1;
    if (d.img instanceof Phaser.GameObjects.Image) {
      d.img.setFlipX(pose.flip);
      if (d.box) {
        const o = originOf(d.box, pose);
        d.img.setOrigin(o.x, o.y);
      }
    }
    if (d.img instanceof Phaser.GameObjects.Image) d.img.setPosition(0, 0);
    if (pose.mode === "lay") {
      d.obj.setScale(k, k * this.fv.tilt).setAngle(0);
      d.img.setAngle(pose.angle);
    } else if (pose.mode === "stand" && pose.angle !== 0 && d.box && d.img instanceof Phaser.GameObjects.Image) {
      d.obj.setScale(k).setAngle(0);
      d.img.setPosition(0, -(d.img.displayHeight * d.box.h) / 2).setAngle(pose.angle);
    } else if (pose.mode === "hang" && d.box && d.img instanceof Phaser.GameObjects.Image) {
      d.obj.setScale(k).setAngle(0);
      d.img.setPosition(0, (d.img.displayHeight * d.box.h) / 2).setAngle(pose.angle);
    } else {
      d.obj.setScale(k).setAngle(pose.mode === "part" ? 0 : pose.angle);
      d.img.setAngle(0);
    }
    d.obj.setDepth(pose.z === undefined ? 99999 : this.depthOf({ on: pose.on, z: pose.z }));
  }

  private turnLive(uid: string, angle: number, scale: number) {
    const d = this.drawn.get(uid);
    if (!d) return;
    const y = d.p.mode === "hang" ? hangClampY(d.p, d.p.y, this.wallCm(), { angle, scale }) : d.p.y;
    const at = this.anchorOf(d.p.on, d.p.x, y);
    if (at) this.applyPose(d, { ...d.p, y, angle, scale }, at);
  }

  private extents = new Map<string, HangExtent>();

  private hangExtent(itemId: string, traits: ItemTraits | undefined): HangExtent | null {
    const key = `${itemId}#${traitsKey(traits)}`;
    const known = this.extents.get(key);
    if (known) return known;
    const { img, box } = this.itemImage(itemId, "hang", traits);
    const cm = getItem(itemId).cm * traitScale(traits);
    const e = box && img instanceof Phaser.GameObjects.Image ? { w: (img.displayWidth * box.w) / this.fv.ppc, h: (img.displayHeight * box.h) / this.fv.ppc } : { w: cm, h: cm };
    img.destroy();
    this.extents.set(key, e);
    return e;
  }

  private ringOf(uid: string): { x: number; y: number; r: number; flat: number; p: Placement } | null {
    const d = this.drawn.get(uid);
    if (!d || d.p.mode === "part" || isFixed(d.p.itemId)) return null;
    if (dependents(this.layout(), uid).length > 0) return null;
    const ge = this.gesture;
    if (ge?.kind === "rotate" && ge.uid === uid) return { x: ge.cx, y: ge.cy, r: ge.r0, flat: ge.flat, p: d.p };
    const live = useHomeEdit.getState().liveScale;
    const k = live?.uid === uid ? live.scale : scaleOf(d.p);
    const half = d.img instanceof Phaser.GameObjects.Image ? (Math.hypot(d.img.displayWidth, d.img.displayHeight) / 2) * k : RING.minR;
    if (d.p.mode === "lay") return { x: d.obj.x, y: d.obj.y, r: Math.max(RING.minR, half + RING.pad), flat: this.fv.tilt, p: d.p };
    if (d.p.mode === "hang" && d.box && d.img instanceof Phaser.GameObjects.Image) {
      return { x: d.obj.x + d.img.x * d.obj.scaleX, y: d.obj.y + d.img.y * d.obj.scaleY, r: Math.max(RING.minR, half + RING.pad * 0.5), flat: 1, p: d.p };
    }
    const b = d.obj.getBounds();
    return { x: b.centerX, y: b.centerY, r: Math.max(RING.minR, half + RING.pad * 0.5), flat: 1, p: d.p };
  }

  private ringAngle(ring: { x: number; y: number; flat: number }, px: number, py: number): number {
    return (Math.atan2(px - ring.x, -(py - ring.y) / ring.flat) * 180) / Math.PI;
  }

  private knobOf(ring: { x: number; y: number; r: number; flat: number; p: Placement }, angle: number): { x: number; y: number } {
    const a = (angle * Math.PI) / 180;
    return { x: ring.x + Math.sin(a) * ring.r, y: ring.y - Math.cos(a) * ring.r * ring.flat };
  }

  private grabsRing(ring: { x: number; y: number; r: number; flat: number; p: Placement }, sel: Placement, px: number, py: number): boolean {
    const knob = this.knobOf(ring, sel.angle);
    if (Math.hypot(px - knob.x, py - knob.y) <= RING.knob + RING.grab * 0.6) return true;
    if (!this.onRing(ring, px, py)) return false;
    const hit = this.decorAt(px, py);
    return !hit || hit.uid === sel.uid;
  }

  private onRing(ring: { x: number; y: number; r: number; flat: number }, px: number, py: number): boolean {
    const d = Math.hypot(px - ring.x, (py - ring.y) / ring.flat);
    return Math.abs(d - ring.r) <= RING.grab;
  }

  private publishRing() {
    const { editing, selected } = useHomeEdit.getState();
    const ring = editing && selected && this.gesture?.kind !== "move" ? this.ringOf(selected) : null;
    const d = selected ? this.drawn.get(selected) : undefined;
    let next: HomeRing | null = null;
    if (ring || (editing && d)) {
      const cx = ring?.x ?? d!.obj.x;
      const cy = ring?.y ?? d!.obj.y;
      const c = worldToClient(this, cx, cy);
      next = { x: Math.round(c.x), y: Math.round(c.y), r: Math.round((ring?.r ?? RING.minR) * c.k) };
    }
    const cur = useHomeEdit.getState().ring;
    if (cur === next || (cur && next && cur.x === next.x && cur.y === next.y && cur.r === next.r)) return;
    useHomeEdit.setState({ ring: next });
  }


  private handItem(): { itemId: string; uid?: string } | null {
    const ge = this.gesture;
    if (ge && (ge.kind === "place" || ge.kind === "move" || ge.kind === "rotate")) return { itemId: ge.itemId, uid: ge.kind === "place" ? undefined : ge.uid };
    const { picked, selected } = useHomeEdit.getState();
    if (picked) return { itemId: picked };
    const sel = selected ? placedByUid(this.layout(), selected) : undefined;
    return sel ? { itemId: sel.itemId, uid: sel.uid } : null;
  }

  private wallCm(): number {
    return homeDef(this.homeId()).wall_cm;
  }

  private edgeContact(): EdgeContact {
    const none: EdgeContact = { active: false, floor: false, top: false, left: false, right: false, back: false, front: false };
    const ge = this.gesture;
    const { selected, liveScale } = useHomeEdit.getState();
    const wall = this.wallCm();
    if (ge?.kind === "place" || ge?.kind === "move") {
      const t = ge.target;
      if (t?.on.kind === "floor") {
        const width = homeDef(this.homeId()).floor[0];
        const depth = placeDepth(this.homeId());
        return { ...none, active: true, left: t.x <= EDGE_TOUCH, right: t.x >= width - EDGE_TOUCH, back: t.y <= EDGE_TOUCH, front: t.y >= depth - EDGE_TOUCH };
      }
      if (!t || t.mode !== "hang") return none;
      const traits = (ge.kind === "move" ? this.drawn.get(ge.uid)?.p.traits : ge.traits) ?? undefined;
      return { ...none, active: true, ...hangContact({ itemId: ge.itemId, angle: t.angle, traits }, t.y, wall, { scale: t.scale ?? 1 }, EDGE_TOUCH) };
    }
    if (!ge && !liveScale) return none;
    const uid = ge?.kind === "rotate" || ge?.kind === "pinch" ? ge.uid : (liveScale?.uid ?? selected);
    const d = uid ? this.drawn.get(uid) : undefined;
    if (!d || d.p.mode !== "hang") return none;
    const angle = ge?.kind === "rotate" ? ge.angle : d.p.angle;
    const scale = liveScale?.uid === uid ? liveScale.scale : ge?.kind === "rotate" ? ge.scale : scaleOf(d.p);
    return { ...none, active: true, ...hangContact(d.p, d.p.y, wall, { angle, scale }, EDGE_TOUCH) };
  }

  private edgeKey = "";

  private publishEdges(lines: EdgeLine[]) {
    const key = JSON.stringify(lines);
    if (key === this.edgeKey) return;
    this.edgeKey = key;
    useEdgeLines.getState().set(lines);
  }

  private edgeHit: boolean | null = null;

  private drawOverlay() {
    const g = this.overlay;
    if (!g?.scene) return;
    g.clear();
    const { editing, selected } = useHomeEdit.getState();
    if (!editing) {
      this.dropGhost();
      this.publishEdges([]);
      return;
    }
    const f = this.fv;
    const home = homeDef(this.homeId());
    const layout = this.layout();
    const hand = this.handItem();
    const item = hand ? homeItem(hand.itemId) : null;
    const ge = this.gesture;
    const target = ge && (ge.kind === "place" || ge.kind === "move") ? ge.target : null;

    const dash = 18;
    const edge = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      for (let s = 0; s < len; s += dash * 2) {
        const a = s / len;
        const b = Math.min(1, (s + dash) / len);
        g.lineBetween(x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b);
      }
    };
    const rect = (x0: number, y0: number, x1: number, y1: number) => {
      edge(x0, y0, x1, y0);
      edge(x1, y0, x1, y1);
      edge(x1, y1, x0, y1);
      edge(x0, y1, x0, y0);
    };
    const floorOk = !item || floorMode(item) !== null;
    const hangOk = !!item && allowsMode(item, "hang");
    if (useGame.getState().settings.homeGrid) this.drawGrid(g);
    g.lineStyle(3, GRID_COLOR, floorOk ? 0.7 : 0.25);
    rect(f.x, f.y, f.x + f.w, f.y + placeDepth(this.homeId()) * f.ppc * f.tilt);
    if (hangOk) {
      g.lineStyle(3, GRID_COLOR, 0.55);
      rect(f.x, this.wallTop(), f.x + f.w, f.y);
    }
    const contact = this.edgeContact();
    const lines: EdgeLine[] = [];
    const line = (x0: number, y0: number, x1: number, y1: number) => {
      const a = worldToClient(this, x0, y0);
      const b = worldToClient(this, x1, y1);
      lines.push({ x0: Math.round(a.x), y0: Math.round(a.y), x1: Math.round(b.x), y1: Math.round(b.y) });
    };
    if (contact.floor) line(f.x, f.y, f.x + f.w, f.y);
    if (contact.top) line(f.x, this.wallTop(), f.x + f.w, this.wallTop());
    const frontY = f.y + placeDepth(this.homeId()) * f.ppc * f.tilt;
    if (contact.left) line(f.x, f.y, f.x, frontY);
    if (contact.right) line(f.x + f.w, f.y, f.x + f.w, frontY);
    if (contact.back) line(f.x, f.y, f.x + f.w, f.y);
    if (contact.front) line(f.x, frontY, f.x + f.w, frontY);
    this.publishEdges(lines);
    const hit = contact.floor || contact.top || contact.left || contact.right || contact.back || contact.front;
    if (!contact.active) this.edgeHit = null;
    else {
      if (this.edgeHit === false && hit) edgeTick();
      this.edgeHit = hit;
    }
    if (item && floorOk) {
      home.shelves.forEach((s, i) => {
        const on = target?.on.kind === "shelf" && target.on.shelf === i;
        const a = this.shelfPoint(s, s.x0, s.depth);
        const b = this.shelfPoint(s, s.x1, s.depth);
        g.lineStyle(on ? 6 : 4, on ? OK_COLOR : GRID_COLOR, on ? 0.9 : 0.6).lineBetween(a.x, a.y, b.x, b.y);
      });
      for (const d of this.drawn.values()) {
        if (hand?.uid && (d.p.uid === hand.uid || dependents(layout, hand.uid).some((q) => q.uid === d.p.uid))) continue;
        const top = this.surfaceOf(d);
        if (!top) continue;
        const on = target?.on.kind === "item" && target.on.uid === d.p.uid;
        g.lineStyle(on ? 5 : 3, on ? OK_COLOR : GRID_COLOR, on ? 0.9 : 0.6).strokeEllipse(top.x, top.y, top.hw * 2, top.hd * 2);
      }
    }
    if (item && allowsMode(item, "part")) {
      for (const free of freeSlots(layout, item.id, hand?.uid)) {
        const host = this.drawn.get(free.uid);
        if (!host) continue;
        const pt = this.hostPoint(host, free.slot.x, free.slot.y);
        const on = target?.on.kind === "slot" && target.on.uid === free.uid && target.on.slot === free.slot.id;
        g.lineStyle(3, on ? OK_COLOR : GRID_COLOR, 0.9).strokeCircle(pt.x, pt.y, on ? 14 : 10);
      }
    }

    const d = selected ? this.drawn.get(selected) : undefined;
    const ring = d && ge?.kind !== "move" ? this.ringOf(d.p.uid) : null;
    if (ring) {
      const angle = ge?.kind === "rotate" ? ge.angle : ring.p.angle;
      const ry = ring.r * ring.flat;
      g.lineStyle(RING.width + 4, Colors.outline, 0.35).strokeEllipse(ring.x, ring.y, ring.r * 2, ry * 2);
      g.lineStyle(RING.width, SELECT_COLOR, 1).strokeEllipse(ring.x, ring.y, ring.r * 2, ry * 2);
      const { x: kx, y: ky } = this.knobOf(ring, angle);
      g.lineStyle(3, Colors.outline, 1).fillStyle(SELECT_COLOR, 1).fillCircle(kx, ky, RING.knob).strokeCircle(kx, ky, RING.knob);
      g.lineStyle(3, Colors.outline, 1).beginPath().arc(kx, ky, RING.knob * 0.55, -2.4, 0.9).strokePath();
    } else if (d && ge?.kind !== "move") {
      const r = d.obj.getBounds();
      g.lineStyle(5, SELECT_COLOR, 1).strokeRoundedRect(r.x - 6, r.y - 6, r.width + 12, r.height + 12, 10);
    }

    const { marked, multi } = useHomeEdit.getState();
    const box = (uid: string) => this.drawn.get(uid)?.obj.getBounds();
    if (multi) {
      for (const uid of marked) {
        const b = box(uid);
        if (!b) continue;
        const r = 13 * this.cssK;
        g.lineStyle(3, Colors.outline, 1).fillStyle(OK_COLOR, 1).fillCircle(b.right - r * 0.4, b.y + r * 0.4, r).strokeCircle(b.right - r * 0.4, b.y + r * 0.4, r);
        g.lineStyle(4, Colors.outline, 1).beginPath();
        g.moveTo(b.right - r * 0.95, b.y + r * 0.4).lineTo(b.right - r * 0.55, b.y + r * 0.8).lineTo(b.right + r * 0.15, b.y - r * 0.1).strokePath();
      }
    } else {
      const root = d ? this.rootOf(layout, d.p) : null;
      if (root?.group && ge?.kind !== "group") {
        g.lineStyle(3, SELECT_COLOR, 0.7);
        for (const q of groupMembers(layout, root.group)) {
          const b = box(q.uid);
          if (b) rect(b.x - 4, b.y - 4, b.right + 4, b.bottom + 4);
        }
      }
    }

    if (ge && (ge.kind === "place" || ge.kind === "move") && ge.target) {
      const ok = canPlaceDecor(this.homeId(), layout, ge.itemId, ge.target, ge.kind === "move" ? ge.uid : undefined);
      const traits = ge.kind === "place" ? ge.traits : placedByUid(layout, ge.uid)?.traits;
      this.showGhost(ge.itemId, traits, ge.target, ok);
    } else this.dropGhost();
  }

  private drawGrid(g: Phaser.GameObjects.Graphics) {
    const f = this.fv;
    const home = homeDef(this.homeId());
    const step = progressionData.home_edit.grid_cm;
    const top = this.wallTop();
    const depth = placeDepth(this.homeId());
    g.lineStyle(GRID_LINES.width, GRID_LINES.color, GRID_LINES.alpha);
    for (let x = 0; x <= home.floor[0] + 1e-6; x += step) {
      const sx = f.x + x * f.ppc;
      g.lineBetween(sx, top, sx, f.y + depth * f.ppc * f.tilt);
    }
    for (let y = step; y <= depth + 1e-6; y += step) g.lineBetween(f.x, f.y + y * f.ppc * f.tilt, f.x + f.w, f.y + y * f.ppc * f.tilt);
    for (let h = step; h <= home.wall_cm + 1e-6; h += step) g.lineBetween(f.x, f.y - h * f.ppc, f.x + f.w, f.y - h * f.ppc);
  }

  private showGhost(itemId: string, traits: ItemTraits | null | undefined, target: DecorTarget, ok: boolean) {
    const key = `${itemId}|${target.mode}|${traitsKey(traits ?? undefined)}`;
    const at = this.anchorOf(target.on, target.x, target.y);
    if (!at) return this.dropGhost();
    if (!this.ghost || this.ghost.key !== key) {
      this.dropGhost();
      const made = this.makeDecor(itemId, { ...target, z: undefined }, traits);
      if (!made) return;
      this.ghost = { key, ...made };
      this.ghost.obj.setAlpha(GHOST_ALPHA);
    }
    this.applyPose(this.ghost, { ...target, z: undefined }, at);
    if (this.ghost.img instanceof Phaser.GameObjects.Image) {
      if (ok) this.ghost.img.clearTint();
      else this.ghost.img.setTint(BAD_COLOR);
    }
  }

  private dropGhost() {
    this.ghost?.obj.destroy();
    this.ghost = null;
  }


  private setupEditing() {
    if (!this.input.pointer2) this.input.addPointer(1);
    this.input.on("pointerdown", this.onEditDown, this);
    this.input.on("pointermove", this.onEditMove, this);
    this.input.on("pointerup", this.onEditUp, this);
    this.input.on("pointerupoutside", this.onEditCancel, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.off("pointerdown", this.onEditDown, this);
      this.input.off("pointermove", this.onEditMove, this);
      this.input.off("pointerup", this.onEditUp, this);
      this.input.off("pointerupoutside", this.onEditCancel, this);
    });
  }

  private decorAt(px: number, py: number): Placement | null {
    let best: Drawn | null = null;
    for (const d of this.drawn.values()) {
      const r = d.obj.getBounds();
      const pad = Math.max(0, TOUCH_PAD - Math.min(r.width, r.height) / 2);
      if (px >= r.x - pad && px <= r.right + pad && py >= r.y - pad && py <= r.bottom + pad && (!best || d.obj.depth >= best.obj.depth)) best = d;
    }
    return best?.p ?? null;
  }

  private insideRoom(px: number, py: number): boolean {
    const f = this.fv;
    return px >= f.x && px <= f.x + f.w && py >= this.wallTop() && py <= f.y + f.h;
  }

  private onEditDown(p: Phaser.Input.Pointer) {
    const edit = useHomeEdit.getState();
    if (!edit.editing || edit.saving || edit.presetBook !== null) return;
    const layout = this.layout();
    const other = this.otherFinger(p);
    if (other) {
      this.startPinch(p, other);
      return;
    }
    if (edit.placingPreset) {
      this.gesture = { kind: "preset", presetId: edit.placingPreset };
      this.moveTo(p.worldX, p.worldY);
      return;
    }
    if (edit.multi) {
      const hit = this.decorAt(p.worldX, p.worldY);
      if (hit) {
        edit.toggleMark(this.rootOf(layout, hit).uid);
        this.gesture = null;
      } else this.gesture = { kind: "pan", x: p.x, scroll: this.cameras.main.scrollX, moved: false };
      return;
    }
    const sel = edit.selected ? placedByUid(layout, edit.selected) : undefined;
    const ring = sel ? this.ringOf(sel.uid) : null;
    if (edit.picked) {
      this.gesture = { kind: "place", itemId: edit.picked, traits: edit.pickedTraits, target: null };
    } else if (sel && ring && this.grabsRing(ring, sel, p.worldX, p.worldY)) {
      const from = this.ringAngle(ring, p.worldX, p.worldY);
      this.gesture = {
        kind: "rotate", uid: sel.uid, itemId: sel.itemId, base: sel.angle, from, angle: sel.angle,
        scale: scaleOf(sel), cx: ring.x, cy: ring.y, r0: ring.r, flat: ring.flat,
      };
      this.drawOverlay();
      return;
    } else {
      const hit = this.decorAt(p.worldX, p.worldY);
      const root = hit ? this.rootOf(layout, hit) : null;
      if (hit && root?.group) {
        edit.select(hit.uid);
        const uids = groupMembers(layout, root.group).map((q) => q.uid);
        const moving = [...uids, ...uids.flatMap((u) => dependents(layout, u).map((q) => q.uid))];
        this.gesture = { kind: "group", uids, moving, sx: p.worldX, sy: p.worldY, dx: 0, dd: 0, dh: 0, ok: true };
        this.drawOverlay();
        return;
      } else if (hit) {
        edit.select(hit.uid);
        this.gesture = { kind: "move", uid: hit.uid, itemId: hit.itemId, grab: this.grabOffset(hit.uid, p), target: null };
      } else {
        if (edit.selected) edit.select(null);
        this.gesture = { kind: "pan", x: p.x, scroll: this.cameras.main.scrollX, moved: false };
        return;
      }
    }
    this.redrawDecor();
    this.moveTo(p.worldX, p.worldY);
  }

  private otherFinger(p: Phaser.Input.Pointer): Phaser.Input.Pointer | null {
    return [this.input.pointer1, this.input.pointer2].find((q) => q && q !== p && q.isDown) ?? null;
  }

  private startPinch(p: Phaser.Input.Pointer, other: Phaser.Input.Pointer) {
    const ge = this.gesture;
    if (ge?.kind === "pinch" || !ge || (ge.kind !== "move" && ge.kind !== "rotate")) return;
    const sel = placedByUid(this.layout(), ge.uid);
    const d0 = Math.hypot(p.x - other.x, p.y - other.y);
    if (!sel || sel.mode === "part" || d0 < PINCH.minCss * this.cssK) return;
    this.pendingMove = null;
    this.gesture = { kind: "pinch", uid: sel.uid, itemId: sel.itemId, base: scaleOf(sel), d0, a: other, b: p };
    this.redrawDecor();
    this.drawOverlay();
  }

  private pinchTo(ge: Extract<Gesture, { kind: "pinch" }>) {
    const cur = placedByUid(this.layout(), ge.uid);
    if (!cur) return;
    const [lo, top] = scaleRange(cur.itemId);
    const hi = cur.mode === "hang" ? Math.min(top, hangMaxScale(cur, this.wallCm(), lo)) : top;
    let k = ge.base * (Math.hypot(ge.a.x - ge.b.x, ge.a.y - ge.b.y) / ge.d0);
    if (Math.abs(k - 1) <= PINCH.stick) k = 1;
    k = Math.min(hi, storedScale(cur.itemId, k));
    if (useHomeEdit.getState().liveScale?.scale !== k) useHomeEdit.getState().setLiveScale({ uid: ge.uid, scale: k });
  }

  private finishPinch(ge: Extract<Gesture, { kind: "pinch" }>) {
    this.gesture = null;
    const live = useHomeEdit.getState().liveScale;
    useHomeEdit.getState().setLiveScale(null);
    const cur = placedByUid(this.layout(), ge.uid);
    if (cur && live?.uid === ge.uid && Math.abs(live.scale - scaleOf(cur)) >= 0.005) {
      const y = cur.mode === "hang" ? hangClampY(cur, cur.y, this.wallCm(), { scale: live.scale }) : cur.y;
      this.apply({ op: "move", uid: ge.uid, target: { ...targetOf(cur), scale: live.scale, y } });
    }
    this.redrawDecor();
    this.drawOverlay();
  }

  private scrollWhileDragging(delta: number) {
    const ge = this.gesture;
    if (!ge || ge.kind === "rotate" || ge.kind === "pinch" || ge.kind === "pan" || !useHomeEdit.getState().editing) return;
    if (ge.kind === "place" && "tray" in ge && ge.tray) {
      const d = this.trayDrag;
      if (!d || d.dropped) return;
      const r = this.game.canvas.getBoundingClientRect();
      const sx = ((d.x - r.left) * this.scale.width) / Math.max(1, r.width);
      if (this.edgeScroll(sx, delta)) this.pendingTray = d;
      return;
    }
    const p = this.input.activePointer;
    if (!p.isDown || !this.edgeScroll(p.x, delta)) return;
    const at = this.cameras.main.getWorldPoint(p.x, p.y);
    this.pendingMove = { x: at.x, y: at.y };
  }

  private grabOffset(uid: string, p: Phaser.Input.Pointer): { x: number; y: number } {
    const d = this.drawn.get(uid);
    return d ? { x: d.obj.x - p.worldX, y: d.obj.y - p.worldY } : { x: 0, y: 0 };
  }

  private targetFor(itemId: string, wx: number, wy: number, opts: { uid?: string; mode?: PlaceMode; angle?: number; flip?: boolean }): DecorTarget | null {
    const item = homeItem(itemId);
    if (!item) return null;
    const layout = this.layout();
    const f = this.fv;
    const flip = opts.flip ?? false;
    const keep = (mode: PlaceMode) => (opts.mode === mode || (mode !== "lay" && opts.mode !== "lay" && opts.mode !== "part") ? (opts.angle ?? 0) : 0);

    if (allowsMode(item, "part")) {
      let best: { d: number; uid: string; slot: string } | null = null;
      for (const free of freeSlots(layout, itemId, opts.uid)) {
        const host = this.drawn.get(free.uid);
        if (!host) continue;
        const pt = this.hostPoint(host, free.slot.x, free.slot.y);
        const d = Math.hypot(pt.x - wx, pt.y - wy);
        if (d < SNAP_CSS * this.cssK && (!best || d < best.d)) best = { d, uid: free.uid, slot: free.slot.id };
      }
      if (best) return { mode: "part", on: { kind: "slot", uid: best.uid, slot: best.slot }, x: 0, y: 0, angle: 0, flip: false };
    }

    const preferred = opts.mode === "stand" || opts.mode === "lay" ? opts.mode : null;
    const mode = preferred && allowsMode(item, preferred) ? preferred : floorMode(item);
    if (mode) {
      const mine = opts.uid ? new Set([opts.uid, ...dependents(layout, opts.uid).map((p) => p.uid)]) : new Set<string>();
      for (const d of [...this.drawn.values()].sort((a, b) => b.obj.depth - a.obj.depth)) {
        if (mine.has(d.p.uid)) continue;
        const top = this.surfaceOf(d);
        if (!top) continue;
        const dx = (wx - top.x) / Math.max(1, top.hw);
        const dy = (wy - top.y) / Math.max(1, top.hd);
        if (dx * dx + dy * dy > SURFACE_GRAB * SURFACE_GRAB) continue;
        const size = getItem(d.p.itemId).surface!;
        const x = Phaser.Math.Clamp((wx - top.x) / f.ppc, -size[0] / 2, size[0] / 2);
        const y = Phaser.Math.Clamp((wy - top.y) / (f.ppc * f.tilt), -size[1] / 2, size[1] / 2);
        return { mode, on: { kind: "item", uid: d.p.uid }, x, y, angle: keep(mode), flip };
      }
      const shelves = homeDef(this.homeId()).shelves;
      for (let i = 0; i < shelves.length; i++) {
        const s = shelves[i]!;
        const back = this.shelfPoint(s, s.x0, 0);
        const front = this.shelfPoint(s, s.x0, s.depth);
        const x = (wx - f.x) / f.ppc;
        if (x < s.x0 - SHELF_GRAB.side || x > s.x1 + SHELF_GRAB.side) continue;
        if (wy < back.y - SHELF_GRAB.above * f.ppc || wy > front.y + SHELF_GRAB.below * f.ppc) continue;
        const d = Phaser.Math.Clamp((wy - back.y) / (f.ppc * f.tilt), 0, s.depth);
        return { mode, on: { kind: "shelf", shelf: i }, x: Phaser.Math.Clamp(x, s.x0, s.x1), y: d, angle: keep(mode), flip };
      }
    }

    const x = (wx - f.x) / f.ppc;
    if (wy < f.y) {
      if (allowsMode(item, "hang")) {
        return { mode: "hang", on: { kind: "wall" }, x, y: (f.y - wy) / f.ppc, angle: opts.mode === "hang" ? (opts.angle ?? 0) : 0, flip };
      }
      return mode ? { mode, on: { kind: "floor" }, x, y: 0, angle: keep(mode), flip } : null;
    }
    if (!mode) return allowsMode(item, "hang") ? { mode: "hang", on: { kind: "wall" }, x, y: 0, angle: 0, flip } : null;
    return { mode, on: { kind: "floor" }, x, y: (wy - f.y) / (f.ppc * f.tilt), angle: keep(mode), flip };
  }

  private liftOf(ge: Extract<Gesture, { kind: "place" | "move" }>, wx: number, wy: number): number {
    ge.from ??= { x: wx, y: wy };
    const cur = ge.kind === "move" ? placedByUid(this.layout(), ge.uid) : undefined;
    const size = ((homeItem(ge.itemId)?.cm ?? 0) * (cur ? scaleOf(cur) : 1) * this.fv.ppc) / this.cssK;
    const small = Phaser.Math.Clamp((LIFT.none - size) / (LIFT.none - LIFT.full), 0, 1);
    const ramp = Phaser.Math.Clamp(Math.hypot(wx - ge.from.x, wy - ge.from.y) / this.cssK / LIFT.ramp, 0, 1);
    const f = small * ramp * ramp * (3 - 2 * ramp);
    ge.liftX = LIFT.left * this.cssK * f;
    ge.lift = LIFT.px * this.cssK * f;
    return ge.lift;
  }

  private gestureTarget(ge: Extract<Gesture, { kind: "place" | "move" }>, wx: number, wy: number): DecorTarget | null {
    const cur = ge.kind === "move" ? placedByUid(this.layout(), ge.uid) : undefined;
    const lift = this.liftOf(ge, wx, wy);
    const dx = ge.liftX ?? 0;
    let t =
      ge.kind === "place"
        ? this.targetFor(ge.itemId, wx - dx, wy - lift, {})
        : this.targetFor(ge.itemId, wx + ge.grab.x - dx, wy + ge.grab.y - lift, { uid: ge.uid, mode: cur?.mode, angle: cur?.angle, flip: cur?.flip });
    if (t && cur) t = { ...t, scale: scaleOf(cur) };
    if (t && useGame.getState().settings.homeGrid) t = this.snapToGrid(t);
    if (t?.on.kind === "floor") {
      t = { ...t, x: Phaser.Math.Clamp(t.x, 0, homeDef(this.homeId()).floor[0]), y: Phaser.Math.Clamp(t.y, 0, placeDepth(this.homeId())) };
    }
    if (t?.mode === "hang") {
      const traits = (cur?.traits ?? (ge.kind === "place" ? ge.traits : null)) ?? undefined;
      t = { ...t, y: hangClampY({ itemId: ge.itemId, angle: t.angle, traits }, t.y, this.wallCm(), { scale: t.scale ?? 1 }) };
    }
    return t;
  }

  private snapToGrid(t: DecorTarget): DecorTarget {
    const step = progressionData.home_edit.grid_cm;
    const home = homeDef(this.homeId());
    const snap = (v: number, max: number) => Phaser.Math.Clamp(Math.round(v / step) * step, 0, max);
    switch (t.on.kind) {
      case "floor":
        return { ...t, x: snap(t.x, home.floor[0]), y: snap(t.y, placeDepth(this.homeId())) };
      case "wall":
        return { ...t, x: snap(t.x, home.floor[0]), y: snap(t.y, home.wall_cm) };
      case "shelf": {
        const sh = home.shelves[t.on.shelf];
        return sh ? { ...t, x: Phaser.Math.Clamp(Math.round(t.x / step) * step, sh.x0, sh.x1) } : t;
      }
      default:
        return t;
    }
  }

  private rotateTo(ge: Extract<Gesture, { kind: "rotate" }>, px: number, py: number) {
    const ring = this.ringOf(ge.uid);
    if (!ring) return;
    const grid = useGame.getState().settings.homeGrid ? progressionData.home_edit.grid_angle : 0;
    let a = normAngle(ge.base + this.ringAngle(ring, px, py) - ge.from);
    const step = grid || 90;
    const near = Math.round(a / step) * step;
    if (grid || Math.abs(a - near) <= RING.snap) a = normAngle(near);
    ge.angle = a;
    this.turnLive(ge.uid, a, ge.scale);
  }

  private onEditMove(p: Phaser.Input.Pointer) {
    const ge = this.gesture;
    if (!ge || (ge.kind === "place" && ge.tray)) return;
    if (ge.kind === "pinch") {
      this.pinchTo(ge);
      return;
    }
    if (ge.kind === "pan") {
      if (!ge.moved && Math.abs(p.x - ge.x) > CAMERA.panCss * this.cssK) ge.moved = true;
      if (ge.moved) this.cameras.main.scrollX = this.clampScroll(ge.scroll - (p.x - ge.x));
      return;
    }
    this.pendingMove = { x: p.worldX, y: p.worldY };
  }

  private moveTo(wx: number, wy: number) {
    const ge = this.gesture;
    if (!ge || ge.kind === "pan" || ge.kind === "pinch") return;
    if (ge.kind === "rotate") this.rotateTo(ge, wx, wy);
    else if (ge.kind === "group") this.dragGroup(ge, wx, wy);
    else if (ge.kind === "preset") this.showPresetGhost(ge.presetId, wx);
    else ge.target = this.gestureTarget(ge, wx, wy);
    this.drawOverlay();
  }

  private rootOf(layout: HomeLayout, p: Placement): Placement {
    let cur = p;
    for (let i = 0; i < 8; i++) {
      const host = hostUid(cur);
      const h = host ? placedByUid(layout, host) : undefined;
      if (!h) break;
      cur = h;
    }
    return cur;
  }

  private dragGroup(ge: Extract<Gesture, { kind: "group" }>, wx: number, wy: number) {
    const f = this.fv;
    const step = useGame.getState().settings.homeGrid ? progressionData.home_edit.grid_cm : 0;
    const snap = (v: number) => (step ? Math.round(v / step) * step : Math.round(v * 10) / 10);
    ge.dx = snap((wx - ge.sx) / f.ppc);
    ge.dd = snap((wy - ge.sy) / (f.ppc * f.tilt));
    ge.dh = -snap((wy - ge.sy) / f.ppc);
    const draft = useHomeEdit.getState().draft;
    ge.ok = !!draft && shiftDecor(draft, this.homeId(), ge.uids, ge.dx, ge.dd, ge.dh).ok;
    const ox = ge.dx * f.ppc;
    if (!ge.base) {
      ge.base = new Map();
      for (const uid of ge.moving) {
        const d = this.drawn.get(uid);
        if (d) ge.base.set(uid, { x: d.obj.x, y: d.obj.y });
      }
    }
    for (const uid of ge.moving) {
      const d = this.drawn.get(uid);
      const at = ge.base.get(uid);
      if (!d || !at) continue;
      const floor = this.rootOf(this.layout(), d.p).on.kind === "floor";
      const shelf = this.rootOf(this.layout(), d.p).on.kind === "shelf";
      const oy = shelf ? 0 : floor ? ge.dd * f.ppc * f.tilt : -ge.dh * f.ppc;
      d.obj.setPosition(at.x + ox, at.y + oy);
      if (d.img instanceof Phaser.GameObjects.Image) {
        if (ge.ok) d.img.clearTint();
        else d.img.setTint(BAD_COLOR);
      }
    }
  }

  private presetGhost: { id: string; x: number; drawn: Map<string, Drawn> } | null = null;

  private showPresetGhost(presetId: string, wx: number) {
    const preset = homePreset(presetId);
    const draft = useHomeEdit.getState().draft;
    if (!preset || !draft) return this.dropPresetGhost();
    const homeId = this.homeId();
    const [lo, hi] = presetRange(homeId, preset);
    const step = useGame.getState().settings.homeGrid ? progressionData.home_edit.grid_cm : 0.5;
    const x = Phaser.Math.Clamp(Math.round((wx - this.fv.x) / this.fv.ppc / step) * step, Math.min(lo, hi), Math.max(lo, hi));
    if (this.presetGhost && this.presetGhost.id === presetId && Math.abs(this.presetGhost.x - x) < 1e-6) return;
    this.dropPresetGhost();
    const ok = presetFits(draft, homeId, preset, x);
    const ops = presetOps(draft, preset, x).filter((o): o is Extract<HomeOp, { op: "place" }> => o.op === "place");
    const drawn = new Map<string, Drawn>();
    ops.forEach((op, i) => {
      const uid = decorUid(draft.home.seq + i + 1);
      const t = op.target;
      const at = this.anchorOf(t.on, t.x, t.y, drawn);
      if (!at) return;
      const z = t.on.kind === "floor" ? t.y : 0;
      const p: Placement = { uid, itemId: op.itemId, mode: t.mode, on: t.on, x: t.x, y: t.y, angle: t.angle, flip: t.flip, z, scale: t.scale };
      const made = this.makeDecor(op.itemId, { ...p, z: undefined }, undefined, drawn);
      if (!made) return;
      made.obj.setAlpha(GHOST_ALPHA).setDepth(99990 + i);
      if (!ok && made.img instanceof Phaser.GameObjects.Image) made.img.setTint(BAD_COLOR);
      drawn.set(uid, { ...made, p });
    });
    this.presetGhost = { id: presetId, x, drawn };
  }

  private dropPresetGhost() {
    for (const d of this.presetGhost?.drawn.values() ?? []) d.obj.destroy();
    this.presetGhost = null;
  }

  private finishPreset(presetId: string) {
    const preset = homePreset(presetId);
    const draft = useHomeEdit.getState().draft;
    const x = this.presetGhost?.x;
    if (!preset || !draft || x === undefined) return;
    if (!presetFits(draft, this.homeId(), preset, x)) {
      toastOutcome("no_room");
      return;
    }
    const err = useHomeEdit.getState().applyMany(presetOps(draft, preset, x));
    if (err) {
      toastOutcome(err === "too_many" ? "home_too_many" : err);
      return;
    }
    this.dropPresetGhost();
    useHomeEdit.setState({ placingPreset: null, selected: null });
  }

  private onEditCancel() {
    if (!this.gesture) return;
    if (this.gesture.kind === "pinch") useHomeEdit.getState().setLiveScale(null);
    this.gesture = null;
    this.pendingMove = null;
    this.redrawDecor();
    this.drawOverlay();
  }

  private onEditUp(p: Phaser.Input.Pointer) {
    const ge = this.gesture;
    if (!ge || (ge.kind === "place" && ge.tray)) return;
    this.pendingMove = null;
    if (ge.kind === "pinch") {
      this.finishPinch(ge);
      return;
    }
    if (ge.kind === "pan") {
      this.gesture = null;
      return;
    }
    if (ge.kind === "preset") {
      this.gesture = null;
      this.showPresetGhost(ge.presetId, p.worldX);
      this.finishPreset(ge.presetId);
      this.drawOverlay();
      return;
    }
    if (ge.kind === "group") {
      this.dragGroup(ge, p.worldX, p.worldY);
      this.gesture = null;
      const moved = ge.dx !== 0 || ge.dd !== 0 || ge.dh !== 0;
      if (moved && ge.ok) this.apply({ op: "shift", uids: ge.uids, dx: ge.dx, dd: ge.dd, dh: ge.dh });
      else if (moved) toastOutcome("no_room");
      this.redrawDecor();
      this.drawOverlay();
      return;
    }
    if (ge.kind === "rotate") {
      this.rotateTo(ge, p.worldX, p.worldY);
      this.gesture = null;
      const cur = placedByUid(this.layout(), ge.uid);
      if (cur && ge.angle !== cur.angle) {
        const y = cur.mode === "hang" ? hangClampY(cur, cur.y, this.wallCm(), { angle: ge.angle }) : cur.y;
        this.apply({ op: "move", uid: ge.uid, target: { ...targetOf(cur), angle: ge.angle, y } });
      }
      this.redrawDecor();
      this.drawOverlay();
      return;
    }
    this.finish(ge, p.worldX, p.worldY);
  }

  private clientToWorld(cx: number, cy: number): { x: number; y: number } {
    const r = this.game.canvas.getBoundingClientRect();
    const cam = this.cameras.main;
    return { x: ((cx - r.left) * this.scale.width) / r.width + cam.scrollX, y: ((cy - r.top) * this.scale.height) / r.height + cam.scrollY };
  }

  private onTrayDrag(d: TrayDrag | null) {
    if (!this.sys.isActive()) return;
    this.trayDrag = d;
    if (!d) {
      this.pendingTray = null;
      if (this.gesture?.kind === "place" && this.gesture.tray) {
        this.gesture = null;
        this.drawOverlay();
      }
      return;
    }
    if (!d.dropped) {
      this.pendingTray = d;
      return;
    }
    this.pendingTray = null;
    const ge = this.trayStep(d);
    if (!ge.target) {
      this.gesture = null;
      this.drawOverlay();
    } else {
      const at = this.clientToWorld(d.x, d.y);
      this.finish({ kind: "place", itemId: ge.itemId, traits: ge.traits, target: ge.target }, at.x, at.y);
    }
    useHomeEdit.getState().setDrag(null);
  }

  private trayStep(d: TrayDrag): Extract<Gesture, { kind: "place" }> {
    const at = this.clientToWorld(d.x, d.y);
    const ge: Extract<Gesture, { kind: "place" }> =
      this.gesture?.kind === "place" && this.gesture.tray ? this.gesture : { kind: "place", itemId: d.itemId, traits: d.traits, target: null, tray: true };
    this.gesture = ge;
    const target = this.gestureTarget(ge, at.x, at.y);
    const panel = document.querySelector(".home-editor")?.getBoundingClientRect();
    const overPanel = !!panel && d.y - (ge.lift ?? 0) / this.cssK >= panel.top;
    ge.target = overPanel ? null : target;
    return ge;
  }

  private finish(ge: Extract<Gesture, { kind: "place" | "move" }>, wx: number, wy: number) {
    const target = ge.target ?? this.gestureTarget(ge, wx, wy);
    this.gesture = null;
    const layout = this.layout();
    const valid = !!target && canPlaceDecor(this.homeId(), layout, ge.itemId, target, ge.kind === "move" ? ge.uid : undefined);
    this.redrawDecor();
    this.drawOverlay();
    if (!target) return;
    if (!valid) {
      if (ge.kind === "place" || this.insideRoom(wx, wy)) toastOutcome("no_room");
      return;
    }
    if (ge.kind === "move") {
      const cur = placedByUid(layout, ge.uid);
      const same =
        !!cur &&
        cur.mode === target.mode &&
        JSON.stringify(cur.on) === JSON.stringify(target.on) &&
        Math.hypot(cur.x - target.x, cur.y - target.y) < 0.5;
      if (same) return;
      this.apply({ op: "move", uid: ge.uid, target });
      return;
    }
    if (!this.apply({ op: "place", itemId: ge.itemId, target, traits: ge.traits })) return;
    const seq = useHomeEdit.getState().draft?.home.seq;
    useHomeEdit.getState().select(seq ? decorUid(seq) : null);
  }

  private apply(op: HomeOp): boolean {
    const err = useHomeEdit.getState().apply(op);
    if (err) toastOutcome(err === "too_many" ? "home_too_many" : err);
    return err === null;
  }


  private playArrival() {
    const w = this.scale.width;
    const h = this.scale.height;
    const bell = homeDef(this.homeId()).doorbell;
    this.arriving = true;
    useArrival.setState({ playing: true });
    const layer = this.add.container(0, 0).setScrollFactor(0).setDepth(1e6);
    let done = false;
    const finish = (rang: boolean) => {
      if (done) return;
      done = true;
      this.input.off("pointerdown", skip);
      if (!rang) doorbell(bell);
      this.tweens.add({ targets: layer, alpha: 0, duration: ARRIVAL.fadeMs, onComplete: () => layer.destroy() });
      this.enterHome();
    };
    const skip = () => finish(false);
    this.input.on("pointerdown", skip);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.input.off("pointerdown", skip);
      useArrival.setState({ playing: false, pending: !done || this.arriving });
    });

    const key = `home_out_${this.homeId()}`;
    if (!this.art.has(key)) {
      layer.destroy();
      finish(false);
      return;
    }
    const bg = this.add.image(w / 2, h / 2, this.art.key(key));
    const k = Math.max(w / bg.width, h / bg.height);
    bg.setScale(k);
    const ox = w / 2 - (bg.width * k) / 2;
    const oy = h / 2 - (bg.height * k) / 2;
    const at = ([fx, fy]: [number, number]) => ({ x: ox + fx * bg.width * k, y: oy + fy * bg.height * k });
    const path = (ARRIVAL.path[this.homeId()] ?? [[0.5, 1.04], [0.5, 0.5]]).map(at);
    const near = (ARRIVAL.crab * w) / CRAB_SPRITE_WIDTH;
    const crab = new Crab(this, path[0]!.x, path[0]!.y, near);
    const marks = this.add.graphics();
    layer.add([bg, marks, crab]);
    let last = { x: crab.x, y: crab.y };
    const track = () => {
      const size = CRAB_SPRITE_WIDTH * crab.scale;
      const dx = crab.x - last.x;
      const dy = crab.y - last.y;
      const d = Math.hypot(dx, dy);
      if (d < size * TRACKS.step || crab.alpha < 1) return;
      const [ux, uy] = [dx / d, dy / d];
      marks.fillStyle(TRACKS.color, TRACKS.alpha);
      for (const side of [-1, 1]) {
        for (let i = 0; i < TRACKS.dots; i++) {
          const along = (Math.random() - 0.5) * size * TRACKS.spread;
          const off = side * size * TRACKS.side * (0.9 + Math.random() * 0.2);
          marks.fillEllipse(crab.x - uy * off + ux * along, crab.y + ux * off + uy * along, size * TRACKS.dot * 1.4, size * TRACKS.dot);
        }
      }
      last = { x: crab.x, y: crab.y };
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, track);
    layer.once(Phaser.GameObjects.Events.DESTROY, () => this.events.off(Phaser.Scenes.Events.UPDATE, track));
    const lens = path.slice(1).map((q, i) => Math.hypot(q.x - path[i]!.x, q.y - path[i]!.y));
    const total = lens.reduce((a, b) => a + b, 0) || 1;
    const door = path[path.length - 1]!;
    let passed = 0;
    const walk = (i: number) => {
      if (done) return;
      if (i >= path.length) return atDoor();
      const ms = (ARRIVAL.walkMs * lens[i - 1]!) / total;
      passed += lens[i - 1]!;
      crab.walkTo(path[i]!.x, path[i]!.y, () => walk(i + 1), ms);
      this.tweens.add({ targets: crab, scale: near * (1 - (1 - ARRIVAL.far) * (passed / total)), duration: ms });
    };
    const atDoor = () => {
      if (done) return;
      doorbell(bell);
      this.tweens.add({
        targets: crab,
        scale: crab.scale * 0.4,
        alpha: 0,
        y: door.y - 10,
        duration: ARRIVAL.diveMs,
        ease: "Sine.easeIn",
        onComplete: () => finish(true),
      });
    };
    walk(1);
  }

  private enterHome() {
    const start = this.crabStart();
    const f = this.fv;
    this.crab.setPosition(start.x, f.y + f.h + CRAB_CM * CRAB_LOOK * f.ppc * 1.2);
    this.cameras.main.scrollX = this.clampScroll(start.x - this.scale.width / 2);
    this.crab.walkTo(start.x, start.y, () => {
      this.arriving = false;
      useArrival.setState({ playing: false });
    }, ARRIVAL.insideMs);
  }
}

