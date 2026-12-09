import * as Phaser from "phaser";
import { getEvent, getItem, itemSize, itemsData } from "@scrab/shared/data";
import {
  dustGround, groundDef, isDusty, isRevealed, itemInCell, remainingCount, tileState, uncoveredCells, type SiteLayout, type SiteState,
  isShining,
} from "@scrab/shared/digsite";
import { siteLayout } from "@scrab/shared/sortie";
import { toolTaps } from "@scrab/shared/gear";
import { createRng } from "@scrab/shared/rng";
import { pieceTraits } from "@scrab/shared/traits";
import HEAP_ANCHORS from "../blocks/heapAnchors.json";
import { heapCellClip, inHeapClip } from "../blocks/heapClip";
import { t } from "../../i18n";
import { useGame } from "../../state/store";
import { useLookOverride } from "../../state/world";
import { useLayout } from "../../ui/layout";
import { anchors, type Anchor } from "../../state/tutorialAnchors";
import { prepareClean } from "../../ui/cleanPrep";
import { getArt, preloadArt, type Art } from "../art";
import { BLOCK_VIEW, buildModel, faceQuads, hitTest, inQuad, projection, topQuad, type BlockModel, type Column, type Projection, type Pt } from "../blocks/blockModel";
import { BlockMaterials, BlockPainter, fieldSilhouette, OUTLINE, type PaintOverlays } from "../blocks/blockPaint";
import { CRACK_VARIANTS, crackName, crackStage, crackStep, type CrackDecal } from "../blocks/crackArt";
import { EventBus, GameEvents } from "../EventBus";
import { FieldCamera, type ViewRect } from "../FieldCamera";
import { spriteScale } from "../itemFit";
import { itemArtName, traitTexture } from "../itemLook";
import { startAmbience } from "../ambience";
import { digHit, noStamina, pickChime, uncoverPop } from "../sfx";
import { DigFx } from "../digFx";
import { ShineFx, type ShineSpot } from "../shineFx";
import { vibrate } from "../../platform/haptics";
import { CELL_PX } from "../groundField";
import { FLAT_AMBIENT_SCALE, paintFlatSurroundings, paintThingShadows, type AmbientEnv, type ThingsLayer } from "../flatAmbient";
import type { Box } from "../flatWater";
import { WaterLife } from "../waterLife";
import { LandLife, ZONE_LAND } from "../landLife";
import { Rocks } from "../rocks";
import { CARDINAL_SIDE, SITE_ENV, sidePoint, siteCompass } from "../siteCompass";
import { FieldCrab } from "../objects/FieldCrab";
import { CRAB_REF_SCALE, CRAB_SPRITE_WIDTH } from "../objects/Crab";
import { Flag, FLAG } from "../objects/Flag";
import { BakedShadows, ShadowLayer, SunShadow } from "../shadows";
import type { ShadowLook } from "../look";
import type { ShadowSpec } from "../castShadow";

const Depth = { ambient: -1, field: 0, shine: 0.6, rocks: 1.5, flags: 2, crab: 3, gull: 4, fx: 5 } as const;
const FIELD_MARGIN = 26;
const FIELD_MARGIN_X = 40;
const MAX_FIT_ZOOM = 1.5;
const DUG_COLOR = "#8a6a4a";
const AMBIENT_SLACK = 12;
const AMBIENT_MAX = 2000;
const CRAB_SCREEN_WIDTH = 84;
const SPAWN_PAD = 90;
const WARM_STEP_MS = 250;
const MOTES = { count: 14, size: [5, 9] as [number, number], wind: [10, 26] as [number, number] };
const HEAP = { scale: 1.35, maxH: 1.3, see: 0.45, hit: 60, flagAt: 0.35, seeCol: 0.2, samples: 16 };

interface HeapPlan {
  idx: number;
  key: string;
  src: HTMLImageElement;
  x: number;
  y: number;
  w: number;
  h: number;
  mat: Mat;
  z: number;
  slot: Column;
  prism: Pt[][];
  base?: Pt[][];
  vis: { x: number; y: number; w: number; h: number };
  cover: Pt[][];
  dug: Pt[][];
  blockers: Pt[][];
  full: boolean;
}

type Mat = [number, number, number, number, number, number];

function matMul(m: Mat, n: Mat): Mat {
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}

function matInv([a, b, c, d, e, f]: Mat): Mat {
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

function matBounds(m: Mat, w: number, h: number) {
  const pts = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => [m[0] * x! + m[2] * y! + m[4], m[1] * x! + m[3] * y! + m[5]] as Pt);
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

function quadOverRect(q: Pt[], r: { x: number; y: number; w: number; h: number }): boolean {
  const xs = q.map((v) => v[0]);
  const ys = q.map((v) => v[1]);
  if (Math.max(...xs) <= r.x || Math.min(...xs) >= r.x + r.w || Math.max(...ys) <= r.y || Math.min(...ys) >= r.y + r.h) return false;
  const corners: Pt[] = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
  for (let i = 0; i < q.length; i++) {
    const [ax, ay] = q[i]!;
    const [bx, by] = q[(i + 1) % q.length]!;
    const nx = ay - by;
    const ny = bx - ax;
    const along = (pts: Pt[]) => pts.map(([x, y]) => x * nx + y * ny);
    const a = along(q);
    const b = along(corners);
    if (Math.max(...a) <= Math.min(...b) || Math.max(...b) <= Math.min(...a)) return false;
  }
  return true;
}

const HEAP_LOOSE = { margin: 0.06, mirror: false, stretchMax: 1.7 };
const HEAP_VARIANTS = 6;

const GULL_SHADOW = { altitude: 150, spec: { view: "air", pivot: [0.5, 0.6] } as ShadowSpec };

export class DigSite extends Phaser.Scene {
  private art!: Art;
  private layout!: SiteLayout;
  private zoneId = "";
  private siteId = "";
  private model!: BlockModel;
  private proj!: Projection;
  private mats!: BlockMaterials;
  private tex: Phaser.Textures.CanvasTexture | null = null;
  private field!: FieldCamera;
  private hole!: ReturnType<typeof fieldSilhouette>;
  private ox = 0;
  private pits: { model: BlockModel; cells: Uint8Array; p0x: number; p0y: number } | null = null;
  private oy = 0;
  private ambient: { x: number; y: number; w: number; h: number; image: Phaser.GameObjects.Image; things: Phaser.GameObjects.Image | null } | null = null;
  private life: WaterLife | null = null;
  private land: LandLife | null = null;
  private rocks: Rocks | null = null;
  private crab: FieldCrab | null = null;
  private flags = new Map<number, Phaser.GameObjects.Container>();
  private sun!: SunShadow;
  private shadows: { live: ShadowLayer; baked: Map<string, BakedShadows> } | null = null;
  private lifeShadows: ShadowLayer | null = null;
  private heaps = new Map<number, HeapPlan>();
  private heapPixels = new Map<string, { w: number; h: number; data: Uint8ClampedArray }>();
  private crackSets = new Map<string, number>();
  private heapCanvas: HTMLCanvasElement | null = null;
  private fx: DigFx | null = null;
  private shine: ShineFx | null = null;
  private motes: { obj: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle; speed: number; phase: number; placed: boolean }[] = [];

  constructor() {
    super("DigSite");
  }

  preload() {
    preloadArt(this);
  }

  private site(): SiteState | null {
    return useGame.getState().save?.sites[this.siteId] ?? null;
  }

  private get px() {
    return this.proj.C / CELL_PX;
  }

  create() {
    this.art = getArt(this);
    const { sortie } = useGame.getState();
    const site = sortie ? useGame.getState().save?.sites[sortie.siteId] : null;
    if (!sortie || !site) {
      useGame.getState().goTo("hub");
      return;
    }
    this.zoneId = sortie.zoneId;
    this.siteId = sortie.siteId;
    this.layout = siteLayout(site);
    this.model = buildModel(this.layout, site);
    this.proj = projection(this.model);
    this.mats = new BlockMaterials(this.model, `${this.zoneId}|${site.seed}`, (g) => (g === "dug" ? DUG_COLOR : groundDef(g).color));
    this.hole = fieldSilhouette(this.model, this.proj, this.px);
    this.ox = this.hole.x * this.px;
    this.oy = this.hole.y * this.px;
    this.ambient = null;
    this.flags = new Map();
    this.crackSets = new Map();

    this.sun = new SunShadow();
    const tilt = this.proj.top / this.proj.C;
    this.shadows = { live: new ShadowLayer(this, Depth.field + 0.8, tilt), baked: new Map() };
    this.lifeShadows = new ShadowLayer(this, Depth.ambient + 0.4, tilt);
    const unsubscribeLook = useLookOverride.subscribe(() => this.sun.snap());

    const key = `blocks-field:${this.zoneId}`;
    if (this.textures.exists(key)) this.textures.remove(key);
    this.tex = this.textures.createCanvas(key, this.proj.width, this.proj.height);
    this.add.image(-this.ox, -this.oy, key).setOrigin(0, 0).setDepth(Depth.field);
    this.shine = new ShineFx(this, Depth.shine, this.proj.C, !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    this.repaint();
    this.warmMaterials();
    this.fx = new DigFx(this, this.art, Depth.fx, this.proj.C);

    this.field = new FieldCamera(this, {
      worldWidth: this.hole.w * this.px,
      worldHeight: this.hole.h * this.px,
      bounds: this.sceneBounds(),
      margin: FIELD_MARGIN,
      marginX: FIELD_MARGIN_X,
      maxZoom: MAX_FIT_ZOOM,
      onTap: (x, y) => this.onTap(x, y),
      grab: { down: (x, y) => this.rocks?.down(x, y), move: (x, y, slipped) => this.rocks?.move(x, y, slipped), up: (x, y) => this.rocks?.up(x, y) ?? false },
    });

    this.relayout();
    this.land = null;
    if (ZONE_LAND[this.zoneId] && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      this.land = new LandLife(
        this,
        this.art,
        { free: () => this.field.freeWorld(), view: () => this.field.visibleWorld(), field: () => this.fieldRect(), wet: (x, y) => this.life?.avoid(x, y) ?? false },
        this.px,
        Depth.ambient + 0.1,
        this.zoneId,
        this.lifeShadows,
      );
    }
    const relayout = () => this.relayout();
    const unsubscribeLayout = useLayout.subscribe(relayout);
    this.scale.on(Phaser.Scale.Events.RESIZE, relayout);
    const stopAmbience = startAmbience();
    this.initMotes();

    this.crab = null;
    if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      this.crab = new FieldCrab(this, {
        field: this.fieldRect(),
        free: () => this.field.freeWorld(),
        blocked: (x, y, halfW, halfD) => this.crabBlocked(x, y, halfW, halfD),
        start: this.crabStart(),
        avoid: (x, y) => this.life?.avoid(x, y) ?? false,
        depth: Depth.crab,
        gullDepth: Depth.gull,
        scale: () => this.crabScale(),
      });
    }
    const lifted = useGame.getState().sortie?.found ?? [];
    this.layout.items.forEach((_, idx) => {
      if (isDusty(this.layout, site, idx) && !lifted.includes(idx)) {
        this.addFlag(idx, false);
        this.prepareClean(idx);
      }
    });

    let shine = site.shine ?? [];
    const unsubscribe = useGame.subscribe((s) => {
      const next = s.save?.sites[this.siteId]?.shine ?? [];
      if (next === shine) return;
      shine = next;
      this.repaint();
    });
    const onCleaned = (idx: number) => {
      this.removeFlag(idx);
      this.crab?.cancel(idx);
      this.repaint();
      this.flyToFound(idx);
    };
    EventBus.on(GameEvents.ItemCleaned, onCleaned);
    if (import.meta.env.DEV) Object.assign(window, { __scrabBlocks: { scene: this, view: BLOCK_VIEW } });
    anchors.dig = (target) => this.tutorialAnchor(target);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      anchors.dig = null;
      unsubscribeLayout();
      unsubscribeLook();
      unsubscribe();
      stopAmbience();
      this.scale.off(Phaser.Scale.Events.RESIZE, relayout);
      EventBus.off(GameEvents.ItemCleaned, onCleaned);
      this.fx?.destroy();
      this.fx = null;
      this.shine?.destroy();
      this.shine = null;
      this.life?.destroy();
      this.life = null;
      this.land?.destroy();
      this.land = null;
      this.rocks?.destroy();
      this.rocks = null;
      for (const b of this.shadows?.baked.values() ?? []) b.destroy();
      this.shadows = null;
      if (this.textures.exists(key)) this.textures.remove(key);
      for (const k of [`blocks-ambient:${this.zoneId}`, `blocks-ambient-things:${this.zoneId}`]) if (this.textures.exists(k)) this.textures.remove(k);
      this.tex = null;
      this.ambient = null;
    });
    EventBus.emit(GameEvents.SceneReady, this.scene.key);
  }

  crabScale(): number {
    const { field } = useLayout.getState();
    const gamePerCss = field && field.appW > 0 ? this.scale.width / field.appW : 1;
    return (CRAB_SCREEN_WIDTH * gamePerCss) / (CRAB_SPRITE_WIDTH * Math.max(0.05, this.field.scale));
  }

  private relayout() {
    const { field } = useLayout.getState();
    const gw = this.scale.width;
    const gh = this.scale.height;
    const k = field && field.appW > 0 ? gw / field.appW : 1;
    const rect = field ? { x: field.rect.x * k, y: field.rect.y * k, w: field.rect.w * k, h: field.rect.h * k } : { x: 0, y: 0, w: gw, h: gh };
    this.field.layout(rect, gw, gh);
    this.paintAmbient();
    this.crab?.resize();
    const flagK = this.crabScale() / CRAB_REF_SCALE;
    for (const f of this.flags.values()) f.setScale(flagK);
  }

  private tutorialAnchor(target: { kind: "cell" | "item"; n: number }): Anchor | null {
    let world: { x: number; y: number };
    let radius: number;
    if (target.kind === "cell") {
      const col = this.model.byCell.get(target.n);
      if (!col) return null;
      const q = topQuad(this.model, this.proj, col);
      world = { x: q.reduce((a, p) => a + p[0], 0) / q.length - this.ox, y: q.reduce((a, p) => a + p[1], 0) / q.length - this.oy };
      radius = this.proj.C * 0.55;
    } else {
      const hp = this.heaps.get(target.n);
      world = hp ? { x: hp.x + hp.w / 2 - this.ox, y: hp.y + hp.h * 0.55 - this.oy } : this.itemSpot(target.n);
      radius = hp ? Math.max(hp.w, hp.h) * 0.42 : this.proj.C;
    }
    const s = this.field.worldToScreen(world.x, world.y);
    const { field } = useLayout.getState();
    const k = field && field.appW > 0 ? this.scale.width / field.appW : 1;
    return { x: s.x / k, y: s.y / k, r: (radius * this.field.scale) / k };
  }

  private fieldRect(): ViewRect {
    return { x: 0, y: 0, w: this.hole.w * this.px, h: this.hole.h * this.px };
  }

  private world(x: number, y: number, z: number) {
    const [px, py] = this.proj.pt(x, y, z);
    return { x: px - this.ox, y: py - this.oy };
  }


  private paintAmbient() {
    const px = this.px;
    const v = this.field.visibleWorld();
    if (!(v.w > 0 && v.h > 0 && v.w < AMBIENT_MAX * px && v.h < AMBIENT_MAX * px)) return;
    const f = this.fieldRect();
    const pad = SITE_ENV.pad * px;
    const area = { x: f.x - pad, y: f.y - pad, w: f.w + 2 * pad, h: f.h + 2 * pad };
    const ax0 = Math.floor(Math.min(v.x, area.x) / px) - 1;
    const ay0 = Math.floor(Math.min(v.y, area.y) / px) - 1;
    const ax1 = Math.ceil(Math.max(v.x + v.w, area.x + area.w) / px) + 1;
    const ay1 = Math.ceil(Math.max(v.y + v.h, area.y + area.h) / px) + 1;
    const a = this.ambient;
    if (a && ax0 >= a.x && ay0 >= a.y && ax1 <= a.x + a.w && ay1 <= a.y + a.h) return;
    const x = ax0 - AMBIENT_SLACK;
    const y = ay0 - AMBIENT_SLACK;
    const aw = ax1 - ax0 + 2 * AMBIENT_SLACK;
    const ah = ay1 - ay0 + 2 * AMBIENT_SLACK;
    const key = `blocks-ambient:${this.zoneId}`;
    a?.image.destroy();
    a?.things?.destroy();
    if (this.textures.exists(key)) this.textures.remove(key);
    const S = FLAT_AMBIENT_SCALE;
    const tex = this.textures.createCanvas(key, aw * S, ah * S);
    if (!tex) return;
    const h = this.hole;
    const hole = { x: -x, y: -y, w: h.w, h: h.h };
    const rel = (b: { x: number; y: number; w: number; h: number }, pad = 0): Box => ({ x0: b.x / px - x - pad, y0: b.y / px - y - pad, x1: (b.x + b.w) / px - x + pad, y1: (b.y + b.h) / px - y + pad });
    const start = this.crabStart();
    const env: AmbientEnv = {
      free: rel(area),
      keepOut: [rel({ x: start.x - SPAWN_PAD, y: start.y - SPAWN_PAD, w: SPAWN_PAD * 2, h: SPAWN_PAD * 2 })],
      seaSide: CARDINAL_SIDE[siteCompass(this.site()?.seed ?? "").sea],
    };
    const painted = paintFlatSurroundings(aw, ah, S, hole, `${this.zoneId}|${this.site()?.seed ?? ""}`, groundDef("sand").color, h.mask, this.zoneId, undefined, env, this.eventScatter());
    tex.getContext().putImageData(new ImageData(painted.ground as ImageDataArray, aw * S, ah * S), 0, 0);
    tex.refresh();
    const image = this.add.image(x * px, y * px, key).setOrigin(0, 0).setDisplaySize(aw * px, ah * px).setDepth(Depth.ambient);
    const things = painted.things
      ? this.thingsLayer(`blocks-ambient-things:${this.zoneId}`, painted.things, x * px, y * px, aw, ah, painted.things.w / aw, Depth.ambient + 0.5, Depth.ambient + 0.25)
      : null;
    this.ambient = { x, y, w: aw, h: ah, image, things };
    this.life?.destroy();
    this.life = painted.water ? new WaterLife(this, this.art, painted.water, { x: x * px, y: y * px }, px, Depth.ambient + 0.1, this.lifeShadows) : null;
    this.rocks?.destroy();
    this.rocks = painted.rocks.length
      ? new Rocks(this, this.art, painted.rocks, { x: x * px, y: y * px }, px, Depth.ambient + 0.5, Depth.rocks, {
          field: () => this.fieldRect(),
          view: () => this.field.visibleWorld(),
          water: () => this.life,
          zoom: () => this.field.scale,
        }, this.lifeShadows)
      : null;
  }

  private eventScatter(): { mult?: number; kinds?: Record<string, number> } {
    const id = this.site()?.eventId;
    const ev = id ? getEvent(id) : null;
    return { mult: ev?.scatter, kinds: ev?.scatter_kinds };
  }

  private thingsLayer(key: string, things: ThingsLayer, x: number, y: number, cols: number, rows: number, res: number, depth: number, shadowDepth: number) {
    if (this.textures.exists(key)) this.textures.remove(key);
    const c = document.createElement("canvas");
    c.width = cols * res;
    c.height = rows * res;
    c.getContext("2d")!.putImageData(new ImageData(things.image as ImageDataArray, cols * res, rows * res), 0, 0);
    this.textures.addCanvas(key, c);
    const px = this.px;
    const image = this.add.image(x, y, key).setOrigin(0, 0).setDisplaySize(cols * px, rows * px).setDepth(depth);
    const sh = this.shadows;
    if (sh && things.casters.length > 0) {
      const rect = { x, y, w: cols * px, h: rows * px };
      const painter = (s: ShadowLook, tilt: number, scale: number) => paintThingShadows(things, s, tilt, scale);
      const had = sh.baked.get(key);
      if (had) had.reset(rect, painter);
      else sh.baked.set(key, new BakedShadows(this, shadowDepth, this.proj.top / this.proj.C, rect, painter));
    }
    return image;
  }

  private initMotes() {
    this.motes = [];
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    for (let i = 0; i < MOTES.count; i++) {
      const size = Phaser.Math.Between(...MOTES.size);
      const obj = this.art.has("prop_mote")
        ? this.add.image(0, 0, this.art.key("prop_mote")).setDisplaySize(size, size).setDepth(Depth.fx - 1).setAlpha(0)
        : this.add.rectangle(0, 0, size, size, 0xffffff).setDepth(Depth.fx - 1).setAlpha(0);
      this.motes.push({ obj, speed: Phaser.Math.FloatBetween(...MOTES.wind), phase: Math.random() * Math.PI * 2, placed: false });
    }
  }

  private updateMotes(time: number, delta: number) {
    const view = this.cameras.main.worldView;
    if (view.width === 0) return;
    const gust = 1 + 0.7 * Math.max(0, Math.sin(time / 1300));
    for (const m of this.motes) {
      const o = m.obj;
      const outside = o.x > view.right + 24 || o.x < view.left - 80 || o.y < view.top - 24 || o.y > view.bottom + 24;
      if (!m.placed || outside) {
        o.x = m.placed ? view.left - Phaser.Math.Between(4, 60) : view.left + Math.random() * view.width;
        o.y = view.top + Math.random() * view.height;
        m.placed = true;
      }
      const dt = delta / 1000;
      o.x += m.speed * gust * dt;
      o.y += Math.sin(m.phase + time / 700) * 9 * dt + 2 * dt;
      o.alpha = 0.25 + 0.4 * (0.5 + 0.5 * Math.sin(m.phase * 2 + time / 900));
    }
  }

  private crabStart() {
    const compass = siteCompass(this.site()?.seed ?? "");
    const p = sidePoint(compass.spawn, this.layout.w, this.layout.h, SITE_ENV.spawn);
    return this.world(p.x, p.y, this.model.k);
  }

  private sceneBounds(): ViewRect {
    const f = this.fieldRect();
    const p = this.crabStart();
    const x = Math.min(f.x, p.x - SPAWN_PAD);
    const y = Math.min(f.y, p.y - SPAWN_PAD);
    return { x, y, w: Math.max(f.x + f.w, p.x + SPAWN_PAD) - x, h: Math.max(f.y + f.h, p.y + SPAWN_PAD) - y };
  }


  private pitMask(): { cells: Uint8Array; p0x: number; p0y: number } {
    const m = this.model;
    if (this.pits?.model !== m) {
      const cells = new Uint8Array(m.w * m.h);
      for (const col of m.byCell.values()) if (col.height < m.k) cells[col.cell] = 1;
      const [p0x, p0y] = this.proj.pt(0, 0, m.k);
      this.pits = { model: m, cells, p0x, p0y };
    }
    return this.pits;
  }

  crabBlocked(x: number, y: number, halfW: number, halfD: number): boolean {
    const { cells, p0x, p0y } = this.pitMask();
    const m = this.model;
    const C = this.proj.C;
    const yaw = (BLOCK_VIEW.yaw * Math.PI) / 180;
    const sa = Math.sin((BLOCK_VIEW.elevation * Math.PI) / 180);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const at = (px: number, py: number): boolean => {
      const a = (px + this.ox - p0x) / C;
      const b = (py + this.oy - p0y) / (C * sa);
      const u = Math.floor(a * cy + b * sy);
      const v = Math.floor(-a * sy + b * cy);
      return u >= 0 && v >= 0 && u < m.w && v < m.h && cells[v * m.w + u] === 1;
    };
    return at(x, y) || at(x - halfW, y) || at(x + halfW, y) || at(x, y - halfD) || at(x, y + halfD) || at(x - halfW, y - halfD) || at(x + halfW, y - halfD) || at(x - halfW, y + halfD) || at(x + halfW, y + halfD);
  }

  private flagSpot(idx: number) {
    const hp = this.heaps.get(idx);
    if (hp) {
      const y = hp.y + hp.h * HEAP.flagAt;
      let x0 = Infinity;
      let x1 = -Infinity;
      for (let x = hp.x; x < hp.x + hp.w; x += 2) {
        if (!this.heapOpaque(hp, x, y)) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
      }
      const x = x1 >= x0 ? (x0 + x1) / 2 : hp.x + hp.w / 2;
      return { x: x - this.ox, y: y - this.oy };
    }
    return this.itemSpot(idx);
  }

  private itemSpot(idx: number) {
    const it = this.layout.items[idx]!;
    const { w } = this.layout;
    const x = it.cells.reduce((a, c) => a + (c % w) + 0.5, 0) / it.cells.length;
    const y = it.cells.reduce((a, c) => a + Math.floor(c / w) + 0.5, 0) / it.cells.length;
    return this.world(x, y, this.model.k - it.layer);
  }

  private addFlag(idx: number, plant: boolean, tilt = 0) {
    if (this.flags.has(idx)) return;
    const { x, y } = this.flagSpot(idx);
    const calm = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const box = new Flag(this, x, y, !calm, FLAG.height, FLAG.sink).setDepth(Depth.flags).setScale(this.crabScale() / CRAB_REF_SCALE);
    if (box.shadowImage && box.shadowSpec) this.shadows?.live.follow(box.shadowImage, { spec: box.shadowSpec, ghost: true });
    if (!calm) {
      if (plant && tilt) {
        box.setAngle(tilt);
        this.tweens.add({ targets: box, angle: 0, duration: 700, ease: "Elastic.easeOut", easeParams: [1, 0.45], onComplete: () => { if (box.active) box.startSway(); } });
      } else {
        box.startSway((idx * 211) % FLAG.swayMs);
      }
    }
    this.flags.set(idx, box);
  }

  private removeFlag(idx: number) {
    this.flags.get(idx)?.destroy();
    this.flags.delete(idx);
  }

  private plantFlag(idx: number, tilt = 0) {
    const site = this.site();
    if (!site || useGame.getState().sortie?.found.includes(idx) || !isDusty(this.layout, site, idx)) return;
    pickChime();
    this.addFlag(idx, true, tilt);
  }

  update(time: number, delta: number) {
    this.updateMotes(time, delta);
    this.life?.update(time, delta);
    this.land?.update(time, delta);
    this.rocks?.update(time, delta);
    this.fx?.update(delta);
    this.shine?.update(time);
    const sh = this.shadows;
    if (!this.sun || !sh) return;
    const look = this.sun.update(delta);
    if (this.crab) {
      const { crab, gull } = this.crab.shadowImages();
      if (crab) sh.live.follow(crab.image, { spec: crab.spec, ghost: true });
      for (const g of gull) sh.live.follow(g, { altitude: GULL_SHADOW.altitude, spec: GULL_SHADOW.spec });
    }
    for (const b of sh.baked.values()) b.update(look, this.sun.aim, delta);
    sh.live.update(look);
    this.lifeShadows?.update(look);
  }


  private warmMaterials() {
    const next = this.mats.pending()[0];
    if (next === undefined) return;
    this.time.delayedCall(WARM_STEP_MS, () => {
      this.mats.warm(next);
      this.warmMaterials();
    });
  }

  repaint() {
    const site = this.site();
    if (!site || !this.tex) return;
    this.model = buildModel(this.layout, site);
    const painter = new BlockPainter(this.model, this.proj, this.mats);
    const ctx = this.tex.getContext();
    this.heaps = this.planHeaps(site);
    const see = this.seeThrough(this.heaps);
    const bySlot = new Map<Column, HeapPlan[]>();
    for (const hp of this.heaps.values()) bySlot.set(hp.slot, [...(bySlot.get(hp.slot) ?? []), hp]);
    const openItem = (cell: number) => {
      const idx = itemInCell(this.layout, cell);
      const hp = idx === null ? undefined : this.heaps.get(idx);
      return hp && this.model.byCell.get(cell)?.height === hp.z ? idx : null;
    };
    const overlays: PaintOverlays = {
      crack: (cell) => this.crackAt(site, cell),
      shine: (cell) => isShining(this.layout, site, cell),
      alpha: (col) => (see.has(col) ? HEAP.see : 1),
      after: (c, col, ink) => {
        for (const hp of bySlot.get(col) ?? []) {
          this.pitGhost(ink, hp);
          this.paintHeap(c, hp, ink);
        }
      },
      joined: (a, b) => {
        const idx = openItem(a);
        return idx !== null && idx === openItem(b);
      },
      eraseRimTops: true,
    };
    painter.paint(ctx, overlays);
    this.tex.refresh();
    this.shine?.sync(this.shineSpots(site));
  }

  private shineSpots(site: SiteState): ShineSpot[] {
    const out: ShineSpot[] = [];
    for (const cell of site.shine ?? []) {
      const col = this.model.byCell.get(cell);
      if (!col || !isShining(this.layout, site, cell)) continue;
      const [x, y] = this.proj.pt(col.x + 0.5, col.y + 0.5, col.height);
      out.push({ cell, x: x - this.ox, y: y - this.oy });
    }
    return out;
  }

  private crackAt(site: SiteState, cell: number): CrackDecal | null {
    const tile = tileState(this.layout, site, cell);
    if (!tile.ground || tile.hardness <= 0) return null;
    const gear = useGame.getState().sortie?.gear;
    const need = gear ? toolTaps(gear, tile.ground) : undefined;
    const gain = need ? Math.ceil(tile.hardness / need) : 1;
    const step = crackStep(crackStage(Math.ceil(tile.hitsInLayer / gain), Math.ceil(tile.hardness / gain)));
    if (step === 0) return null;
    let variants = this.crackSets.get(tile.ground);
    if (!variants) {
      variants = 0;
      while (variants < CRACK_VARIANTS && this.art.has(crackName(tile.ground, variants + 1, 1))) variants++;
      this.crackSets.set(tile.ground, variants);
    }
    if (variants === 0) return null;
    const pick = createRng(`${site.seed}|crack|${cell}|${tile.cleared}`);
    const name = crackName(tile.ground, pick.int(1, variants), step);
    if (!this.art.has(name)) return null;
    return { img: this.textures.get(this.art.key(name)).getSourceImage() as HTMLImageElement, mirror: pick.next() < 0.5 };
  }

  private planHeaps(site: SiteState): Map<number, HeapPlan> {
    const out = new Map<number, HeapPlan>();
    const found = useGame.getState().sortie?.found ?? [];
    const { w } = this.layout;
    const p = this.proj;
    const order = this.drawOrder();
    this.layout.items.forEach((it, idx) => {
      if (found.includes(idx) || remainingCount(site, this.layout, idx) <= 0) return;
      if (uncoveredCells(this.layout, site, idx).length === 0) return;
      const xs = it.cells.map((c) => c % w);
      const ys = it.cells.map((c) => Math.floor(c / w));
      const bx0 = Math.min(...xs);
      const by0 = Math.min(...ys);
      const bw = Math.max(...xs) - bx0 + 1;
      const bh = Math.max(...ys) - by0 + 1;
      const z = this.model.k - it.layer;
      const revealed = isRevealed(this.layout, site, idx);
      const heapName = revealed ? null : this.heapArt(site, idx, `${bw}x${bh}`);
      const traits = pieceTraits(it.itemId, site.seed, idx, 0);
      const name = heapName ?? itemArtName(this.art, it.itemId, traits, true);
      if (!this.art.has(name)) return;
      const key = heapName ? this.art.key(name) : traitTexture(this, this.art.key(name), it.itemId, traits, this.art);
      const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
      let rect: { x: number; y: number; w: number; h: number };
      let flip = false;
      let base: Pt[][] | undefined;
      let mat: Mat | undefined;
      const anchor = heapName ? (HEAP_ANCHORS as Record<string, { loose: number[] }>)[heapName] : undefined;
      if (anchor) {
        const [u0, u1, v1, v0] = anchor.loose as [number, number, number, number];
        const m = HEAP_LOOSE.margin;
        const mirror = HEAP_LOOSE.mirror && createRng(`${site.seed}|heap-mirror|${idx}`).next() < 0.5;
        let k: number;
        let sx = 1;
        let sy = 1;
        let ox: number;
        let oy: number;
        if ((anchor as { inside?: boolean }).inside) {
          k = Math.min((bw - 2 * m) / (u1 - u0), (bh - 2 * m) / (v1 - v0));
          if (bw > bh) sx = Math.max(1, (bw - 2 * m) / (k * (u1 - u0)));
          if (bh > bw) sy = Math.max(1, (bh - 2 * m) / (k * (v1 - v0)));
          const uc = (u0 + u1) / 2;
          [ox, oy] = p.pt(bx0 + bw / 2 + k * sx * (mirror ? uc : -uc), by0 + bh / 2 - k * sy * ((v0 + v1) / 2), z);
        } else {
          k = (bw - 2 * m) / (u1 - u0);
          sy = bh > bw ? Math.min(HEAP_LOOSE.stretchMax, Math.max(1, (bh - 2 * m) / (k * (v1 - v0)))) : 1;
          [ox, oy] = p.pt(bx0 + m + k * (mirror ? u1 : -u0), by0 + bh - m - k * sy * v1, z);
        }
        const a0 = p.pt(0, 0, z);
        const ax = p.pt(100, 0, z);
        const ay = p.pt(0, 100, z);
        const B: Mat = [(ax[0] - a0[0]) / 100 / p.C, (ax[1] - a0[1]) / 100 / p.C, (ay[0] - a0[0]) / 100 / p.C, (ay[1] - a0[1]) / 100 / p.C, 0, 0];
        const lin = matMul(matMul(B, [(mirror ? -1 : 1) * sx, 0, 0, sy, 0, 0]), matInv(B));
        mat = [lin[0] * k * p.C, lin[1] * k * p.C, lin[2] * k * p.C, lin[3] * k * p.C, ox, oy];
        rect = matBounds(mat, src.width, src.height);
        base = it.cells
          .map((c) => this.model.byCell.get(c))
          .filter((col): col is Column => !!col && col.height === z)
          .map((col) => heapCellClip(this.model, p, col, z, rect))
          .filter((cut) => cut.length >= 3);
      } else {
        const fw = bw * p.C;
        const fh = bh * p.top;
        const upright = it.rot % 2 === 1;
        const k0 = upright
          ? Math.min(fw / src.width, fh / src.height) * HEAP.scale
          : spriteScale(src.width, src.height, 0, bw, fh / p.C, p.C, itemSize(it.itemId)) * HEAP.scale;
        const k = Math.min(k0, (HEAP.maxH * fh) / src.height);
        const [cx, cy] = p.pt(bx0 + bw / 2, by0 + bh / 2, z);
        rect = { x: cx - (src.width * k) / 2, y: cy - (src.height * k) / 2, w: src.width * k, h: src.height * k };
        flip = !upright && it.rot === 2;
      }
      mat ??= flip ? [-rect.w / src.width, 0, 0, rect.h / src.height, rect.x + rect.w, rect.y] : [rect.w / src.width, 0, 0, rect.h / src.height, rect.x, rect.y];
      let slot: Column | null = null;
      for (const c of it.cells) {
        const col = this.model.byCell.get(c);
        if (col && col.height === z && (!slot || order.get(col)! > order.get(slot)!)) slot = col;
      }
      if (!slot) return;
      const prism: Pt[][] = [];
      for (const c of it.cells) {
        const col = this.model.byCell.get(c);
        if (!col || col.height !== z) continue;
        const { x, y } = col;
        const k = this.model.k;
        const P = (a: number, b: number, h: number) => p.pt(a, b, h);
        prism.push(
          [P(x, y, z), P(x + 1, y, z), P(x + 1, y + 1, z), P(x, y + 1, z)],
          [P(x, y, k), P(x + 1, y, k), P(x + 1, y + 1, k), P(x, y + 1, k)],
          [P(x, y + 1, k), P(x + 1, y + 1, k), P(x + 1, y + 1, z), P(x, y + 1, z)],
          [P(x, y, k), P(x + 1, y, k), P(x + 1, y, z), P(x, y, z)],
          [P(x, y, k), P(x, y + 1, k), P(x, y + 1, z), P(x, y, z)],
          [P(x + 1, y, k), P(x + 1, y + 1, k), P(x + 1, y + 1, z), P(x + 1, y, z)],
        );
      }
      const px = (base ?? prism).flat();
      if (px.length === 0) return;
      const vx0 = Math.max(rect.x, Math.min(...px.map((v) => v[0])));
      const vy0 = Math.max(rect.y, Math.min(...px.map((v) => v[1])));
      const vx1 = Math.min(rect.x + rect.w, Math.max(...px.map((v) => v[0])));
      const vy1 = Math.min(rect.y + rect.h, Math.max(...px.map((v) => v[1])));
      out.set(idx, {
        idx, key, src, ...rect, mat, z, slot, prism, base,
        vis: { x: vx0, y: vy0, w: Math.max(0, vx1 - vx0), h: Math.max(0, vy1 - vy0) }, cover: [], blockers: [],
        dug: [...this.model.byCell.values()].filter((c) => c.height < this.model.k).map((c) => faceQuads(this.model, p, c).top).filter((q) => quadOverRect(q, rect)),
        full: isDusty(this.layout, site, idx),
      });
    });
    return out;
  }

  private heapGround(site: SiteState, idx: number): string {
    const it = this.layout.items[idx]!;
    const count = new Map<string, number>();
    for (const c of it.cells) {
      const g = dustGround(this.layout, idx, c);
      const kind = g === "planks" || g === "dug" ? "sand" : g;
      count.set(kind, (count.get(kind) ?? 0) + 1);
    }
    const most = Math.max(...count.values());
    const leaders = [...count.keys()].filter((g) => count.get(g) === most).sort();
    return leaders.length === 1 ? leaders[0]! : createRng(`${site.seed}|heap|${idx}`).pick(leaders);
  }

  private heapArt(site: SiteState, idx: number, shape: string): string | null {
    for (const g of [this.heapGround(site, idx), "sand"]) {
      const variants: string[] = [];
      for (let n = 1; n <= HEAP_VARIANTS && this.art.has(`heap_${g}_${shape}_${n}`); n++) variants.push(`heap_${g}_${shape}_${n}`);
      if (variants.length > 0) return createRng(`${site.seed}|heap-variant|${idx}`).pick(variants);
      if (this.art.has(`heap_${g}_${shape}`)) return `heap_${g}_${shape}`;
    }
    return null;
  }

  private drawOrder(): Map<Column, number> {
    const order = new Map<Column, number>();
    let i = 0;
    for (const row of this.model.rows) for (const col of row) order.set(col, i++);
    return order;
  }

  private seeThrough(heaps: Map<number, HeapPlan>): Set<Column> {
    const out = new Set<Column>();
    const order = this.drawOrder();
    for (const hp of heaps.values()) {
      if (hp.vis.w <= 0 || hp.vis.h <= 0) continue;
      const after = order.get(hp.slot)!;
      const cands: { col: Column; faces: Pt[][]; hidden: number }[] = [];
      for (const [col, at] of order) {
        if (at <= after) continue;
        const q = faceQuads(this.model, this.proj, col);
        const fs = [topQuad(this.model, this.proj, col), q.front, q.side].filter((f): f is Pt[] => !!f);
        if (fs.some((f) => quadOverRect(f, hp.vis))) cands.push({ col, faces: fs, hidden: 0 });
      }
      if (cands.length === 0) continue;
      let seen = 0;
      const N = HEAP.samples;
      const inHeap = (cx: number, cy: number) =>
        (hp.base ? hp.base.some((cut) => inHeapClip(cut, cx, cy)) : hp.prism.some((q) => inQuad(q, cx, cy))) && this.heapOpaque(hp, cx, cy);
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const cx = hp.vis.x + ((i + 0.5) / N) * hp.vis.w;
          const cy = hp.vis.y + ((j + 0.5) / N) * hp.vis.h;
          if (!inHeap(cx, cy)) continue;
          seen++;
          for (const c of cands) if (c.faces.some((q) => inQuad(q, cx, cy))) c.hidden++;
        }
      }
      for (const c of cands) {
        if (seen > 0 && c.hidden / seen >= HEAP.seeCol) {
          out.add(c.col);
          hp.cover.push(...c.faces);
        } else {
          hp.blockers.push(...c.faces);
        }
      }
    }
    return out;
  }

  private pitGhost(ctx: CanvasRenderingContext2D, hp: HeapPlan) {
    if (hp.cover.length === 0) return;
    const p = this.proj;
    const m = this.model;
    const it = this.layout.items[hp.idx]!;
    const open = new Set(it.cells.filter((c) => m.byCell.get(c)?.height === hp.z));
    const z = hp.z;
    const segs: Pt[][] = [];
    for (const cell of open) {
      const col = m.byCell.get(cell)!;
      const { x, y } = col;
      const s = m.at(x, y + 1);
      const e = m.at(x + 1, y);
      const mine = (n: Column | undefined) => !!n && n.cell >= 0 && open.has(n.cell);
      const higher = (n: Column | undefined) => !!n && n.height > z && !mine(n);
      if (higher(s)) {
        segs.push([p.pt(x, y + 1, z), p.pt(x + 1, y + 1, z)]);
        if (!mine(m.at(x - 1, y))) segs.push([p.pt(x, y + 1, z), p.pt(x, y + 1, s!.height)]);
        if (!mine(e)) segs.push([p.pt(x + 1, y + 1, z), p.pt(x + 1, y + 1, s!.height)]);
      }
      if (higher(e)) {
        segs.push([p.pt(x + 1, y, z), p.pt(x + 1, y + 1, z)]);
        if (!mine(m.at(x, y - 1))) segs.push([p.pt(x + 1, y, z), p.pt(x + 1, y, e!.height)]);
        if (!mine(s)) segs.push([p.pt(x + 1, y + 1, z), p.pt(x + 1, y + 1, e!.height)]);
      }
    }
    if (segs.length === 0) return;
    ctx.save();
    ctx.beginPath();
    for (const q of hp.cover) {
      ctx.moveTo(q[0]![0], q[0]![1]);
      for (let i = 1; i < q.length; i++) ctx.lineTo(q[i]![0], q[i]![1]);
      ctx.closePath();
    }
    ctx.clip("nonzero");
    ctx.strokeStyle = `rgba(${OUTLINE.color}, 1)`;
    ctx.lineWidth = OUTLINE.crease * p.C;
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const [a, b] of segs) {
      ctx.moveTo(a![0], a![1]);
      ctx.lineTo(b![0], b![1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  private paintHeap(ctx: CanvasRenderingContext2D, hp: HeapPlan, ink?: CanvasRenderingContext2D) {
    const W = Math.ceil(hp.w) + 2;
    const H = Math.ceil(hp.h) + 2;
    const off = (this.heapCanvas ??= document.createElement("canvas"));
    off.width = W;
    off.height = H;
    const g = off.getContext("2d")!;
    const draw = () => {
      g.save();
      g.translate(-hp.x, -hp.y);
      if (hp.base) {
        g.beginPath();
        for (const cut of hp.base) {
          g.moveTo(cut[0]![0], cut[0]![1]);
          for (const [x, y] of cut.slice(1)) g.lineTo(x, y);
          g.closePath();
        }
        g.clip("nonzero");
      }
      g.transform(...hp.mat);
      g.drawImage(hp.src, 0, 0);
      g.restore();
    };
    const path = (quads: Pt[][]) => {
      g.beginPath();
      for (const q of quads) {
        g.moveTo(q[0]![0] - hp.x, q[0]![1] - hp.y);
        for (let i = 1; i < q.length; i++) g.lineTo(q[i]![0] - hp.x, q[i]![1] - hp.y);
        g.closePath();
      }
    };
    draw();
    if (!hp.base) {
      g.globalCompositeOperation = "destination-in";
      path([...hp.prism, ...hp.dug]);
      g.fill("nonzero");
      if (hp.cover.length > 0) {
        g.globalCompositeOperation = "destination-out";
        path(hp.cover);
        g.fill("nonzero");
        g.globalCompositeOperation = "source-over";
        g.save();
        path(hp.prism);
        g.clip("nonzero");
        draw();
        g.restore();
      }
    }
    g.globalCompositeOperation = "source-over";
    ctx.drawImage(off, hp.x, hp.y);
    if (ink) {
      ink.save();
      ink.globalCompositeOperation = "destination-out";
      ink.drawImage(off, hp.x, hp.y);
      ink.restore();
    }
  }

  private heapVisible(hp: HeapPlan, cx: number, cy: number): boolean {
    if (hp.base && !hp.base.some((cut) => inHeapClip(cut, cx, cy))) return false;
    if (hp.blockers.some((q) => inQuad(q, cx, cy))) return false;
    if (hp.base) return true;
    if (hp.prism.some((q) => inQuad(q, cx, cy))) return true;
    return hp.dug.some((q) => inQuad(q, cx, cy)) && !hp.cover.some((q) => inQuad(q, cx, cy));
  }

  private heapAt(hp: HeapPlan, cx: number, cy: number): boolean {
    return this.heapVisible(hp, cx, cy) && this.heapOpaque(hp, cx, cy);
  }

  private heapOpaque(hp: HeapPlan, cx: number, cy: number): boolean {
    if (cx < hp.x || cy < hp.y || cx >= hp.x + hp.w || cy >= hp.y + hp.h) return false;
    let px = this.heapPixels.get(hp.key);
    if (!px) {
      const c = document.createElement("canvas");
      c.width = hp.src.width;
      c.height = hp.src.height;
      const g = c.getContext("2d", { willReadFrequently: true })!;
      g.drawImage(hp.src, 0, 0);
      px = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
      this.heapPixels.set(hp.key, px);
    }
    const inv = matInv(hp.mat);
    const ix = Math.floor(inv[0] * cx + inv[2] * cy + inv[4]);
    const iy = Math.floor(inv[1] * cx + inv[3] * cy + inv[5]);
    if (ix < 0 || iy < 0 || ix >= px.w || iy >= px.h) return false;
    return px.data[(iy * px.w + ix) * 4 + 3]! >= HEAP.hit;
  }

  private onTap(x: number, y: number) {
    const site = this.site();
    if (!site) return;
    const state = useGame.getState();
    for (const hp of this.heaps.values()) {
      if (hp.full && !state.sortie?.found.includes(hp.idx) && this.heapAt(hp, x + this.ox, y + this.oy)) {
        state.openClean(hp.idx);
        return;
      }
    }
    const hit = hitTest(this.model, this.proj, x + this.ox, y + this.oy);
    if (!hit || hit.col.rim) {
      if (!this.life?.tap(x, y)) this.land?.tap(x, y);
      return;
    }
    const cell = hit.col.cell;
    const idx = itemInCell(this.layout, cell);
    if (idx !== null && isDusty(this.layout, site, idx) && !state.sortie?.found.includes(idx)) {
      state.openClean(idx);
      return;
    }
    const hitGround = tileState(this.layout, site, cell).ground;
    const result = state.dig(cell);
    if (!result) return;
    if (!result.ok) {
      if (result.reason === "item") EventBus.emit(GameEvents.Toast, t("dig.finish_item_first"));
      if (result.reason === "no_stamina") {
        noStamina();
        EventBus.emit(GameEvents.Toast, t("dig.no_stamina"));
      }
      return;
    }
    digHit(hitGround, result.brokeLayer);
    vibrate(result.brokeLayer ? 16 : 8, state.settings.sound);
    const top = topQuad(this.model, this.proj, hit.col);
    if (result.brokeLayer && this.tex) this.fx?.shatter(this.tex.getSourceImage() as HTMLCanvasElement, top, this.ox, this.oy, hitGround);
    this.fx?.hit(x, y, hitGround, top.map(([px, py]) => [px - this.ox, py - this.oy] as Pt), result.brokeLayer);
    if (result.strong) this.fx?.label(x, y, t("progress.strong_hit"), "#ffd166");
    if (result.free) this.fx?.label(x, y, t("progress.free_hit"), "#9ee6d8", result.strong ? 1 : 0);
    this.repaint();
    for (const r of result.uncovered) {
      if (!this.crab) {
        this.plantFlag(r);
        continue;
      }
      const spot = this.flagSpot(r);
      this.crab.found({ id: r, spot, plant: (tilt) => this.plantFlag(r, tilt) });
    }
    if (result.uncovered.length > 0) uncoverPop();
    for (const r of result.uncovered) this.prepareClean(r);
  }

  private prepareClean(idx: number) {
    const style = this.art.folder;
    this.time.delayedCall(120, () => {
      const site = this.site();
      if (site) void prepareClean(site, idx, style);
    });
  }

  private flyToFound(idx: number) {
    const it = this.layout.items[idx]!;
    const { x, y } = this.itemSpot(idx);
    const site = this.site();
    if (!site) return;
    const traits = pieceTraits(it.itemId, site.seed, idx, 0);
    const name = itemArtName(this.art, it.itemId, traits, true);
    const rarity = Phaser.Display.Color.HexStringToColor(itemsData.rarities[getItem(it.itemId).rarity].color).color;
    const token = this.art.has(name) ? this.add.image(x, y, traitTexture(this, this.art.key(name), it.itemId, traits, this.art)) : this.add.circle(x, y, 40, rarity);
    token.setScale(110 / Math.max(token.width, token.height));
    token.setDepth(Depth.fx + 5);
    this.tweens.chain({
      targets: token,
      tweens: [
        { y: y - 70, scale: token.scale * 1.25, duration: 260, ease: "Back.easeOut" },
        { y: y - 400, alpha: 0, scale: token.scale * 0.6, duration: 380, ease: "Quad.easeIn" },
      ],
      onComplete: () => token.destroy(),
    });
  }
}
