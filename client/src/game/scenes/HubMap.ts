import * as Phaser from "phaser";
import { eventsData, getEvent, type HubNodeDef } from "@scrab/shared/data";
import { difficultyDef, findsProgressPercent, type SiteState } from "@scrab/shared/digsite";
import { createRng } from "@scrab/shared/rng";
import { getHubNode, homeRegion, hubNodeState, hubPaths, hubRegions, hubRegionState, isSiteEmpty, regionNodes, regionOpenSiteCount, regionZones, zoneArea, zoneSites, zoneSpotPoints, type HubNodeState, type HubRegionState } from "@scrab/shared/hub";
import type { HubRegionDef } from "@scrab/shared/data";
import { siteLayout } from "@scrab/shared/sortie";
import { ck, t } from "../../i18n";
import { hubNodeName, useHub, type HubView } from "../../state/hub";
import { closeClouds, openClouds, useCloudCurtain } from "../../state/cloudCurtain";
import { anchors } from "../../state/tutorialAnchors";
import { useLayout } from "../../ui/layout";
import { useGame } from "../../state/store";
import { EventBus, GameEvents } from "../EventBus";
import { GLYPH_SIZE, type HubGlyph } from "../hubArt";
import { HUB_UNIT, type TerrainNode, type TerrainProp } from "../hubTerrain";
import { drawFlatProp, flatPropSize, IMAGE_HUB, paintFlatHub, paintImageHub, type ImageHub } from "../flatTerrain";
import { ShadowLayer, SunShadow } from "../shadows";
import { SHADOW_SPECS, fitSpec, type ShadowSpec } from "../castShadow";
import { hubSkyNow, useLookOverride } from "../../state/world";
import { IslandLife } from "../islandLife";
import { clearLights, publishLights, worldToClient, type LightSpot } from "../lights";
import { getArt, preloadArt } from "../art";
import { Glints, Surf, waterSheetTexture, type Coast, type GlintLook, type GlintSpot, type SurfLook } from "../surf";
import { Colors, TextStyle, fitText } from "../theme";

const TOP_RESERVE = 210;
const BOTTOM_RESERVE = 450;
const FULL_SIZE_AREA = 900;
const MIN_NODE_SCALE = 0.75;
const SIDE_MARGIN = 90;

const PLATE_UNIT = 4;
const HUB_SHADOW = { tilt: 0.75 };
const PLATE_SHADOW: ShadowSpec = { view: "lie", pivot: [0.5, 0.5], foot: [0.5, 0.55, 0.5, 0.3], h: 0.2 };
const PLATE_RADIUS = 12;
const GLYPH_UNIT = 5;
const LABEL_WIDTH = 250;

const ZONE_VIEW = { blob: 0.21, zoom: 2.6, zoomMs: 420, islandZoom: 1.6, drop: { delay: 260, stagger: 80, height: 46, ms: 420 } };

const PIN = {
  head: 30, stem: 30, ink: 4, frame: 10,
  diamond: 1.22, star: 1.3, starInner: 0.68,
};
const PIN_HIT = { pad: 52, below: 40 };
const PIN_TAG = {
  font: 21, minFont: 13, color: "#4a2c1c", maxW: 190, padX: 12, hole: 16, h: 36,
  side: { tie: -18, tilt: 8 },
  under: false,
  paper: { fill: 0xf7e8c4, shade: 0xe2c995, ink: 0x3b2418, radius: 9, line: 3 },
};
if (import.meta.env.DEV) Object.assign(window, { __scrabPinTag: PIN_TAG });
const TAG_ART = {
  side: { key: "prop_pin_tag_side", cuts: [0, 0.27, 0.9, 1], stretch: [false, true, false], body: [0.057, 0.937], hole: [0.114, 0.502] },
} as const;
type TagSide = "right" | "left";
type TagSpot = { side: TagSide; droop: number };
const TAG_SPOTS: TagSpot[] = [
  { side: "right", droop: 0 }, { side: "left", droop: 0 },
  { side: "right", droop: 22 }, { side: "left", droop: 22 }, { side: "right", droop: -22 }, { side: "left", droop: -22 },
];
const TAG_PASSES = 3;
type MarkerTag = {
  view: Phaser.GameObjects.Container; tagView: Phaser.GameObjects.Container; text: Phaser.GameObjects.Text | null; hy: number; site: SiteState;
  pin?: Phaser.GameObjects.Image;
  at: { x: number; y: number };
  box?: { x0: number; y0: number; x1: number; y1: number };
};
const PIN_BOX = { halfW: 34, h: 90, pad: 4 };
const COUNT_PIN = { color: 0xd8432f, scale: 0.78 };
const FRAME_LOOK = { ring: 0xf6c744, leaf: 0xfff0b0 };

const PIN_ART = {
  height: 88,
  bright: 1,
  fit: 0.97,
  heads: { round: { top: 0.005, bot: 0.716, aspect: 0.763 }, diamond: { top: 0.005, bot: 0.685, aspect: 0.8125 }, star: { top: 0.005, bot: 0.766, aspect: 0.865 } } as Record<string, { top: number; bot: number; aspect: number }>,
  frameHoles: {
    festive: [0.212, 0.769, 0.224, 0.719], halloween: [0.229, 0.776, 0.234, 0.775], fair: [0.211, 0.789, 0.245, 0.792],
    festive_diamond: [0.227, 0.757, 0.237, 0.701], halloween_diamond: [0.234, 0.764, 0.258, 0.724], fair_diamond: [0.225, 0.775, 0.242, 0.75],
    festive_star: [0.24, 0.758, 0.245, 0.71], halloween_star: [0.232, 0.742, 0.282, 0.765], fair_star: [0.24, 0.76, 0.261, 0.763],
  } as Record<string, [number, number, number, number]>,
};
function tintColor(color: number): number {
  const c = Phaser.Display.Color.ValueToColor(color);
  const k = (255 * PIN_ART.bright) / Math.max(c.red, c.green, c.blue, 1);
  const f = (v: number) => Math.min(255, Math.round(v * k));
  return Phaser.Display.Color.GetColor(f(c.red), f(c.green), f(c.blue));
}
function headY(shape: string, art: boolean): number {
  const h = PIN_ART.heads[shape];
  return art && h ? -PIN_ART.height * (1 - (h.top + h.bot) / 2) : -(PIN.stem + PIN.head);
}

const HUB_SURF: SurfLook = {
  period: 7,
  runup: 8,
  runupJitter: 0.3,
  retreat: 1,
  up: 0.3,
  down: 1.05,
  surfWidth: 16,
  surfAlpha: 0.95,
  oblique: 0,
  angle: 0,
  arrivalNoise: 0.5,
  noiseLength: 240,
  wet: 0.3,
  sheet: 0.85,
  sheetFront: 0.55,
  breakerFrom: 36,
  breakerLead: 0.8,
  breakerWidth: 12,
  breakerAlpha: 0.6,
  breakerCover: 0.55,
  breakerLength: 110,
  breakerWisp: 0.3,
  step: 8,
};
const ISLAND = {
  art: "island", top: 190, bottom: 210, side: 8,
  seaBelowScreens: 1,
  lit: "brightness(1.22) saturate(1.12)", litAlpha: 0.85, edge: 10,
};
const FOG = { color: "#cfc6ee", alpha: 0.82, edge: 12, blobEvery: 5200, blobR: [34, 78] as [number, number], light: 0.55, shade: 0.16, shadeColor: "#8d83b8", res: 0.33 };
const ZONE_FOG = { joinGrow: 1.04, joinDist: 60, grow: 0.93, wobble: 0.06, lobes: [2, 3, 5, 7] as number[], points: 56, edge: 12, alpha: 0.97 };

function distToPolygon(x: number, y: number, poly: { x: number; y: number }[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Phaser.Math.Clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    best = Math.min(best, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
  }
  return best;
}

function blobOutline(area: { x: number; y: number }[], seed: string, others: { x: number; y: number }[][]): { x: number; y: number }[] {
  const cx = area.reduce((s, p) => s + p.x, 0) / area.length, cy = area.reduce((s, p) => s + p.y, 0) / area.length;
  const edges = area.map((p, i) => ({ a: p, b: area[(i + 1) % area.length]!, len: Math.hypot(area[(i + 1) % area.length]!.x - p.x, area[(i + 1) % area.length]!.y - p.y) }));
  const total = edges.reduce((s, e) => s + e.len, 0);
  const rng = createRng(`zonefog|${seed}`);
  const waves = ZONE_FOG.lobes.map((lobes, i) => ({ lobes, phase: rng.next() * Math.PI * 2, weight: 1 / (i + 1.5) }));
  const wsum = waves.reduce((sum, w) => sum + w.weight, 0);
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < ZONE_FOG.points; i++) {
    let d = (i / ZONE_FOG.points) * total;
    let e = edges[0]!;
    for (const edge of edges) {
      e = edge;
      if (d <= edge.len) break;
      d -= edge.len;
    }
    const t = e.len > 0 ? d / e.len : 0;
    const x = e.a.x + (e.b.x - e.a.x) * t, y = e.a.y + (e.b.y - e.a.y) * t;
    const angle = (i / ZONE_FOG.points) * Math.PI * 2;
    const noise = waves.reduce((sum, w) => sum + Math.sin(angle * w.lobes + w.phase) * w.weight, 0) / wsum;
    const shared = others.some((o) => distToPolygon(x, y, o) < ZONE_FOG.joinDist);
    const k = (shared ? ZONE_FOG.joinGrow : ZONE_FOG.grow) + ZONE_FOG.wobble * noise;
    out.push({ x: cx + (x - cx) * k, y: cy + (y - cy) * k });
  }
  return out;
}

const FOG_MOTION = { period: 18, base: 0.7, fade: 0.3, drift: [10, 5] as [number, number], driftSlow: 1.7 };

class BakedCache<T> {
  private items = new Map<string, { keys: string[]; data: T }>();
  constructor(private keep: number) {}
  get(textures: Phaser.Textures.TextureManager, id: string): T | undefined {
    const it = this.items.get(id);
    if (!it) return undefined;
    this.items.delete(id);
    if (!it.keys.every((k) => textures.exists(k))) return undefined;
    this.items.set(id, it);
    return it.data;
  }
  put(textures: Phaser.Textures.TextureManager, id: string, keys: string[], data: T) {
    this.items.delete(id);
    this.items.set(id, { keys, data });
    for (const [old, it] of this.items) {
      if (this.items.size <= this.keep) break;
      this.items.delete(old);
      for (const k of it.keys) if (textures.exists(k)) textures.remove(k);
    }
  }
}
const bakedArt = new BakedCache<ImageHub>(2);

function cpuCanvas(textures: Phaser.Textures.TextureManager, key: string, w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  return { ctx, done: () => textures.addCanvas(key, canvas)! };
}
const bakedFog = new BakedCache<{ x0: number; y0: number }>(2);
if (import.meta.env?.DEV) Object.assign(globalThis, { __scrabFog: FOG, __scrabFogMotion: FOG_MOTION });
const ISLAND_FOCUS = { gap: 14, ms: 360 };
const ISLAND_LIGHT = {
  beacon: { r: 70, color: "#FFE9A8", power: 1, flicker: 0, glow: { r: 42, alpha: 0.8 }, add: false },
  windows: { r: 190, color: "#FFB866", power: 0.8, flicker: 0.02, glow: { r: 110, alpha: 0.2 }, add: false },
  lava: { r: 130, color: "#FF7A3C", power: 0.95, flicker: 0.09, glow: { r: 70, alpha: 0.85 }, add: true },
  beam: { length: 330, width: 78, alpha: 0.55, turn: 14, color: "255,236,180" },
  full: 0.55,
};
if (import.meta.env?.DEV) Object.assign(globalThis, { __scrabIslandLight: ISLAND_LIGHT });

const mapKey = (name: string) => `map:${name}`;

function inPolygon(x: number, y: number, pts: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!, b = pts[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function polygonArea(pts: { x: number; y: number }[]): number {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j]!.x + pts[i]!.x) * (pts[j]!.y - pts[i]!.y);
  return Math.abs(s / 2);
}

function smoothPolygon(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[]) {
  const mid = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const start = mid(pts[pts.length - 1]!, pts[0]!);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  pts.forEach((p, i) => {
    const m = mid(p, pts[(i + 1) % pts.length]!);
    ctx.quadraticCurveTo(p.x, p.y, m.x, m.y);
  });
  ctx.closePath();
}

interface IslandRegion {
  def: HubRegionDef;
  state: HubRegionState;
  pts: { x: number; y: number }[];
  fog: { x: number; y: number }[];
  area: number;
  label: { x: number; y: number };
}

interface FogArea {
  key: string;
  fog: { x: number; y: number }[];
  area: number;
  exact: boolean;
  edge?: number;
}

const HUB_LAKE: SurfLook = { ...HUB_SURF, runup: 4, breakerAlpha: 0, arrivalNoise: 0.3 };
const HUB_GLINT: GlintLook & { minSea: number } = { count: 14, size: [16, 28], life: [1.6, 3], alpha: 0.8, drift: 3, minSea: 30 };
const SURF_DEPTH = 1;
const GLINT_DEPTH = 1.5;

const INK = 0x3b2418;

interface PlateLook {
  fill: number;
  rim: number;
}

const LOOK = {
  active: { fill: 0xfff0c9, rim: 0xe8704a },
  home: { fill: 0xeaf5d8, rim: 0x4d7f39 },
  workshop: { fill: 0xe3f1ee, rim: 0x3f8f8a },
  quiet: { fill: 0xf3e3c3, rim: 0xb89868 },
  off: { fill: 0xcfc8bb, rim: 0x8c857a },
} as const satisfies Record<string, PlateLook>;

function look(node: HubNodeDef, state: HubNodeState): { glyph: HubGlyph; muted: boolean; plate: PlateLook; sub: string } {
  if (state.kind === "home") {
    return state.locked
      ? { glyph: "lock", muted: true, plate: LOOK.off, sub: t("map.level_short", { level: state.unlockLevel }) }
      : { glyph: "home", muted: false, plate: LOOK.home, sub: "" };
  }
  if (state.kind === "zone") {
    if (state.status === "locked") return { glyph: "lock", muted: true, plate: LOOK.off, sub: t("map.level_short", { level: state.unlockLevel }) };
    return state.sites.length > 0 ? { glyph: "dig", muted: false, plate: LOOK.active, sub: "" } : { glyph: "dig_quiet", muted: false, plate: LOOK.quiet, sub: "" };
  }
  if (state.kind === "workshop") {
    return state.locked
      ? { glyph: "lock", muted: true, plate: LOOK.off, sub: t("map.level_short", { level: state.unlockLevel }) }
      : { glyph: "workshop", muted: false, plate: LOOK.workshop, sub: "" };
  }
  if (state.kind === "friend_home") {
    return state.open
      ? { glyph: "cottage", muted: false, plate: LOOK.home, sub: "" }
      : { glyph: "lock", muted: true, plate: LOOK.off, sub: t("map.friend_short", { level: state.friendship }) };
  }
  return { glyph: node.kind === "event" ? "star" : node.kind === "friend_home" ? "cottage" : "stall", muted: node.kind === "friend_home", plate: LOOK.off, sub: t("map.soon") };
}

function disc(g: Phaser.GameObjects.Graphics, radius: number, unit: number, color: number, dy = 0) {
  g.fillStyle(color, 1);
  g.fillCircle(0, dy, radius * unit);
}

function headPoints(shape: string, grow: number): Phaser.Math.Vector2[] | null {
  const r = PIN.head;
  if (shape === "diamond") {
    const d = r * PIN.diamond + grow * 1.4;
    return [new Phaser.Math.Vector2(0, -d), new Phaser.Math.Vector2(d, 0), new Phaser.Math.Vector2(0, d), new Phaser.Math.Vector2(-d, 0)];
  }
  if (shape === "star") {
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const len = (i % 2 === 0 ? r * PIN.star : r * PIN.starInner) + grow * (i % 2 === 0 ? 1.6 : 1);
      pts.push(new Phaser.Math.Vector2(Math.cos(a) * len, Math.sin(a) * len));
    }
    return pts;
  }
  return null;
}

function drawFrameRing(g: Phaser.GameObjects.Graphics, shape: string, hy: number) {
  const r = PIN.head;
  const fr = r * (shape === "round" ? 1.05 : PIN.star * 0.95) + PIN.frame / 2 + PIN.ink;
  g.lineStyle(PIN.frame + PIN.ink * 2, INK, 1).strokeCircle(0, hy, fr);
  g.lineStyle(PIN.frame, FRAME_LOOK.ring, 1).strokeCircle(0, hy, fr);
  g.fillStyle(FRAME_LOOK.leaf, 1);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    g.fillEllipse(Math.cos(a) * fr, hy + Math.sin(a) * fr, PIN.frame * 0.8, PIN.frame * 0.45);
  }
}

function drawPin(g: Phaser.GameObjects.Graphics, shape: string, color: number, frame: boolean) {
  const r = PIN.head;
  const hy = -(PIN.stem + r);
  const tail = (grow: number) => {
    const half = r * 0.62 + grow;
    g.fillTriangle(-half, hy + r * 0.45, half, hy + r * 0.45, 0, grow * 1.8);
  };
  const head = (grow: number) => {
    const pts = headPoints(shape, grow);
    if (pts) g.fillPoints(pts.map((p) => new Phaser.Math.Vector2(p.x, p.y + hy)), true);
    else g.fillCircle(0, hy, r + grow);
  };
  if (frame) drawFrameRing(g, shape, hy);
  g.fillStyle(INK, 1);
  tail(PIN.ink);
  head(PIN.ink);
  g.fillStyle(color, 1);
  tail(0);
  head(0);
  g.fillStyle(0xffffff, 0.28).fillEllipse(-r * 0.38, hy - r * 0.42, r * 0.7, r * 0.42);
}

function setHit(view: Phaser.GameObjects.Container, x: number, y: number, w: number, h: number) {
  view.setSize(w, h);
  if (view.input) (view.input.hitArea as Phaser.Geom.Rectangle).setTo(x + w / 2, y + h / 2, w, h);
  else view.setInteractive(new Phaser.Geom.Rectangle(x + w / 2, y + h / 2, w, h), Phaser.Geom.Rectangle.Contains);
}

function spotPaths(points: { x: number; y: number }[]): [number, number][] {
  if (points.length < 2) return [];
  const linked = [0];
  const out: [number, number][] = [];
  while (linked.length < points.length) {
    let best: [number, number, number] | null = null;
    for (const a of linked) {
      for (let b = 0; b < points.length; b++) {
        if (linked.includes(b)) continue;
        const d = (points[a]!.x - points[b]!.x) ** 2 + (points[a]!.y - points[b]!.y) ** 2;
        if (!best || d < best[2]) best = [a, b, d];
      }
    }
    linked.push(best![1]);
    out.push([best![0], best![1]]);
  }
  return out;
}

const propSpecs = new Map<string, ShadowSpec>();

export class HubMap extends Phaser.Scene {
  private views = new Map<string, Phaser.GameObjects.Container>();
  private positions = new Map<string, { x: number; y: number }>();
  private heads = new Map<string, { x: number; y: number }>();
  private tags = new Map<string, MarkerTag>();
  private selector!: Phaser.GameObjects.Container;
  private nodeScale = 1;
  private sun: SunShadow | null = null;
  private shadows: ShadowLayer | null = null;
  private signature = "";
  private surfs: Surf[] = [];
  private glints: Glints | null = null;
  private calm = false;
  private waterFrame = 0;
  private firstSite = new Map<string, string>();
  private lockedZones: { node: HubNodeDef; pts: { x: number; y: number }[] }[] = [];
  private dropped = false;
  private moving = false;
  private view: HubView = "region";
  private regionId = "";
  private islandRegions: IslandRegion[] = [];
  private islandLit: Phaser.GameObjects.Image | null = null;
  private islandLights: { x: number; y: number; kind: "beacon" | "windows" | "lava" }[] = [];
  private beams: HTMLElement[] = [];
  private glows: { image: Phaser.GameObjects.Image; alpha: number; flicker: number; seed: number }[] = [];
  private night = 0;
  private weather = "clear";
  private nightAt = -1e9;
  private life: IslandLife | null = null;
  private fog: { image: Phaser.GameObjects.Image; x: number; y: number; sign: 1 | -1 }[] = [];
  private mapImage: HTMLImageElement | null = null;
  private artRect: { x: number; y: number; w: number; h: number } | null = null;
  private islandFocusTween: Phaser.Tweens.Tween | null = null;

  constructor() {
    super("HubMap");
  }

  preload() {
    preloadArt(this);
    this.resolveView();
    for (const art of new Set([this.mapArt(), ISLAND.art])) {
      if (art && !this.textures.exists(mapKey(art))) this.load.image(mapKey(art), `${import.meta.env.BASE_URL}art/map/${art}.webp`);
    }
  }

  private resolveView() {
    const hub = useHub.getState();
    const save = useGame.getState().save;
    this.view = hub.view;
    const wanted = hub.region ?? useGame.getState().settings.mapRegion;
    const wantedDef = hubRegions().find((r) => r.id === wanted);
    this.regionId = wantedDef && save && hubRegionState(save, wantedDef).status === "open" ? wantedDef.id : save ? homeRegion(save).id : hubRegions()[0]!.id;
    if (hub.region !== this.regionId) useHub.setState({ region: this.regionId });
  }

  private mapArt(): string | null {
    if (this.view === "island") return ISLAND.art;
    return hubRegions().find((r) => r.id === this.regionId)?.map ?? null;
  }

  create() {
    this.cameras.main.setBackgroundColor(Colors.seaDeep);
    const w = this.scale.width;
    const h = this.scale.height;
    const hub = useHub.getState();
    if (this.view === "region") useGame.getState().rememberMapRegion(this.regionId);
    hub.select(null);
    this.dropped = false;
    this.signature = "";
    this.moving = false;

    const area = { x: SIDE_MARGIN, y: TOP_RESERVE, w: w - SIDE_MARGIN * 2, h: Math.max(400, h - TOP_RESERVE - BOTTOM_RESERVE) };
    this.nodeScale = Phaser.Math.Clamp(area.h / FULL_SIZE_AREA, MIN_NODE_SCALE, 1);
    const art = this.mapArt();
    const src = art && this.textures.exists(mapKey(art)) ? (this.textures.get(mapKey(art)).getSourceImage() as HTMLImageElement) : null;
    this.mapImage = src;
    if (src) {
      this.artRect = artRectFor(this.view, src, w, h);
    } else this.artRect = null;
    const r = this.artRect ?? area;
    const at = (p: [number, number]) => ({ x: r.x + p[0] * r.w, y: r.y + p[1] * r.h });
    if (this.view === "region") {
      for (const n of regionNodes(this.regionId)) {
        if (n.kind !== "zone") this.positions.set(n.id, at(n.pos));
        else zoneSpotPoints(n.ref!).forEach((p, i) => this.positions.set(`spot:${n.ref}:${i}`, at(p)));
      }
      const save = useGame.getState().save;
      const now = useGame.getState().now;
      this.lockedZones = save
        ? regionZones(this.regionId).filter((n) => hubNodeState(save, n, now).kind === "zone" && (hubNodeState(save, n, now) as { status: string }).status === "locked")
            .map((node, _i, all) => ({ node, pts: blobOutline(zoneArea(node.ref!).map(([x, y]) => at([x, y])), node.id, all.filter((o) => o !== node).map((o) => zoneArea(o.ref!).map(([x, y]) => at([x, y])))) }))
        : [];
    }

    this.sun = new SunShadow();
    this.shadows = new ShadowLayer(this, 4, HUB_SHADOW.tilt);
    const unsubscribeLook = useLookOverride.subscribe(() => this.sun?.snap());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribeLook);
    if (this.mapImage) this.paintArt(w, h, this.mapImage);
    else this.paintTerrain(w, h);
    if (this.view === "region") this.paintFog(w, h, this.lockedZones.map((z) => ({ key: z.node.id, fog: z.pts, area: polygonArea(z.pts), exact: false, edge: ZONE_FOG.edge })));
    this.selector = this.makeSelector();
    this.draw(true);
    this.arrive();
    if (useCloudCurtain.getState().phase === "closed") this.prebakeIsland();

    void useGame.getState().refresh();
    const unsubscribeGame = useGame.subscribe((s, prev) => {
      if (s.save !== prev.save || s.now !== prev.now) this.draw();
    });
    const unsubscribeHub = useHub.subscribe((s, prev) => {
      if (s.view !== prev.view || (s.view === "region" && s.region !== prev.region && prev.region !== null)) {
        this.switchView();
        return;
      }
      if (s.selected !== prev.selected) this.moveSelector(s.selected);
    });
    const unsubscribeLayout = useLayout.subscribe((s, prev) => {
      if (s.islandCard !== prev.islandCard) this.focusIslandRegion(useHub.getState().selected);
    });
    const onResize = () => this.scene.restart();
    this.scale.once(Phaser.Scale.Events.RESIZE, onResize);
    anchors.hub = (id) => {
      if (this.view === "island") return null;
      const node = getHubNode(id);
      const pos = node.kind === "zone" ? this.heads.get(this.firstSiteOf(node.ref!) ?? "") : this.positions.get(id);
      const appW = useLayout.getState().app.w;
      const k = appW > 0 ? this.scale.width / appW : 1;
      const r = node.kind === "zone" ? PIN.head + 16 : PLATE_RADIUS * PLATE_UNIT + 12;
      return pos ? { x: pos.x / k, y: pos.y / k, r: (r * this.nodeScale) / k } : null;
    };
    const cleanup = () => {
      anchors.hub = null;
      unsubscribeGame();
      unsubscribeHub();
      unsubscribeLayout();
      this.stopIslandFocus();
      this.scale.off(Phaser.Scale.Events.RESIZE, onResize);
      this.views.clear();
      this.positions.clear();
      this.heads.clear();
      this.surfs = [];
      this.glints = null;
      this.islandRegions = [];
      this.islandLit = null;
      this.fog = [];
      this.islandLights = [];
      for (const el of this.beams) el.remove();
      this.beams = [];
      this.glows = [];
      this.life = null;
      clearLights("hub");
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);

    this.input.on("pointerdown", (p: Phaser.Input.Pointer, over: unknown[]) => {
      if (this.moving) return;
      if (this.view === "island") {
        const hit = this.islandRegions.filter((r) => inPolygon(p.worldX, p.worldY, r.pts)).sort((a, b) => a.area - b.area)[0];
        const hub = useHub.getState();
        if (hit && hub.selected === hit.def.id && hit.state.status === "open") hub.openRegion(hit.def.id);
        else hub.select(hit?.def.id ?? null);
        return;
      }
      if (over.length === 0) {
        const locked = this.lockedZones.find((z) => inPolygon(p.worldX, p.worldY, z.pts));
        useHub.getState().select(locked?.node.id ?? null);
      }
    });

    this.time.addEvent({
      delay: 15_000,
      loop: true,
      callback: () => {
        const { save, now } = useGame.getState();
        if (save && Object.values(save.sites).some((s) => s.expiresAt <= now)) void useGame.getState().refresh();
      },
    });

    EventBus.emit(GameEvents.SceneReady, this.scene.key);
  }

  private arrive() {
    const cam = this.cameras.main;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (!useHub.getState().switched) return;
    useHub.setState({ switched: false });
    if (calm) {
      openClouds();
      return;
    }
    let move = () => {};
    if (this.view === "region") {
      cam.setZoom(1.12);
      move = () => cam.zoomTo(1, ZONE_VIEW.zoomMs, "Sine.easeOut");
    }
    this.game.events.once(Phaser.Core.Events.POST_RENDER, () => requestAnimationFrame(() => {
      if (!this.sys.isActive()) return;
      move();
      openClouds();
    }));
  }

  private switchView() {
    this.stopIslandFocus();
    const cam = this.cameras.main;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    this.moving = true;
    this.input.enabled = false;
    const restart = () => {
      if (this.sys.isActive()) this.scene.restart();
    };
    if (calm) {
      restart();
      return;
    }
    const target = this.view === "island" ? this.islandRegions.find((r) => r.def.id === useHub.getState().region) : undefined;
    const zoomed = new Promise<void>((r) => {
      if (!target) return r();
      cam.pan(target.label.x, target.label.y, ZONE_VIEW.zoomMs, "Sine.easeIn");
      cam.zoomTo(ZONE_VIEW.islandZoom, ZONE_VIEW.zoomMs, "Sine.easeIn");
      this.time.delayedCall(ZONE_VIEW.zoomMs, r);
    });
    void Promise.all([closeClouds(), zoomed]).then(restart);
  }

  private terrainInput(): { nodes: TerrainNode[]; paths: [number, number][]; blobRadius?: number } {
    const nodes: TerrainNode[] = [];
    const index = new Map<string, number>();
    for (const n of regionNodes(this.regionId)) {
      if (n.kind !== "zone") {
        index.set(n.id, nodes.length);
        nodes.push({ ...this.positions.get(n.id)!, biome: n.biome });
        continue;
      }
      const first = nodes.length;
      zoneSpotPoints(n.ref!).forEach((_, i) => nodes.push({ ...this.positions.get(`spot:${n.ref}:${i}`)!, biome: n.biome }));
      index.set(n.id, first);
    }
    const paths: [number, number][] = [];
    for (const n of regionNodes(this.regionId)) {
      if (n.kind !== "zone") continue;
      const first = index.get(n.id)!;
      const count = zoneSpotPoints(n.ref!).length;
      for (const [a, b] of spotPaths(nodes.slice(first, first + count))) paths.push([first + a, first + b]);
    }
    const near = (n: HubNodeDef, to: { x: number; y: number }) => {
      if (n.kind !== "zone") return index.get(n.id)!;
      const first = index.get(n.id)!;
      let best = first;
      const count = zoneSpotPoints(n.ref!).length;
      for (let i = first; i < first + count; i++) if ((nodes[i]!.x - to.x) ** 2 + (nodes[i]!.y - to.y) ** 2 < (nodes[best]!.x - to.x) ** 2 + (nodes[best]!.y - to.y) ** 2) best = i;
      return best;
    };
    const centre = (n: HubNodeDef) => {
      if (n.kind !== "zone") return nodes[index.get(n.id)!]!;
      const first = index.get(n.id)!;
      const count = zoneSpotPoints(n.ref!).length;
      const pts = nodes.slice(first, first + count);
      return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    };
    for (const [aId, bId] of hubPaths()) {
      if (!index.has(aId) || !index.has(bId)) continue;
      const a = getHubNode(aId), b = getHubNode(bId);
      paths.push([near(a, centre(b)), near(b, centre(a))]);
    }
    return { nodes, paths, blobRadius: ZONE_VIEW.blob };
  }

  private paintArt(w: number, h: number, src: HTMLImageElement) {
    const paintH = paintHeight(this.view, h);
    const rect = this.artRect!;
    this.islandRegions = this.view !== "island" ? [] : islandRegionsIn(rect);
    {
      const { key, painted } = bakeArt(this.textures, this.view === "island" ? "island" : this.regionId, src, rect, w, paintH);
      this.paintFog(w, paintH, islandFogAreas(this.islandRegions));
      this.add.image(0, 0, key).setOrigin(0).setDepth(0);
      this.addWater(painted.coast, painted.seaDepth, w, paintH);
    }
    if (this.view === "island") {
      this.addIslandLights(rect);
      const fx = hubRegions().flatMap((r) => (r.island?.fx ?? []).map((f) => ({
        kind: f.kind, x: rect.x + f.at[0] * rect.w, y: rect.y + f.at[1] * rect.h,
        ...(f.to ? { x2: rect.x + f.to[0] * rect.w, y2: rect.y + f.to[1] * rect.h } : {}),
      })));
      this.life = new IslandLife(this, getArt(this), fx, window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
    }
  }

  private paintFog(w: number, h: number, regions: FogArea[]) {
    this.fog = [];
    const baked = bakeFog(this.textures, w, h, regions);
    if (!baked) return;
    this.fog = baked.keys.map((key, i) => ({ image: this.add.image(baked.x0, baked.y0, key).setOrigin(0).setScale(1 / FOG.res).setDepth(2.5 + i * 0.001), x: baked.x0, y: baked.y0, sign: i === 0 ? 1 : -1 }));
    this.updateFog(0);
  }

  private prebakeIsland() {
    if (this.view === "island" || !this.textures.exists(mapKey(ISLAND.art))) return;
    const src = this.textures.get(mapKey(ISLAND.art)).getSourceImage() as HTMLImageElement;
    const w = this.scale.width;
    const h = paintHeight("island", this.scale.height);
    const rect = artRectFor("island", src, w, this.scale.height);
    bakeArt(this.textures, "island", src, rect, w, h);
    bakeFog(this.textures, w, h, islandFogAreas(islandRegionsIn(rect)));
  }

  private updateFog(t: number) {
    const m = FOG_MOTION;
    const wave = Math.sin((t / m.period) * Math.PI * 2);
    const drift = (t / (m.period * m.driftSlow)) * Math.PI * 2;
    for (const f of this.fog) {
      f.image.setAlpha((this.view === "region" ? ZONE_FOG.alpha : FOG.alpha) * (m.base + f.sign * m.fade * wave));
      f.image.setPosition(f.x + f.sign * m.drift[0] * Math.sin(drift), f.y + f.sign * m.drift[1] * Math.cos(drift));
    }
  }

  private addIslandLights(rect: { x: number; y: number; w: number; h: number }) {
    this.islandLights = hubRegions().flatMap((r) => (r.island?.lights ?? []).map((l) => ({ x: rect.x + l.at[0] * rect.w, y: rect.y + l.at[1] * rect.h, kind: l.kind })));
    const glowKey = "hub-glow";
    if (!this.textures.exists(glowKey)) {
      const tex = this.textures.createCanvas(glowKey, 128, 128)!;
      const g = tex.context.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, "rgba(255,255,255,1)");
      g.addColorStop(0.35, "rgba(255,255,255,0.45)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      tex.context.fillStyle = g;
      tex.context.fillRect(0, 0, 128, 128);
      tex.refresh();
    }
    const glow = (x: number, y: number, r: number, color: string, alpha: number, flicker: number, add = true) => {
      const image = this.add.image(x, y, glowKey).setDisplaySize(r * 2, r * 2).setTint(Phaser.Display.Color.HexStringToColor(color).color).setDepth(3).setAlpha(0);
      if (add) image.setBlendMode(Phaser.BlendModes.ADD);
      this.glows.push({ image, alpha, flicker, seed: this.glows.length * 1.7 });
    };
    for (const l of this.islandLights) {
      const look = ISLAND_LIGHT[l.kind];
      glow(l.x, l.y, look.glow.r, look.color, look.glow.alpha, look.flicker, look.add);
    }
    const host = this.game.canvas.closest<HTMLElement>(".app");
    const sky = host?.querySelector(".sky") ?? null;
    this.beams = host
      ? this.islandLights.filter((l) => l.kind === "beacon").map(() => {
          const el = document.createElement("div");
          el.className = "hub-beam";
          el.setAttribute("aria-hidden", "true");
          const c = ISLAND_LIGHT.beam.color;
          Object.assign(el.style, {
            position: "absolute", left: "0", top: "0", pointerEvents: "none", opacity: "0", willChange: "transform, opacity",
            background: `linear-gradient(to right, rgba(${c},0) 0%, rgba(${c},0.45) 38%, rgba(${c},1) 50%, rgba(${c},0.45) 62%, rgba(${c},0) 100%)`,
            clipPath: "polygon(0 0, 50% 47%, 100% 0, 100% 100%, 50% 53%, 0 100%)",
            maskImage: "linear-gradient(to bottom, transparent 0%, #000 34%, #000 66%, transparent 100%)",
            webkitMaskImage: "linear-gradient(to bottom, transparent 0%, #000 34%, #000 66%, transparent 100%)",
          });
          host.insertBefore(el, sky ? sky.nextSibling : null);
          return el;
        })
      : [];
  }

  private updateIslandLights(time: number) {
    const b = ISLAND_LIGHT.beam;
    const k = Phaser.Math.Clamp(this.night / ISLAND_LIGHT.full, 0, 1);
    const turn = this.calm ? 0.6 : ((time / 1000) / b.turn) * Math.PI * 2;
    const beacons = this.islandLights.filter((l) => l.kind === "beacon");
    this.beams.forEach((el, i) => {
      const at = beacons[i];
      if (!at) return;
      const p = worldToClient(this, at.x, at.y);
      const w = b.length * 2 * p.k, h = b.width * p.k;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.opacity = String(b.alpha * k);
      el.style.transform = `translate(${p.x - w / 2}px, ${p.y - h / 2}px) rotate(${turn}rad)`;
    });
    const t = time / 1000;
    for (const g of this.glows) {
      const wob = g.flicker && !this.calm ? 1 + g.flicker * (0.6 * Math.sin(t * 7.3 + g.seed) + 0.4 * Math.sin(t * 2.9 + g.seed * 2)) : 1;
      g.image.setAlpha(g.alpha * k * wob);
    }
    if (this.night <= 0.02) {
      clearLights("hub");
      return;
    }
    const spots: LightSpot[] = this.islandLights.map((l) => {
      const look = ISLAND_LIGHT[l.kind];
      const p = worldToClient(this, l.x, l.y);
      return { x: p.x, y: p.y, r: look.r * p.k, color: look.color, power: look.power, flicker: look.flicker };
    });
    publishLights("hub", spots);
  }

  private drawIsland() {
    const { save, settings } = useGame.getState();
    if (!save) return;
    const now = useGame.getState().now;
    const signature = this.islandRegions.map((r) => `${r.def.id}:${r.state.status}:${settings.seenRegions.includes(r.def.id)}:${r.state.status === "open" ? regionOpenSiteCount(save, r.def.id, now) : 0}`).join("|");
    if (signature === this.signature) return;
    this.signature = signature;
    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    for (const r of this.islandRegions) {
      const open = r.state.status === "open";
      const name = this.add
        .text(0, 0, t(ck.region(r.def.id, "name")), {
          ...TextStyle, fontSize: "26px", fontStyle: "bold", color: open ? "#fff6e0" : "#e9e1d2", stroke: "#3b2418", strokeThickness: 6,
          align: "center", wordWrap: { width: LABEL_WIDTH, useAdvancedWrap: true },
        })
        .setOrigin(0.5, 0.5);
      const children: Phaser.GameObjects.GameObject[] = [name];
      const sub = r.state.status === "locked" ? t("map.level_short", { level: r.state.unlockLevel }) : r.state.status === "soon" ? t("map.soon") : "";
      if (sub) {
        const line = this.add
          .text(0, name.height / 2 + 2, sub, { ...TextStyle, fontSize: "20px", fontStyle: "bold", color: "#ffe7a8", stroke: "#3b2418", strokeThickness: 5 })
          .setOrigin(0.5, 0);
        fitText(line, LABEL_WIDTH, 13);
        children.push(line);
      }
      if (open && r.def.id !== homeRegion(save).id && !settings.seenRegions.includes(r.def.id)) {
        const badge = this.add.container(name.width / 2 + 16, -name.height / 2);
        const bg = this.add.graphics();
        disc(bg, 6, 4, INK);
        disc(bg, 5, 4, Colors.coral);
        badge.add([bg, this.add.text(0, -1, "!", { ...TextStyle, fontSize: "24px", fontStyle: "bold", color: "#fff6e0" }).setOrigin(0.5)]);
        this.tweens.add({ targets: badge, y: badge.y - 6, yoyo: true, repeat: -1, duration: 650, ease: "Sine.easeInOut" });
        children.push(badge);
      }
      const half = (Math.max(...children.map((c) => (c as Phaser.GameObjects.Text).width ?? 0)) / 2) * this.nodeScale + 10;
      const x = Phaser.Math.Clamp(r.label.x, half, this.scale.width - half);
      this.views.set(r.def.id, this.add.container(x, r.label.y, children).setDepth(10).setScale(this.nodeScale));
      const free = open ? regionOpenSiteCount(save, r.def.id, now) : 0;
      if (free > 0) {
        const rect = this.artRect!;
        const at = r.def.island?.count ? { x: rect.x + r.def.island.count[0] * rect.w, y: rect.y + r.def.island.count[1] * rect.h } : { x: r.label.x, y: r.label.y - name.height / 2 - 6 };
        this.views.set(`${r.def.id}:count`, this.makeCountPin(at.x, at.y, free));
      }
    }
    this.moveSelector(useHub.getState().selected);
  }

  private makeCountPin(x: number, y: number, count: number): Phaser.GameObjects.Container {
    const art = getArt(this);
    const hasArt = art.has("prop_pin_round");
    const hy = headY("round", hasArt);
    const parts: Phaser.GameObjects.GameObject[] = [];
    if (hasArt) {
      const img = this.add.image(0, 0, art.key("prop_pin_round")).setOrigin(0.5, 1);
      parts.push(img.setScale(PIN_ART.height / img.height).setTint(tintColor(COUNT_PIN.color)));
    } else {
      const g = this.add.graphics();
      drawPin(g, "round", COUNT_PIN.color, false);
      parts.push(g);
    }
    parts.push(this.add.text(0, hy, String(count), { ...TextStyle, fontSize: "30px", fontStyle: "bold", color: "#fff6e0", stroke: "#5a1a12", strokeThickness: 5 }).setOrigin(0.5));
    return this.add.container(x, y, parts).setDepth(11).setScale(this.nodeScale * COUNT_PIN.scale);
  }

  private lightRegion(id: string | null) {
    this.islandLit?.destroy();
    this.islandLit = null;
    const r = id ? this.islandRegions.find((x) => x.def.id === id) : undefined;
    const src = this.mapImage;
    if (!r || !src || !this.artRect) return;
    const key = `hub-island-lit:${r.def.id}`;
    if (!this.textures.exists(key)) {
      const { width: w, height: h } = this.scale;
      const tex = this.textures.createCanvas(key, w, h)!;
      const lc = tex.context;
      lc.filter = `blur(${ISLAND.edge}px)`;
      lc.fillStyle = "#fff";
      smoothPolygon(lc, r.pts);
      lc.fill();
      lc.filter = ISLAND.lit;
      lc.globalCompositeOperation = "source-in";
      lc.drawImage(src, this.artRect.x, this.artRect.y, this.artRect.w, this.artRect.h);
      tex.refresh();
    }
    this.islandLit = this.add.image(0, 0, key).setOrigin(0).setDepth(2).setAlpha(0);
    this.tweens.add({ targets: this.islandLit, alpha: ISLAND.litAlpha, yoyo: true, repeat: -1, duration: 900, ease: "Sine.easeInOut" });
  }

  private paintTerrain(w: number, h: number) {
    const input = { width: w, height: h, ...this.terrainInput() };
    const key = "hub-terrain-flat";
    if (this.textures.exists(key)) this.textures.remove(key);
    const tex = this.textures.createCanvas(key, w, h)!;
    const painted = paintFlatHub(tex.context, input);
    tex.refresh();
    this.add.image(0, 0, key).setOrigin(0).setDepth(0);
    for (const p of painted.props) this.addFlatProp(p);
    this.addWater(painted.coast, painted.seaDepth, w, h);
  }

  private addFlatProp(p: TerrainProp) {
    const { w, h } = flatPropSize(p.kind);
    const key = `hub-prop-flat:${p.kind}`;
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, w * 2, h * 2)!;
      const fit = drawFlatProp(tex.context, p.kind, w * 2, h * 2);
      const spec = fit && SHADOW_SPECS[fit.png];
      if (spec) propSpecs.set(key, fitSpec(spec, fit, w * 2, h * 2));
      tex.refresh();
    }
    const image = this.add.image(p.x * HUB_UNIT, p.y * HUB_UNIT, key).setOrigin(0.5, 1).setDisplaySize(w, h).setDepth(5 + p.y / 1000);
    if (p.kind === "boat") this.tweens.add({ targets: image, y: image.y - 5, yoyo: true, repeat: -1, duration: 1400 + (p.x % 7) * 120, ease: "Sine.easeInOut" });
    this.shadows?.follow(image, { spec: propSpecs.get(key) ?? { view: "none" } });
  }

  private discTexture(): string {
    const key = "hub-plate-disc";
    if (!this.textures.exists(key)) {
      const d = (PLATE_RADIUS + 1) * PLATE_UNIT * 2;
      const tex = this.textures.createCanvas(key, d, d)!;
      tex.context.fillStyle = "#fff";
      tex.context.beginPath();
      tex.context.arc(d / 2, d / 2, d / 2, 0, Math.PI * 2);
      tex.context.fill();
      tex.refresh();
    }
    return key;
  }

  private addWater(coast: Coast[], seaDepth: (x: number, y: number) => number, w: number, h: number) {
    const art = getArt(this);
    const flat = (x: number, y: number) => ({ x, y });
    const sheet = waterSheetTexture(this, "surf-sheet-hub", (r, g, b) => [r, g, b]);
    this.surfs = coast.map((c, i) => new Surf(this, art, c, flat, SURF_DEPTH, c.lake ? HUB_LAKE : HUB_SURF, 7 + i * 101, sheet));
    this.calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (this.calm) {
      for (const s of this.surfs) s.update(0.3 * HUB_SURF.period);
      return;
    }
    const stations = this.surfs.flatMap((s) => [...s.stations]);
    const spots: GlintSpot[] = [];
    for (let k = 0; k < 600 && spots.length < 80; k++) {
      const x = Math.random() * w;
      const y = h * 0.1 + Math.random() * h * 0.78;
      if (seaDepth(x, y) < HUB_GLINT.minSea) continue;
      let best = stations[0];
      for (const q of stations) if (best && (q.x - x) ** 2 + (q.y - y) ** 2 < (best.x - x) ** 2 + (best.y - y) ** 2) best = q;
      spots.push(best ? { x, y, angle: Math.atan2(best.nx, -best.ny), dx: -best.nx, dy: -best.ny } : { x, y, angle: 0, dx: 0, dy: 0 });
    }
    this.glints = new Glints(spots, flat, HUB_GLINT, art, (name, size) => {
      const img = this.add.image(0, 0, art.key(name)).setDepth(GLINT_DEPTH);
      const base = size / Math.max(img.width, img.height);
      return {
        setPosition: (x: number, y: number) => img.setPosition(x, y),
        setRotation: (r: number) => img.setRotation(r),
        setAlpha: (a: number) => img.setAlpha(a),
        setScale: (sx: number, sy: number) => img.setScale(base * sx, base * sy),
        destroy: () => img.destroy(),
      };
    });
  }

  update(time: number, delta: number) {
    if (this.sun && this.shadows) this.shadows.update(this.sun.update(delta));
    if (this.view === "island") {
      if (time - this.nightAt > 500) {
        const sky = hubSkyNow();
        this.night = sky.night;
        this.weather = sky.weather;
        this.nightAt = time;
      }
      if (this.islandLights.length) this.updateIslandLights(time);
      this.life?.update(time / 1000, delta / 1000, { night: this.night, weather: this.weather });
    }
    if (!this.calm && this.fog.length) this.updateFog(time / 1000);
    if (!this.calm && (this.waterFrame++ & 1) === 0) {
      for (const s of this.surfs) s.update(time / 1000);
      this.glints?.update(time / 1000);
    }
  }

  private glyphTexture(glyph: HubGlyph, muted: boolean): string {
    const key = `hub-glyph:flat:${glyph}:${muted ? "off" : "on"}`;
    if (this.textures.exists(key)) return key;
    const size = GLYPH_SIZE * GLYPH_UNIT;
    const tex = this.textures.createCanvas(key, size, size)!;
    tex.context.globalAlpha = muted ? .65 : 1;
    drawFlatProp(tex.context, glyph, size, size);
    tex.context.globalAlpha = 1;
    tex.refresh();
    return key;
  }

  private draw(force = false) {
    const { save, now } = useGame.getState();
    if (!save) return;
    if (this.view === "island") {
      this.drawIsland();
      return;
    }
    const states = regionNodes(this.regionId).map((n) => [n, hubNodeState(save, n, now)] as const).filter(([n, s]) => !(n.kind === "fair" && s.kind === "soon"));
    const sites = this.regionMarkers(save, now);
    const signature = states.filter(([n]) => n.kind !== "zone").map(([n, s]) => `${n.id}:${s.kind}:${"status" in s ? s.status : ""}:${look(n, s).sub}`).join("|")
      + "#" + sites.map(({ site, zone, spot }) => `${site.id}:${zone}:${spot}:${this.markerLabel(site, now)}`).join("|")
      + "#" + this.lockedZones.map((z) => z.node.id).join(",");
    if (!force && signature === this.signature) return;
    this.signature = signature;

    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    this.heads.clear();
    for (const t of this.tags.values()) t.tagView.destroy();
    this.tags.clear();
    this.firstSite.clear();
    for (const [node, state] of states) if (node.kind !== "zone") this.views.set(node.id, this.makeNode(node, state));
    for (const z of this.lockedZones) this.views.set(z.node.id, this.makeLockLabel(z.node, z.pts));
    sites.forEach(({ site, zone, spot }, i) => {
      if (!this.firstSite.has(zone)) this.firstSite.set(zone, site.id);
      this.views.set(site.id, this.makeMarker(site, zone, spot, i));
    });
    this.placeTags();
    this.dropped = true;
    const sel = useHub.getState().selected;
    if (sel && !this.views.has(sel)) useHub.getState().select(null);
    this.moveSelector(useHub.getState().selected);
  }

  private makeLockLabel(node: HubNodeDef, pts: { x: number; y: number }[]): Phaser.GameObjects.Container {
    const save = useGame.getState().save!;
    const state = hubNodeState(save, node, useGame.getState().now);
    const level = state.kind === "zone" && state.status === "locked" ? state.unlockLevel : 0;
    const at = { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
    const style = { ...TextStyle, fontStyle: "bold", color: "#fff6e0", stroke: "#3b2418", strokeThickness: 6, align: "center" };
    const name = this.add.text(0, 0, hubNodeName(node), { ...style, fontSize: "26px", wordWrap: { width: LABEL_WIDTH, useAdvancedWrap: true } }).setOrigin(0.5, 1);
    const sub = this.add.text(0, 2, t("map.level_short", { level }), { ...style, fontSize: "20px", color: "#ffe7a8", strokeThickness: 5 }).setOrigin(0.5, 0);
    return this.add.container(at.x, at.y, [name, sub]).setDepth(11).setScale(this.nodeScale);
  }

  private regionMarkers(save: NonNullable<ReturnType<typeof useGame.getState>["save"]>, now: number): { site: SiteState; zone: string; spot: number }[] {
    const out: { site: SiteState; zone: string; spot: number }[] = [];
    for (const node of regionZones(this.regionId)) {
      const state = hubNodeState(save, node, now);
      if (state.kind !== "zone" || state.status !== "open") continue;
      const zone = node.ref!;
      const sites = zoneSites(save, zone, now);
      const spots = zoneSpotPoints(zone).length;
      const used = new Set(sites.flatMap((s) => (s.spot !== undefined && s.spot < spots ? [s.spot] : [])));
      for (const site of sites) {
        let spot = site.spot !== undefined && site.spot < spots ? site.spot : -1;
        if (spot < 0) {
          spot = Array.from({ length: spots }, (_, i) => i).find((i) => !used.has(i)) ?? -1;
          if (spot < 0) continue;
          used.add(spot);
        }
        out.push({ site, zone, spot });
      }
    }
    return out;
  }

  private firstSiteOf(zone: string): string | undefined {
    return this.firstSite.get(zone);
  }

  private markerSub(site: SiteState, now: number): string {
    if (getEvent(site.eventId).scripted) return "";
    const ms = Math.max(0, site.expiresAt - now);
    const h = Math.floor(ms / 3_600_000);
    const m = Math.floor((ms % 3_600_000) / 60_000);
    return h > 0 ? t("map.tag_time", { h, m }) : t("map.tag_time_min", { m });
  }

  private markerLabel(site: SiteState, now: number): string {
    const found = !site.seed ? "" : isSiteEmpty(site) ? t("map.tag_empty") : site.visits > 0 ? `${findsProgressPercent(siteLayout(site), site)}%` : "";
    return [this.markerSub(site, now), found].filter(Boolean).join(" · ");
  }

  private makeMarker(site: SiteState, zone: string, spot: number, order: number): Phaser.GameObjects.Container {
    const pos = this.positions.get(`spot:${zone}:${spot}`)!;
    const ev = getEvent(site.eventId);
    const difficulty = site.difficulty ?? "easy";
    const color = Phaser.Display.Color.HexStringToColor(difficultyDef(difficulty).color).color;
    const shape = eventsData.markers.shape_by_rarity[ev.rarity];
    const empty = isSiteEmpty(site);

    const base = this.add.image(0, -4, this.discTexture()).setAlpha(0).setScale(0.42, 0.42);
    const art = getArt(this);
    const frameId = ev.marker?.frame;
    const hasArt = art.has(`prop_pin_${shape}`);
    const hy = headY(shape, hasArt);
    const pinParts: Phaser.GameObjects.GameObject[] = [];
    let pinImg: Phaser.GameObjects.Image | undefined;
    const pin = this.add.graphics();
    if (hasArt) {
      const frameName = frameId ? [`${frameId}_${shape}`, frameId].find((n) => art.has(`prop_pin_frame_${n}`)) : undefined;
      if (frameName) {
        const fr = this.add.image(0, hy, art.key(`prop_pin_frame_${frameName}`));
        const head = PIN_ART.heads[shape]!;
        const [x0, x1, y0, y1] = PIN_ART.frameHoles[frameName] ?? [0.25, 0.75, 0.25, 0.75];
        const ay = (y0 + y1) / 2;
        fr.setOrigin((x0 + x1) / 2, ay).setScale(
          (PIN_ART.height * head.aspect * PIN_ART.fit) / ((x1 - x0) * fr.width),
          (PIN_ART.height * (head.bot - head.top) * PIN_ART.fit) / ((y1 - y0) * fr.height),
        );
        pinParts.push(fr);
      } else if (frameId) {
        const g = this.add.graphics();
        drawFrameRing(g, shape, hy);
        pinParts.push(g);
      }
      const img = this.add.image(0, 0, art.key(`prop_pin_${shape}`)).setOrigin(0.5, 1);
      img.setScale(PIN_ART.height / img.height).setTint(tintColor(color));
      pinParts.push(img);
      pinImg = img;
    } else {
      drawPin(pin, shape, color, !!frameId);
      pinParts.push(pin);
    }

    const label = this.markerLabel(site, useGame.getState().now);
    let text: Phaser.GameObjects.Text | null = null;
    if (label) {
      text = this.add.text(0, 0, label, { ...TextStyle, fontSize: `${PIN_TAG.font}px`, fontStyle: "bold", color: PIN_TAG.color }).setOrigin(0.5, 0.5);
      fitText(text, PIN_TAG.maxW - PIN_TAG.padX * 2 - PIN_TAG.hole, PIN_TAG.minFont);
    }

    this.heads.set(site.id, { x: pos.x, y: pos.y + hy * this.nodeScale });
    const view = this.add.container(pos.x, pos.y, [base, ...pinParts]).setDepth(10 + pos.y / 10000).setScale(this.nodeScale).setAlpha(empty ? 0.55 : 1);
    const tagView = this.add.container(pos.x, pos.y).setDepth(10.5 + pos.y / 10000).setScale(this.nodeScale).setAlpha(view.alpha);
    this.tags.set(site.id, { view, tagView, text, hy, site, pin: pinImg, at: { x: pos.x, y: pos.y } });
    const hit = PIN.head + PIN_HIT.pad;
    setHit(view, -hit, hy - hit, hit * 2, -hy + hit + PIN_HIT.below);
    view.on("pointerdown", (p: Phaser.Input.Pointer) => this.tapSite(this.siteAt(p.worldX, p.worldY) ?? site));
    this.shadows?.follow(base, { spec: PLATE_SHADOW, ghost: true, turn: true });

    if (!this.dropped && !(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false)) {
      const finalAlpha = view.alpha;
      view.setAlpha(0).setY(pos.y - ZONE_VIEW.drop.height);
      tagView.setAlpha(0).setY(pos.y - ZONE_VIEW.drop.height);
      this.tweens.add({ targets: [view, tagView], y: pos.y, alpha: finalAlpha, delay: ZONE_VIEW.drop.delay + order * ZONE_VIEW.drop.stagger, duration: ZONE_VIEW.drop.ms, ease: "Bounce.easeOut" });
    }
    return view;
  }

  private siteAt(x: number, y: number): SiteState | null {
    const s = this.nodeScale;
    let tag: MarkerTag | null = null;
    let pin: MarkerTag | null = null;
    let near: { t: MarkerTag; d: number } | null = null;
    for (const t of this.tags.values()) {
      const { x: px, y: py } = t.at;
      if (t.box && x >= t.box.x0 && x <= t.box.x1 && y >= t.box.y0 && y <= t.box.y1 && (!tag || py > tag.at.y)) tag = t;
      if (Math.abs(x - px) <= PIN_BOX.halfW * s && y >= py - PIN_BOX.h * s && y <= py && (!pin || py > pin.at.y)) pin = t;
      const d = Math.hypot(x - px, y - (py + t.hy * s));
      if (d <= (PIN.head + PIN_HIT.pad) * s && (!near || d < near.d)) near = { t, d };
    }
    return (tag ?? pin ?? near?.t)?.site ?? null;
  }

  private tagBox(spot: TagSpot, tw: number): {
    x: number; y: number; w: number; h: number; hole: { x: number; y: number }; angle: number;
    aabb: { x0: number; y0: number; x1: number; y1: number };
  } {
    const h = PIN_TAG.h;
    const { side, droop } = spot;
    const hole = { x: 0, y: PIN_TAG.side.tie };
    const w = Math.max(tw + PIN_TAG.padX * 2 + PIN_TAG.hole, h * 2.4);
    const holeX = this.sideHoleX(h);
    const x = side === "right" ? -holeX : holeX - w;
    const y = hole.y - h / 2;
    const deg = (PIN_TAG.side.tilt + droop) * (side === "right" ? 1 : -1);
    const angle = Phaser.Math.DegToRad(deg);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const xs: number[] = [], ys: number[] = [];
    for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]] as const) {
      const dx = cx - hole.x, dy = cy - hole.y;
      xs.push(hole.x + dx * cos - dy * sin);
      ys.push(hole.y + dx * sin + dy * cos);
    }
    return { x, y, w, h, hole, angle, aabb: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
  }

  private sideHoleX(h: number): number {
    const look = TAG_ART.side;
    if (!getArt(this).has(look.key)) return PIN_TAG.hole * 0.7;
    const src = this.textures.get(getArt(this).key(look.key)).getSourceImage() as HTMLImageElement;
    return look.hole[0] * src.width * (h / (look.body[1] - look.body[0]) / src.height);
  }

  private placeTags() {
    const s = this.nodeScale;
    type Box = { x0: number; y0: number; x1: number; y1: number };
    const pins: (Box & { id: string })[] = [];
    for (const [id, t] of this.tags) {
      const { x, y } = t.at;
      pins.push({ id, x0: x - PIN_BOX.halfW * s, x1: x + PIN_BOX.halfW * s, y0: y - PIN_BOX.h * s, y1: y });
    }
    const fixed: Box[] = [];
    for (const [id, v] of this.views) {
      if (this.tags.has(id)) continue;
      const b = v.getBounds();
      fixed.push({ x0: b.x, y0: b.y, x1: b.right, y1: b.bottom });
    }
    const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
    const W = this.scale.width;
    const pad = PIN_BOX.pad * s;
    const order = [...this.tags.entries()].filter(([, t]) => t.text).sort(([, a], [, b]) => a.at.y - b.at.y || a.at.x - b.at.x);
    const chosen = new Map<string, { spot: TagSpot; box: Box }>();
    const pick = (id: string, t: MarkerTag) => {
      const { x, y } = t.at;
      let best: { spot: TagSpot; cost: number; box: Box } | null = null;
      TAG_SPOTS.forEach((spot, i) => {
        const { aabb: a } = this.tagBox(spot, t.text!.width);
        const box = { x0: x + a.x0 * s - pad, x1: x + a.x1 * s + pad, y0: y + a.y0 * s - pad, y1: y + a.y1 * s + pad };
        let cost = i;
        for (const p of pins) if (p.id !== id) cost += overlap(box, p);
        for (const f of fixed) cost += overlap(box, f);
        for (const [other, c] of chosen) if (other !== id) cost += overlap(box, c.box) * 2;
        cost += (Math.max(0, -box.x0) + Math.max(0, box.x1 - W)) * (box.y1 - box.y0) * 3;
        if (!best || cost < best.cost) best = { spot, cost, box };
      });
      chosen.set(id, { spot: best!.spot, box: best!.box });
    };
    for (const [id, t] of order) pick(id, t);
    for (let pass = 0; pass < TAG_PASSES; pass++) for (const [id, t] of order) pick(id, t);
    for (const [id, t] of order) this.buildTag(t, chosen.get(id)!.spot);
  }

  private buildTag(t: MarkerTag, spot: TagSpot) {
    const text = t.text!;
    const side = spot.side;
    const b = this.tagBox(spot, text.width);
    const parts: Phaser.GameObjects.GameObject[] = [];
    const art = getArt(this);
    const look = TAG_ART.side;
    let textX = b.x + b.w / 2;
    if (art.has(look.key)) {
      const strip = this.tagStrip(art.key(look.key), look, b.w, b.h);
      const fullH = b.h / (look.body[1] - look.body[0]);
      strip.setPosition(side === "left" ? b.x + b.w : b.x, b.y - fullH * look.body[0]);
      if (side === "left") strip.setScale(-1, 1);
      parts.push(strip);
      const cap = (look.cuts[1] - look.cuts[0]) * strip.getData("unit");
      textX = side === "right" ? b.x + cap * 0.75 + (b.w - cap * 0.75) / 2 : b.x + (b.w - cap * 0.75) / 2;
    } else {
      const p = PIN_TAG.paper;
      const g = this.add.graphics();
      g.fillStyle(p.ink, 1).fillRoundedRect(b.x - p.line, b.y - p.line, b.w + p.line * 2, b.h + p.line * 2, p.radius + p.line);
      g.fillStyle(p.shade, 1).fillRoundedRect(b.x, b.y, b.w, b.h, p.radius);
      g.fillStyle(p.fill, 1).fillRoundedRect(b.x, b.y, b.w, b.h - 4, p.radius);
      g.fillStyle(p.ink, 1).fillCircle(b.hole.x, b.hole.y, 5);
      g.fillStyle(p.fill, 1).fillCircle(b.hole.x, b.hole.y, 2.5);
      parts.push(g);
      textX = side === "right" ? b.x + PIN_TAG.hole + (b.w - PIN_TAG.hole) / 2 : b.x + (b.w - PIN_TAG.hole) / 2;
    }
    text.setPosition(textX, b.y + b.h / 2);
    parts.push(text);
    for (const part of parts) {
      const o = part as unknown as Phaser.GameObjects.Components.Transform;
      o.setPosition(o.x - b.hole.x, o.y - b.hole.y);
    }
    const holder = this.add.container(b.hole.x, b.hole.y, parts).setRotation(b.angle);
    t.tagView.add(holder);
    const s = this.nodeScale;
    const a = b.aabb;
    if (PIN_TAG.under && t.pin) {
      const src = t.pin;
      const k = src.scaleY;
      const over = this.add.image(0, 0, src.texture.key).setOrigin(0.5, 1).setScale(src.scaleX, k).setTint(src.tintTopLeft);
      const cx = (x: number) => Phaser.Math.Clamp(x / src.scaleX + src.width / 2, 0, src.width);
      const cy = (y: number) => Phaser.Math.Clamp(y / k + src.height, 0, src.height);
      over.setCrop(cx(a.x0), cy(a.y0), cx(a.x1) - cx(a.x0), cy(a.y1) - cy(a.y0));
      t.tagView.add(over);
    }
    t.box = { x0: t.at.x + a.x0 * s, x1: t.at.x + a.x1 * s, y0: t.at.y + a.y0 * s, y1: t.at.y + a.y1 * s };

    const hit = PIN.head + PIN_HIT.pad;
    const x0 = Math.min(-hit, a.x0), x1 = Math.max(hit, a.x1);
    const y0 = t.hy - hit, y1 = Math.max(PIN_HIT.below, a.y1 + 6);
    setHit(t.view, x0, y0, x1 - x0, y1 - y0);
  }

  private tagStrip(key: string, look: { cuts: readonly number[]; stretch: readonly boolean[]; body: readonly [number, number] }, w: number, h: number): Phaser.GameObjects.Container {
    const tex = this.textures.get(key);
    const src = tex.getSourceImage() as HTMLImageElement;
    const scale = h / (look.body[1] - look.body[0]) / src.height;
    const fixedW = look.cuts.slice(1).reduce((sum, c, i) => sum + (look.stretch[i] ? 0 : (c - look.cuts[i]!) * src.width * scale), 0);
    const stretchSrc = look.cuts.slice(1).reduce((sum, c, i) => sum + (look.stretch[i] ? (c - look.cuts[i]!) * src.width : 0), 0);
    const k = Math.max(0, w - fixedW) / Math.max(1, stretchSrc);
    const strip = this.add.container(0, 0);
    let x = 0;
    look.cuts.slice(1).forEach((c, i) => {
      const sx = Math.round(look.cuts[i]! * src.width), sw = Math.round(c * src.width) - sx;
      const name = `tag:${sx}`;
      if (!tex.has(name)) tex.add(name, 0, sx, 0, sw, src.height);
      const sxScale = look.stretch[i] ? k : scale;
      strip.add(this.add.image(x, 0, key, name).setOrigin(0, 0).setScale((sw * sxScale + 0.6) / sw, scale));
      x += sw * sxScale;
    });
    strip.setData("unit", src.width * scale);
    return strip;
  }

  private makeNode(node: HubNodeDef, state: HubNodeState): Phaser.GameObjects.Container {
    const pos = this.positions.get(node.id)!;
    const l = look(node, state);
    const r = PLATE_RADIUS * PLATE_UNIT;

    const plate = this.add.image(0, 0, this.discTexture()).setAlpha(0);
    const body = this.add.graphics();
    disc(body, PLATE_RADIUS + 1, PLATE_UNIT, INK);
    disc(body, PLATE_RADIUS, PLATE_UNIT, l.plate.rim);
    disc(body, PLATE_RADIUS - 2, PLATE_UNIT, l.plate.fill);
    const glyph = this.add.image(0, -2, this.glyphTexture(l.glyph, l.muted)).setOrigin(0.5);

    const name = this.add
      .text(0, r + 14, hubNodeName(node), {
        ...TextStyle,
        fontSize: "26px",
        fontStyle: "bold",
        color: "#fff6e0",
        stroke: "#3b2418",
        strokeThickness: 6,
        align: "center",
        wordWrap: { width: LABEL_WIDTH, useAdvancedWrap: true },
      })
      .setOrigin(0.5, 0);
    const children: Phaser.GameObjects.GameObject[] = [plate, body, glyph, name];
    if (l.sub) {
      const sub = this.add
        .text(0, r + 14 + name.height + 2, l.sub, { ...TextStyle, fontSize: "21px", fontStyle: "bold", color: "#ffe7a8", stroke: "#3b2418", strokeThickness: 5 })
        .setOrigin(0.5, 0);
      fitText(sub, LABEL_WIDTH, 13);
      children.push(sub);
    }

    const open = state.kind === "zone" && state.status === "open" ? state.sites.filter((site) => !isSiteEmpty(site)).length : 0;
    if (open > 0) {
      const badge = this.add.container(r - 6, -r + 6);
      const bg = this.add.graphics();
      disc(bg, 6, 4, INK);
      disc(bg, 5, 4, Colors.coral);
      const mark = this.add.text(0, -1, String(open), { ...TextStyle, fontSize: "24px", fontStyle: "bold", color: "#fff6e0" }).setOrigin(0.5);
      badge.add([bg, mark]);
      this.tweens.add({ targets: badge, y: badge.y - 6, yoyo: true, repeat: -1, duration: 650, ease: "Sine.easeInOut" });
      children.push(badge);
    }

    const view = this.add.container(pos.x, pos.y, children).setDepth(10).setScale(this.nodeScale).setAlpha(state.kind === "soon" ? 0.85 : 1);
    setHit(view, -r - 24, -r - 16, r * 2 + 48, r * 2 + 100);
    view.on("pointerdown", () => this.tap(node, state));
    this.shadows?.follow(plate, { spec: PLATE_SHADOW, ghost: true, turn: true });
    return view;
  }

  private tap(node: HubNodeDef, state: HubNodeState) {
    if (this.moving) return;
    const hub = useHub.getState();
    if (state.kind === "workshop" && !state.locked) {
      hub.select(null);
      useGame.getState().setWorkshopOpen(true);
      return;
    }
    if (hub.selected !== node.id) {
      hub.select(node.id);
      return;
    }
    if (state.kind === "home" && !state.locked) useGame.getState().goTo("home");
  }

  private tapSite(site: SiteState) {
    if (this.moving) return;
    const hub = useHub.getState();
    hub.select(null);
    if (isSiteEmpty(site)) {
      EventBus.emit(GameEvents.Toast, t("map.site_empty"));
      return;
    }
    useGame.getState().openPreview(site.id);
  }

  private makeSelector(): Phaser.GameObjects.Container {
    const ring = this.add.graphics();
    this.ring(ring, PLATE_RADIUS + 3, PLATE_RADIUS + 6, INK);
    this.ring(ring, PLATE_RADIUS + 4, PLATE_RADIUS + 5, 0xf6c744);
    const arrow = this.add.graphics();
    const top = -(PLATE_RADIUS + 5) * PLATE_UNIT;
    arrow.fillStyle(INK, 1).fillTriangle(-20, top - 30, 20, top - 30, 0, top - 6);
    arrow.fillStyle(0xf6c744, 1).fillTriangle(-12, top - 26, 12, top - 26, 0, top - 12);
    this.tweens.add({ targets: arrow, y: -8, yoyo: true, repeat: -1, duration: 520, ease: "Sine.easeInOut" });
    this.tweens.add({ targets: ring, alpha: 0.45, yoyo: true, repeat: -1, duration: 700, ease: "Sine.easeInOut" });
    return this.add.container(0, 0, [ring, arrow]).setDepth(9).setVisible(false);
  }

  private ring(g: Phaser.GameObjects.Graphics, inner: number, outer: number, color: number) {
    g.lineStyle((outer - inner) * PLATE_UNIT, color, 1).strokeCircle(0, 0, (inner + outer) * PLATE_UNIT / 2);
  }

  private moveSelector(id: string | null) {
    if (this.view === "island") {
      this.lightRegion(id);
      this.focusIslandRegion(id);
      return;
    }
    const site = id ? this.heads.get(id) : undefined;
    const pos = id ? site ?? this.positions.get(id) ?? this.lockedZones.find((z) => z.node.id === id)?.pts[0] : null;
    if (!pos) {
      this.selector.setVisible(false);
      return;
    }
    const k = site ? ((PIN.head + 14) / ((PLATE_RADIUS + 4.5) * PLATE_UNIT)) * this.nodeScale : this.nodeScale;
    this.selector.setPosition(pos.x, pos.y).setScale(k).setDepth(site ? 20 : 9).setVisible(!!site || !!this.positions.get(id!));
  }

  private stopIslandFocus() {
    this.islandFocusTween?.stop();
    this.islandFocusTween = null;
  }

  private focusIslandRegion(id: string | null, gap = ISLAND_FOCUS.gap, ms = ISLAND_FOCUS.ms) {
    if (this.view !== "island" || this.moving) return;
    const cam = this.cameras.main;
    let scrollY = 0;
    if (id) {
      const { islandCard, app } = useLayout.getState();
      const label = this.views.get(id);
      if (!label || islandCard?.id !== id) return;
      const canvas = this.game.canvas.getBoundingClientRect();
      const k = app.w > 0 ? this.scale.width / app.w : this.scale.width / canvas.width;
      const cardTop = (islandCard.top - canvas.top) * k;
      scrollY = Math.max(0, label.getBounds().bottom - (cardTop - gap * k));
    }
    this.stopIslandFocus();
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (calm || ms <= 0 || Math.abs(cam.scrollY - scrollY) < 0.1) {
      cam.setScroll(cam.scrollX, scrollY);
      return;
    }
    this.islandFocusTween = this.tweens.add({
      targets: cam, scrollY, duration: ms, ease: "Sine.easeInOut",
      onComplete: () => { this.islandFocusTween = null; },
    });
  }
}

function artRectFor(view: HubView, src: HTMLImageElement, w: number, h: number) {
  const box = view === "island" ? { x: ISLAND.side, y: ISLAND.top, w: w - ISLAND.side * 2, h: Math.max(300, h - ISLAND.top - ISLAND.bottom) } : { x: 0, y: 0, w, h };
  const k = view === "island" ? Math.min(box.w / src.width, box.h / src.height) : Math.max(box.w / src.width, box.h / src.height);
  return { x: box.x + (box.w - src.width * k) / 2, y: box.y + (box.h - src.height * k) / 2, w: src.width * k, h: src.height * k };
}

function paintHeight(view: HubView, h: number) {
  return view === "island" ? Math.ceil(h * (1 + ISLAND.seaBelowScreens)) : h;
}

function islandRegionsIn(rect: { x: number; y: number; w: number; h: number }): IslandRegion[] {
  const save = useGame.getState().save;
  return hubRegions().flatMap((def) => {
    if (!def.island || !save) return [];
    const pts = def.island.shape.map(([x, y]) => ({ x: rect.x + x * rect.w, y: rect.y + y * rect.h }));
    const c = def.island.label ?? [def.island.shape.reduce((s, p) => s + p[0], 0) / def.island.shape.length, def.island.shape.reduce((s, p) => s + p[1], 0) / def.island.shape.length];
    const fog = def.island.fog ? def.island.fog.map(([x, y]) => ({ x: rect.x + x * rect.w, y: rect.y + y * rect.h })) : pts;
    return [{ def, state: hubRegionState(save, def), pts, fog, area: polygonArea(fog), label: { x: rect.x + c[0] * rect.w, y: rect.y + c[1] * rect.h } }];
  });
}

function islandFogAreas(regions: IslandRegion[]): FogArea[] {
  return regions.filter((r) => r.state.status !== "open").map((r) => ({ key: r.def.id, fog: r.fog, area: r.area, exact: !!r.def.island?.fog }));
}

function bakeArt(textures: Phaser.Textures.TextureManager, view: string, src: HTMLImageElement, rect: { x: number; y: number; w: number; h: number }, w: number, h: number) {
  const id = `${view}|${src.src}|${w}x${h}|${JSON.stringify(IMAGE_HUB)}`;
  const key = `hub-art|${id}`;
  let painted = bakedArt.get(textures, id);
  if (!painted) {
    if (textures.exists(key)) textures.remove(key);
    const tex = cpuCanvas(textures, key, w, h);
    painted = paintImageHub(tex.ctx, w, h, src, rect, true);
    tex.done();
    bakedArt.put(textures, id, [key], painted);
  }
  return { key, painted };
}

function bakeFog(textures: Phaser.Textures.TextureManager, w: number, h: number, regions: FogArea[]): { keys: string[]; x0: number; y0: number } | null {
  if (regions.length === 0) return null;
  const id = JSON.stringify([w, h, FOG, regions.map((r) => [r.key, r.edge, r.exact, r.fog.length, Math.round(r.fog[0]!.x), Math.round(r.fog[0]!.y)])]);
  const keys = [`hub-fog-a|${id}`, `hub-fog-b|${id}`];
  const ready = bakedFog.get(textures, id);
  if (ready) return { keys, ...ready };
  for (const key of keys) if (textures.exists(key)) textures.remove(key);
  const pad = Math.max(FOG.edge, ...regions.map((r) => r.edge ?? 0)) * 3;
  const xs = regions.flatMap((r) => r.fog.map((p) => p.x));
  const ys = regions.flatMap((r) => r.fog.map((p) => p.y));
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - pad));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - pad));
  const bw = Math.min(w, Math.ceil(Math.max(...xs) + pad)) - x0;
  const bh = Math.min(h, Math.ceil(Math.max(...ys) + pad)) - y0;
  const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");
  const light = rgbOf("#ffffff"), shade = rgbOf(FOG.shadeColor);
  const res = FOG.res;
  const bake = (key: string, layer: number) => {
    const tex = cpuCanvas(textures, key, Math.ceil(bw * res), Math.ceil(bh * res));
    const c = tex.ctx;
    c.scale(res, res);
    const local = (r: FogArea) => r.fog.map((p) => ({ x: p.x - x0, y: p.y - y0 }));
    c.fillStyle = "#fff";
    for (const r of regions) {
      c.filter = `blur(${(r.edge ?? FOG.edge) * res}px)`;
      const pts = local(r);
      if (r.exact) {
        c.beginPath();
        pts.forEach((p, i) => (i === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y)));
        c.closePath();
      } else smoothPolygon(c, pts);
      c.fill();
    }
    c.filter = "none";
    c.globalCompositeOperation = "source-atop";
    c.fillStyle = FOG.color;
    c.fillRect(0, 0, bw, bh);
    const blob = (x: number, y: number, rad: number, color: string, alpha: number) => {
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `rgba(${color},${alpha})`);
      g.addColorStop(1, `rgba(${color},0)`);
      c.fillStyle = g;
      c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    };
    for (const r of regions) {
      const rng = createRng(`fog|${layer}|${r.key}`);
      const xr = r.fog.map((p) => p.x), yr = r.fog.map((p) => p.y);
      const bx = Math.min(...xr), by = Math.min(...yr), bwR = Math.max(...xr) - bx, bhR = Math.max(...yr) - by;
      const n = Math.max(4, Math.round(r.area / FOG.blobEvery));
      for (let i = 0, placed = 0; i < n * 8 && placed < n; i++) {
        const px = bx + rng.next() * bwR, py = by + rng.next() * bhR;
        if (!inPolygon(px, py, r.fog)) continue;
        placed++;
        const rad = FOG.blobR[0] + rng.next() * (FOG.blobR[1] - FOG.blobR[0]);
        blob(px - x0 + rad * 0.25, py - y0 + rad * 0.3, rad * 1.05, shade, FOG.shade);
        blob(px - x0, py - y0, rad, light, FOG.light);
      }
    }
    c.globalCompositeOperation = "source-over";
    tex.done();
  };
  keys.forEach((key, i) => bake(key, i));
  bakedFog.put(textures, id, keys, { x0, y0 });
  return { keys, x0, y0 };
}
