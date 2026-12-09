import artPaths from "../../src/game/artPaths.json";
import {
  CAST, SHADOW_RGB, SHADOW_SPECS, centroid, feetOf, lampProject, lieOffset, partShadow, skew, sunProject,
  type Pt, type ShadowFoot, type ShadowPart, type ShadowProject, type ShadowSpec, type ShadowView,
} from "../../src/game/castShadow";
import { computeShadow, lightAt } from "../../src/game/look";
import { CAMP_LIGHTS, LAMP, lampWobble } from "../../src/game/lightLook";
import { PROPS } from "../../src/game/campArt";
import type { SeasonId } from "@scrab/shared/data";
import { GROUPS, SPRITES, isLoose, looseSpec } from "./sprites";


const ART = (window as unknown as { __SCRAB_ART?: string }).__SCRAB_ART;
const spriteUrl = (name: string) => ART ? `${ART}${name}.webp` : `/art/flat/${(artPaths.flat as Record<string, string>)[name] ?? `${name}.webp`}`;
const BLOB = { alpha: 0.75, grow: 1.15, flat: 0.22, hard: 0.6 };
const LAMP_LOOK = { alpha: 0.45, sharp: 0.6 };
const SOFT_DIV = 27;
const GRID = { step: 0.125, color: "rgba(110, 80, 40, 0.14)" };
const MARK = { pivot: "#d9480f", foot: "#0b7285", body: "#7b2f9e", sel: "#e03131", lamp: "#f2a900", ink: "#2a2138" };
const HIT = { mouse: 10, touch: 22 };
const SAVE_MS = 700;
const CAMP_PIXEL = 6;
const NEW_LIGHT = { up: 0.3, r: 1.2, color: "#FFD58A", power: 0.75, flicker: 0.06 };

const VIEW_NOTE: Record<ShadowView, string> = {
  stand: "Стоит. Силуэт выше линии опоры ложится на землю скосом. Для тонких вещей: флажок, пальма, краб, трава.",
  body: "Объёмная. Тень от тел-заместителей: углы следа на земле и высота. Для ящика, стола, палатки, ведра.",
  lie: "Лежит объёмно. Силуэт сдвигается по свету на высоту вещи. Для камней, бутылки, лодки.",
  lamp: "Фонарь. Тень даёт только ножка: полоса над линией опоры.",
  light: "Светится целиком. Только пятно копоти под ним.",
  air: "Летит. Сжатый бледный силуэт на земле под ней.",
  none: "Без тени: плоская на земле, висит или плывёт.",
};
const MODE_HINT: Record<Mode, string> = {
  move: "Тяни ручки. Пустое место двигает вид, колесо или два пальца приближают.",
  pivot: "Тапни туда, где вещь стоит на земле: середина линии опоры.",
  foot: "Тапни, чтобы поставить пятно касания. Ручки справа и снизу меняют размер.",
  part: "Тапай по углам следа на земле, по кругу. Ромб сверху поднимает тело. Другое тело: «Новое тело».",
};
const SEASONS: [SeasonId, string][] = [["summer", "Лето"], ["spring", "Весна"], ["autumn", "Осень"], ["winter", "Зима"]];
const WEATHERS: [string, string][] = [
  ["clear", "Ясно"], ["heat", "Жара"], ["wind", "Ветер"], ["frost", "Мороз"], ["cloudy", "Облачно"], ["rain", "Дождь"], ["fog", "Туман"], ["thunderstorm", "Гроза"],
];


type Mode = "move" | "pivot" | "foot" | "part";
type Handle =
  | { k: "pivot" }
  | { k: "foot"; i: number; h: "c" | "rx" | "ry" }
  | { k: "vert"; i: number; v: number }
  | { k: "z1"; i: number }
  | { k: "band" }
  | { k: "lamp" }
  | { k: "glow" }
  | { k: "reach" };

const st = {
  name: SPRITES[0]!.name,
  mode: "move" as Mode,
  part: -1,
  foot: -1,
  vert: -1,
  newPart: false,
  light: { kind: "sun" as "sun" | "lamp", hour: 9, season: "summer" as SeasonId, weather: "clear", tilt: 0.87, lamp: { u: 1.05, v: 1.15, h: 1.4 } },
  compare: "draft" as "draft" | "game",
  spriteAlpha: 1,
  marks: true,
  air: 0.6,
  night: false,
  view: { k: 1, ox: 0, oy: 0 },
  fitted: "",
  moved: false,
};

const drafts = new Map<string, ShadowSpec>();
const autos = new Map<string, ShadowSpec>();

interface Art {
  img: HTMLImageElement;
  w: number;
  h: number;
  sil: HTMLCanvasElement;
  box: { x0: number; x1: number; y0: number; y1: number };
  fades: Map<string, HTMLCanvasElement>;
}
const arts = new Map<string, Art | "loading" | "missing">();

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const entry = (name: string) => SPRITES.find((s) => s.name === name)!;


function art(name: string): Art | null {
  const a = arts.get(name);
  if (a && a !== "loading" && a !== "missing") return a;
  if (a) return null;
  arts.set(name, "loading");
  const img = new Image();
  img.onload = () => {
    arts.set(name, prepare(name, img));
    requestRender();
    refreshList();
    refreshPanel();
  };
  img.onerror = () => {
    arts.set(name, "missing");
    requestRender();
  };
  img.src = spriteUrl(name);
  return null;
}

function prepare(name: string, img: HTMLImageElement): Art {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const sil = document.createElement("canvas");
  sil.width = w;
  sil.height = h;
  const c = sil.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(img, 0, 0);
  const data = c.getImageData(0, 0, w, h).data;
  let x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3]! < 110) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  c.globalCompositeOperation = "source-in";
  c.fillStyle = `rgb(${SHADOW_RGB.join(",")})`;
  c.fillRect(0, 0, w, h);
  autos.set(name, autoSpec(img));
  return { img, w, h, sil, box: { x0: x0 / w, x1: (x1 + 1) / w, y0: y0 / h, y1: (y1 + 1) / h }, fades: new Map() };
}

function autoSpec(img: HTMLImageElement): ShadowSpec {
  const q = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * q));
  const h = Math.max(1, Math.round(img.naturalHeight * q));
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const c = cv.getContext("2d", { willReadFrequently: true })!;
  c.drawImage(img, 0, 0, w, h);
  const data = c.getImageData(0, 0, w, h).data;
  const opaque = (x: number, y: number) => data[(y * w + x) * 4 + 3]! > 110;
  let bottom = -1;
  for (let y = h - 1; y >= 0 && bottom < 0; y--) {
    let n = 0;
    for (let x = 0; x < w; x++) if (opaque(x, y)) n++;
    if (n >= Math.max(1, w * 0.02)) bottom = y;
  }
  if (bottom < 0) return { view: "stand", pivot: [0.5, 1], foot: [0.5, 1, 0.35, 0.05] };
  const top = Math.max(0, Math.floor(bottom - h * 0.06));
  let x0 = w, x1 = -1, sx = 0, n = 0;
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
  return { view: "stand", pivot: [r3(cu), r3(pv)], foot: [r3((x0 + x1 + 1) / 2 / w), r3(pv), r3(Math.max(0.05, (x1 + 1 - x0) / 2 / w)), 0.05] };
}

function faded(a: Art, spec: ShadowSpec): HTMLCanvasElement {
  const pv = spec.pivot?.[1] ?? 1;
  const key = `${spec.view}|${pv.toFixed(3)}|${spec.band ?? ""}`;
  const hit = a.fades.get(key);
  if (hit) return hit;
  const cv = document.createElement("canvas");
  cv.width = a.w;
  cv.height = a.h;
  const c = cv.getContext("2d")!;
  c.drawImage(a.sil, 0, 0);
  const py = pv * a.h;
  const at = (y: number) => Math.max(0, Math.min(1, y / a.h));
  const g = c.createLinearGradient(0, 0, 0, a.h);
  if (spec.view === "lamp") {
    const top = py - (spec.band ?? 0.2) * a.h;
    g.addColorStop(at(top - 1), "rgba(0,0,0,0)");
    g.addColorStop(at(top), "rgba(0,0,0,1)");
  } else g.addColorStop(0, `rgba(0,0,0,${CAST.far})`);
  g.addColorStop(at(py), "rgba(0,0,0,1)");
  g.addColorStop(at(py + 1.5), "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  c.globalCompositeOperation = "destination-in";
  c.fillStyle = g;
  c.fillRect(0, 0, a.w, a.h);
  a.fades.set(key, cv);
  return cv;
}


type From = "marked" | "game" | "auto";

function gameSpec(name: string): { spec: ShadowSpec; from: Exclude<From, "marked"> } {
  const s = SHADOW_SPECS[name];
  if (s) return { spec: s, from: "game" };
  const l = looseSpec(name);
  if (l) return { spec: l, from: "game" };
  return { spec: autos.get(name) ?? { view: "stand", pivot: [0.5, 1], foot: [0.5, 1, 0.35, 0.05] }, from: "auto" };
}

const fromOf = (name: string): From => (drafts.has(name) || lightDrafts.has(name) ? "marked" : gameSpec(name).from);
const specNow = (name: string) => drafts.get(name) ?? gameSpec(name).spec;

function edit(): ShadowSpec {
  let d = drafts.get(st.name);
  if (!d) {
    d = clone(gameSpec(st.name).spec);
    drafts.set(st.name, d);
  }
  return d;
}


interface LightDef {
  at: [number, number];
  r: number;
  color: string;
  power: number;
  flicker: number;
}

const lightDrafts = new Map<string, LightDef | null>();

const campKey = (name: string): string | null => (name.startsWith("prop_") && PROPS[name.slice(5)] ? name.slice(5) : null);

function campFit(key: string, a: Art) {
  const p = PROPS[key]!;
  const W = p.w * CAMP_PIXEL;
  const H = p.h * CAMP_PIXEL;
  const s = Math.min(W / a.w, H / a.h);
  const w = a.w * s;
  const h = a.h * s;
  return { W, H, s, x: (W - w) / 2, y: H - h, w, h };
}

function gameLight(name: string, a: Art): LightDef | null {
  const key = campKey(name);
  const d = key ? CAMP_LIGHTS[key] : undefined;
  if (!key || !d) return null;
  const f = campFit(key, a);
  return { at: [r3((d.at[0] * f.W - f.x) / f.w), r3((d.at[1] * f.H - f.y) / f.h)], r: r3(d.r / f.s / a.h), color: d.color, power: d.power, flicker: d.flicker };
}

function lightOf(name: string): LightDef | null {
  if (lightDrafts.has(name)) return lightDrafts.get(name)!;
  const a = art(name);
  return a ? gameLight(name, a) : null;
}

function editLight(): LightDef | null {
  let l = lightDrafts.get(st.name);
  if (l === undefined) {
    l = lightOf(st.name);
    l = l ? { ...l, at: [...l.at] } : null;
    lightDrafts.set(st.name, l);
  }
  return l;
}

function campLightLine(name: string, l: LightDef | null): string | null {
  const key = campKey(name);
  const a = art(name);
  if (!key || !a) return null;
  if (!l) return `
  const f = campFit(key, a);
  const u = r3((f.x + l.at[0] * f.w) / f.W);
  const v = r3((f.y + l.at[1] * f.h) / f.H);
  return `  ${key}: { at: [${u}, ${v}], r: ${Math.round(l.r * a.h * f.s)}, color: "${l.color.toUpperCase()}", power: ${r3(l.power)}, flicker: ${r3(l.flicker)} },`;
}

function setFeet(spec: ShadowSpec, list: ShadowFoot[]) {
  delete spec.foot;
  delete spec.feet;
  if (list.length) spec.foot = list[0]!;
  if (list.length > 1) spec.feet = list;
}

function changed() {
  requestRender();
  refreshPanel();
  refreshList();
  scheduleSave(st.name);
}


const wrap = $("wrap");
const cv = $<HTMLCanvasElement>("cv");
const ctx = cv.getContext("2d")!;
const mask = document.createElement("canvas");
const mctx = mask.getContext("2d")!;
const small = document.createElement("canvas");
const sctx = small.getContext("2d")!;
const night = document.createElement("canvas");
let dpr = 1;
let cw = 0;
let ch = 0;

const SX = (u: number, a: Art) => st.view.ox + u * a.w * st.view.k;
const SY = (v: number, a: Art) => st.view.oy + v * a.h * st.view.k;
const toU = (x: number, a: Art) => (x - st.view.ox) / (a.w * st.view.k);
const toV = (y: number, a: Art) => (y - st.view.oy) / (a.h * st.view.k);

function fit(a: Art) {
  if (cw < 10 || ch < 10) return;
  const p = specNow(st.name).pivot ?? [0.5, 1];
  const k = Math.min((cw * 0.5) / a.w, (ch * 0.5) / a.h, (ch * 0.46) / Math.max(0.05, p[1]) / a.h, 3);
  st.view = { k, ox: cw / 2 - p[0] * a.w * k, oy: ch * 0.55 - p[1] * a.h * k };
  st.fitted = st.name;
  st.moved = false;
}

function zoom(f: number, x = cw / 2, y = ch / 2) {
  const k = Math.max(0.1, Math.min(12, st.view.k * f));
  const g = k / st.view.k;
  st.view = { k, ox: x - (x - st.view.ox) * g, oy: y - (y - st.view.oy) * g };
  st.moved = true;
  requestRender();
}

let pending = false;
function requestRender() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    render();
  });
}

function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  cw = wrap.clientWidth;
  ch = wrap.clientHeight;
  for (const c of [cv, mask]) {
    c.width = Math.max(1, Math.round(cw * dpr));
    c.height = Math.max(1, Math.round(ch * dpr));
  }
  if (!st.moved) st.fitted = "";
  requestRender();
}


interface Light {
  alpha: number;
  sharp: number;
  project: ShadowProject;
  sun: ReturnType<typeof computeShadow> | null;
  lamp: { x: number; y: number; h: number } | null;
}

function lightNow(a: Art): Light {
  const L = st.light;
  if (L.kind === "lamp") {
    const lamp = { x: L.lamp.u * a.w, y: L.lamp.v * a.h, h: L.lamp.h * a.h };
    return { alpha: LAMP_LOOK.alpha, sharp: LAMP_LOOK.sharp, project: lampProject(lamp.x, lamp.y, lamp.h), sun: null, lamp };
  }
  const s = computeShadow(st.night ? 23 : L.hour, L.weather, L.season);
  return { alpha: s.alpha, sharp: s.sharp, project: sunProject(s, L.tilt), sun: s, lamp: null };
}

function setMat(c: CanvasRenderingContext2D, m: [number, number, number, number], p: Pt, dx = 0, dy = 0) {
  const k = st.view.k;
  const [a, b, cc, d] = m;
  const ex = st.view.ox + k * (p.x + dx) - k * (a * p.x + b * p.y);
  const ey = st.view.oy + k * (p.y + dy) - k * (cc * p.x + d * p.y);
  c.setTransform(dpr * k * a, dpr * k * cc, dpr * k * b, dpr * k * d, dpr * ex, dpr * ey);
}

function drawCast(a: Art, spec: ShadowSpec, light: Light) {
  const v = spec.view;
  if (v === "none" || v === "light") return;
  if (light.lamp && v === "lamp") return;
  mctx.setTransform(1, 0, 0, 1, 0, 0);
  mctx.clearRect(0, 0, mask.width, mask.height);
  const P: Pt = { x: (spec.pivot?.[0] ?? 0.5) * a.w, y: (spec.pivot?.[1] ?? 1) * a.h };
  const tilt = st.light.tilt;
  const big = Math.max(a.w, a.h);
  let share = light.sharp;
  let alpha = light.alpha;

  if (v === "stand" || v === "lamp") {
    const sil = faded(a, spec);
    if (light.sun) {
      setMat(mctx, skew(light.sun, tilt), P);
      mctx.drawImage(sil, 0, 0);
    } else if (light.lamp) stripes(sil, a, P, light.lamp);
  } else if (v === "lie") {
    const hh = (spec.h ?? 0.25) * big;
    const o = light.sun ? lieOffset(light.sun, tilt, hh) : lampShift(P, light.lamp!, hh);
    setMat(mctx, [1, 0, 0, 1], P, o.x, o.y);
    mctx.drawImage(a.sil, 0, 0);
    if (isLoose(st.name)) {
      setMat(mctx, [1, 0, 0, 1], P, o.x / 2, o.y / 2);
      mctx.drawImage(a.sil, 0, 0);
    }
  } else if (v === "air") {
    const alt = st.air * a.h;
    const o = light.sun ? lieOffset(light.sun, tilt, alt / Math.max(tilt, 0.1)) : lampShift(P, light.lamp!, alt);
    setMat(mctx, [1, 0, 0, CAST.air.squash * tilt], P, o.x, alt + o.y);
    mctx.drawImage(a.sil, 0, 0);
    alpha *= CAST.air.alpha;
    share *= 0.3;
  } else if (v === "body") {
    for (const part of spec.parts ?? []) bodyShadow(part, a, light.project);
  }
  composite(a, alpha, share);
}

function lampShift(P: Pt, lamp: { x: number; y: number; h: number }, hh: number): Pt {
  const k = hh >= lamp.h ? 4 : Math.min(4, hh / (lamp.h - hh));
  return { x: (P.x - lamp.x) * k, y: (P.y - lamp.y) * k };
}

function stripes(sil: HTMLCanvasElement, a: Art, P: Pt, lamp: { x: number; y: number; h: number }) {
  const rowAt = (z: number) => {
    const k = z >= lamp.h ? 4 : Math.min(4, z / (lamp.h - z));
    return { x0: lamp.x + (0 - lamp.x) * (1 + k), y: lamp.y + (P.y - lamp.y) * (1 + k), s: 1 + k };
  };
  const k = st.view.k;
  mctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * st.view.ox, dpr * st.view.oy);
  const last = Math.min(a.h, Math.ceil(P.y));
  for (let y = 0; y < last; y++) {
    const r = rowAt(P.y - y - 0.5);
    const n = rowAt(P.y - y + 0.5);
    const top = Math.min(r.y, n.y);
    mctx.drawImage(sil, 0, y, a.w, 1, r.x0, top, a.w * r.s, Math.abs(r.y - n.y) + 0.75);
  }
}

function bodyShadow(part: ShadowPart, a: Art, project: ShadowProject) {
  if (part.base.length < 2) return;
  const poly = partShadow(part, a.w, a.h, project);
  if (poly.length < 3) return;
  const [cu, cv0] = centroid(part.base);
  const g0 = project(cu * a.w, cv0 * a.h, part.z[0] * a.h);
  let far = g0;
  let best = 0;
  for (const p of poly) {
    const d = Math.hypot(p.x - g0.x, p.y - g0.y);
    if (d > best) {
      best = d;
      far = p;
    }
  }
  const k = st.view.k;
  mctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * st.view.ox, dpr * st.view.oy);
  const rgb = SHADOW_RGB.join(",");
  const g = mctx.createLinearGradient(g0.x, g0.y, far.x, far.y);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(1, `rgba(${rgb},${best > 1 ? CAST.far : 1})`);
  mctx.fillStyle = g;
  mctx.beginPath();
  poly.forEach((p, i) => (i ? mctx.lineTo(p.x, p.y) : mctx.moveTo(p.x, p.y)));
  mctx.closePath();
  mctx.fill();
}

function composite(a: Art, alpha: number, share: number) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  if (share > 0.01) {
    ctx.globalAlpha = alpha * share;
    ctx.drawImage(mask, 0, 0);
  }
  if (share < 0.99) {
    const f = Math.max(2, (Math.max(a.w, a.h) * st.view.k * dpr) / SOFT_DIV);
    small.width = Math.max(1, Math.round(mask.width / f));
    small.height = Math.max(1, Math.round(mask.height / f));
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(mask, 0, 0, small.width, small.height);
    ctx.globalAlpha = alpha * (1 - share);
    ctx.drawImage(small, 0, 0, mask.width, mask.height);
  }
  ctx.globalAlpha = 1;
}

function drawContact(a: Art, spec: ShadowSpec, light: Light) {
  if (spec.view === "none" || spec.view === "air") return;
  const alpha = spec.view === "light" ? 0.5 : light.alpha * BLOB.alpha;
  const share = light.sharp * 0.5;
  const feet = feetOf(spec);
  const k = st.view.k;
  if (feet.length) {
    for (const [cu, cv0, ru, rv] of feet) {
      const ew = 2 * ru * a.w * k * BLOB.grow;
      const eh = Math.max(2 * rv * a.h * k * BLOB.grow, ew * BLOB.flat);
      for (const [hard, w] of [[true, share], [false, 1 - share]] as const) {
        if (w < 0.01) continue;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.translate(SX(cu, a), SY(cv0, a));
        ctx.scale(ew / 2, eh / 2);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        const rgb = SHADOW_RGB.join(",");
        g.addColorStop(0, `rgba(${rgb},1)`);
        if (hard) g.addColorStop(BLOB.hard, `rgba(${rgb},1)`);
        else g.addColorStop(0.45, `rgba(${rgb},0.55)`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.globalAlpha = alpha * w;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return;
  }
  if (spec.view !== "body") return;
  mctx.setTransform(1, 0, 0, 1, 0, 0);
  mctx.clearRect(0, 0, mask.width, mask.height);
  mctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * st.view.ox, dpr * st.view.oy);
  mctx.fillStyle = `rgb(${SHADOW_RGB.join(",")})`;
  for (const part of spec.parts ?? []) {
    if (part.z[0] > 0.02 || part.base.length < 3) continue;
    const [cu, cv0] = centroid(part.base);
    mctx.beginPath();
    part.base.forEach(([u, v], i) => {
      const x = (cu + (u - cu) * 1.08) * a.w;
      const y = (cv0 + (v - cv0) * 1.08) * a.h;
      if (i) mctx.lineTo(x, y);
      else mctx.moveTo(x, y);
    });
    mctx.closePath();
    mctx.fill();
  }
  composite(a, alpha, share);
}


function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#e8cf9a";
  ctx.fillRect(0, 0, cv.width, cv.height);
  const a = art(st.name);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!a) {
    ctx.fillStyle = MARK.ink;
    ctx.font = "600 14px Nunito, sans-serif";
    ctx.fillText(arts.get(st.name) === "missing" ? "Картинки нет" : "Загружаю картинку…", 16, 52);
    return;
  }
  if (st.fitted !== st.name) fit(a);
  const spec = st.compare === "game" ? gameSpec(st.name).spec : specNow(st.name);
  drawGrid(a, spec);
  const light = lightNow(a);
  drawCast(a, spec, light);
  drawContact(a, spec, light);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = st.spriteAlpha;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(a.img, st.view.ox, st.view.oy, a.w * st.view.k, a.h * st.view.k);
  ctx.globalAlpha = 1;
  if (st.light.kind === "lamp") drawLamp(a);
  const glow = st.compare === "game" ? gameLight(st.name, a) : lightOf(st.name);
  if (st.night) drawNight(a, glow);
  if (st.marks && st.compare === "draft") {
    drawMarks(a, spec);
    if (glow) drawGlow(a, glow);
  }
  $("sunTag").textContent = sunTag();
}

let flickerTimer = 0;

function drawNight(a: Art, l: LightDef | null) {
  const dark = lightAt(23);
  const nc = night.getContext("2d")!;
  night.width = mask.width;
  night.height = mask.height;
  nc.fillStyle = `rgb(${dark.join(",")})`;
  nc.fillRect(0, 0, night.width, night.height);
  let halo: { x: number; y: number; r: number; c: number[]; a: number } | null = null;
  if (l && l.power > 0) {
    const step = Math.floor(performance.now() / LAMP.flickerMs);
    const w = lampWobble(step, 0, l.flicker);
    const al = Math.min(1, l.power * w.power);
    const rr = Math.max(4, l.r * a.h * st.view.k * w.radius) * dpr;
    const x = SX(l.at[0], a) * dpr;
    const y = SY(l.at[1], a) * dpr;
    const c = [1, 3, 5].map((i) => parseInt(l.color.slice(i, i + 2), 16) || 0);
    const lc = c.map((v) => Math.round(255 + (v - 255) * LAMP.tint)).join(",");
    const g = nc.createRadialGradient(x, y, 0, x, y, rr);
    g.addColorStop(0, `rgba(${lc},${al})`);
    g.addColorStop(LAMP.core, `rgba(${lc},${al})`);
    g.addColorStop(0.55, `rgba(${lc},${al * 0.45})`);
    g.addColorStop(1, `rgba(${lc},0)`);
    nc.fillStyle = g;
    nc.fillRect(0, 0, night.width, night.height);
    halo = { x, y, r: rr * LAMP.haloR, c, a: LAMP.halo * al };
    if (l.flicker > 0 && !flickerTimer) {
      flickerTimer = window.setTimeout(() => {
        flickerTimer = 0;
        if (st.night) requestRender();
      }, LAMP.flickerMs - (performance.now() % LAMP.flickerMs) + 1);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(night, 0, 0);
  if (halo && halo.a > 0) {
    const g = ctx.createRadialGradient(halo.x, halo.y, 0, halo.x, halo.y, halo.r);
    g.addColorStop(0, `rgba(${halo.c.join(",")},${halo.a})`);
    g.addColorStop(1, `rgba(${halo.c.join(",")},0)`);
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cv.width, cv.height);
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawGlow(a: Art, l: LightDef) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const x = SX(l.at[0], a);
  const y = SY(l.at[1], a);
  const r = l.r * a.h * st.view.k;
  ctx.strokeStyle = MARK.lamp;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  dot(x + r, y, MARK.lamp, false, "diamond");
  dot(x, y, MARK.lamp, false);
}

function sunTag(): string {
  const L = st.light;
  if (L.kind === "lamp") return `Фонарь, высота ${L.lamp.h.toFixed(2)}`;
  const season = SEASONS.find(([id]) => id === L.season)?.[1] ?? "";
  const weather = WEATHERS.find(([id]) => id === L.weather)?.[1] ?? "";
  return `${st.night ? "ночь" : clock(L.hour)} ${season.toLowerCase()}, ${weather.toLowerCase()}`;
}

const clock = (h: number) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

function drawGrid(a: Art, spec: ShadowSpec) {
  const p = spec.pivot ?? [0.5, 1];
  const step = GRID.step * Math.max(a.w, a.h) * st.view.k;
  const px = SX(p[0], a);
  const py = SY(p[1], a);
  const dy = step * st.light.tilt;
  ctx.strokeStyle = GRID.color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = px - Math.ceil(px / step) * step; x < cw; x += step) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, ch);
  }
  for (let y = py - Math.ceil(py / dy) * dy; y < ch; y += dy) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(cw, Math.round(y) + 0.5);
  }
  ctx.stroke();
}

function drawLamp(a: Art) {
  const L = st.light.lamp;
  const x = SX(L.u, a);
  const y = SY(L.v, a);
  const top = y - L.h * a.h * st.view.k;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = ctx.createRadialGradient(x, top, 0, x, top, 40);
  g.addColorStop(0, "rgba(255, 214, 102, 0.75)");
  g.addColorStop(1, "rgba(255, 214, 102, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(x - 40, top - 40, 80, 80);
  ctx.strokeStyle = MARK.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, top);
  ctx.stroke();
  ctx.fillStyle = MARK.lamp;
  ctx.beginPath();
  ctx.arc(x, top, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, y, 9, 9 * st.light.tilt * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function dot(x: number, y: number, color: string, selected: boolean, shape: "circle" | "diamond" = "circle") {
  ctx.fillStyle = selected ? MARK.sel : "#fff";
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (shape === "diamond") {
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x + 7, y);
    ctx.lineTo(x, y + 7);
    ctx.lineTo(x - 7, y);
    ctx.closePath();
  } else ctx.arc(x, y, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawMarks(a: Art, spec: ShadowSpec) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const v = spec.view;
  if (v === "none") return;
  const p = spec.pivot ?? [0.5, 1];
  const px = SX(p[0], a);
  const py = SY(p[1], a);
  ctx.strokeStyle = MARK.pivot;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.moveTo(SX(a.box.x0, a) - 12, py);
  ctx.lineTo(SX(a.box.x1, a) + 12, py);
  ctx.stroke();
  ctx.setLineDash([]);
  if (v === "lamp") {
    const by = SY(p[1] - (spec.band ?? 0.2), a);
    ctx.strokeStyle = MARK.lamp;
    ctx.beginPath();
    ctx.moveTo(SX(a.box.x0, a), by);
    ctx.lineTo(SX(a.box.x1, a), by);
    ctx.stroke();
    dot(SX(a.box.x1, a), by, MARK.lamp, false, "diamond");
  }
  if (v !== "air") {
    feetOf(spec).forEach(([cu, cv0, ru, rv], i) => {
      const sel = i === st.foot;
      ctx.strokeStyle = sel ? MARK.sel : MARK.foot;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(SX(cu, a), SY(cv0, a), ru * a.w * st.view.k, rv * a.h * st.view.k, 0, 0, Math.PI * 2);
      ctx.stroke();
      dot(SX(cu, a), SY(cv0, a), MARK.foot, sel);
      dot(SX(cu + ru, a), SY(cv0, a), MARK.foot, false, "diamond");
      dot(SX(cu, a), SY(cv0 + rv, a), MARK.foot, false, "diamond");
    });
  }
  if (v === "body") (spec.parts ?? []).forEach((part, i) => drawPart(a, part, i === st.part));
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(px - 9, py);
  ctx.lineTo(px + 9, py);
  ctx.moveTo(px, py - 9);
  ctx.lineTo(px, py + 9);
  ctx.stroke();
  ctx.strokeStyle = MARK.pivot;
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawPart(a: Art, part: ShadowPart, sel: boolean) {
  const color = sel ? MARK.sel : MARK.body;
  const n = part.base.length;
  const [cu, cv0] = centroid(part.base);
  const [tx, ty] = part.top ?? [1, 1];
  const low = part.base.map(([u, v]) => ({ x: SX(u, a), y: SY(v - part.z[0], a) }));
  const high = part.base.map(([u, v]) => ({ x: SX(cu + (u - cu) * tx, a), y: SY(cv0 + (v - cv0) * ty - part.z[1], a) }));
  const loop = (pts: Pt[]) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (pts.length > 2) ctx.closePath();
    ctx.stroke();
  };
  ctx.strokeStyle = color;
  ctx.lineWidth = sel ? 2.5 : 2;
  if (part.z[0] > 0.005) {
    ctx.setLineDash([2, 4]);
    loop(part.base.map(([u, v]) => ({ x: SX(u, a), y: SY(v, a) })));
  }
  ctx.setLineDash([]);
  loop(low);
  ctx.setLineDash([5, 4]);
  loop(high);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    ctx.moveTo(low[i]!.x, low[i]!.y);
    ctx.lineTo(high[i]!.x, high[i]!.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  low.forEach((p, i) => dot(p.x, p.y, MARK.body, sel && i === st.vert));
  if (n) dot(SX(cu, a), SY(cv0 - part.z[1], a), MARK.body, false, "diamond");
}


function handles(a: Art, spec: ShadowSpec): { h: Handle; x: number; y: number }[] {
  const out: { h: Handle; x: number; y: number }[] = [];
  if (st.light.kind === "lamp") out.push({ h: { k: "lamp" }, x: SX(st.light.lamp.u, a), y: SY(st.light.lamp.v, a) });
  if (!st.marks || st.compare === "game") return out;
  const glow = lightOf(st.name);
  if (glow) {
    out.push({ h: { k: "reach" }, x: SX(glow.at[0], a) + glow.r * a.h * st.view.k, y: SY(glow.at[1], a) });
    out.push({ h: { k: "glow" }, x: SX(glow.at[0], a), y: SY(glow.at[1], a) });
  }
  if (spec.view === "none") return out;
  const p = spec.pivot ?? [0.5, 1];
  if (spec.view === "body") {
    (spec.parts ?? []).forEach((part, i) => {
      const [cu, cv0] = centroid(part.base);
      if (part.base.length) out.push({ h: { k: "z1", i }, x: SX(cu, a), y: SY(cv0 - part.z[1], a) });
      part.base.forEach(([u, v], j) => out.push({ h: { k: "vert", i, v: j }, x: SX(u, a), y: SY(v - part.z[0], a) }));
    });
  }
  if (spec.view !== "air") {
    feetOf(spec).forEach(([cu, cv0, ru, rv], i) => {
      out.push({ h: { k: "foot", i, h: "rx" }, x: SX(cu + ru, a), y: SY(cv0, a) });
      out.push({ h: { k: "foot", i, h: "ry" }, x: SX(cu, a), y: SY(cv0 + rv, a) });
      out.push({ h: { k: "foot", i, h: "c" }, x: SX(cu, a), y: SY(cv0, a) });
    });
  }
  if (spec.view === "lamp") out.push({ h: { k: "band" }, x: SX(a.box.x1, a), y: SY(p[1] - (spec.band ?? 0.2), a) });
  out.push({ h: { k: "pivot" }, x: SX(p[0], a), y: SY(p[1], a) });
  return out;
}

function hitHandle(x: number, y: number, touch: boolean): Handle | null {
  const a = art(st.name);
  if (!a) return null;
  const r = touch ? HIT.touch : HIT.mouse;
  let best: Handle | null = null;
  let bd = r;
  for (const c of handles(a, specNow(st.name))) {
    const d = Math.hypot(c.x - x, c.y - y);
    if (d <= bd) {
      bd = d;
      best = c.h;
    }
  }
  return best;
}

function dragHandle(h: Handle, x: number, y: number) {
  const a = art(st.name)!;
  const u = toU(x, a);
  const v = toV(y, a);
  if (h.k === "lamp") {
    st.light.lamp.u = u;
    st.light.lamp.v = v;
    requestRender();
    return;
  }
  if (h.k === "glow" || h.k === "reach") {
    const l = editLight();
    if (!l) return;
    if (h.k === "glow") l.at = [r3(u), r3(v)];
    else l.r = r3(Math.max(0.05, Math.hypot((u - l.at[0]) * a.w, (v - l.at[1]) * a.h) / a.h));
    changed();
    return;
  }
  const s = edit();
  if (h.k === "pivot") s.pivot = [r3(u), r3(v)];
  else if (h.k === "band") s.band = r3(Math.max(0.01, (s.pivot?.[1] ?? 1) - v));
  else if (h.k === "foot") {
    const feet = feetOf(s).map((f) => [...f] as ShadowFoot);
    const f = feet[h.i];
    if (!f) return;
    if (h.h === "c") {
      f[0] = r3(u);
      f[1] = r3(v);
    } else if (h.h === "rx") f[2] = r3(Math.max(0.005, Math.abs(u - f[0])));
    else f[3] = r3(Math.max(0.005, Math.abs(v - f[1])));
    setFeet(s, feet);
  } else if (h.k === "vert") {
    const part = s.parts?.[h.i];
    if (!part) return;
    part.base[h.v] = [r3(u), r3(v + part.z[0])];
  } else if (h.k === "z1") {
    const part = s.parts?.[h.i];
    if (!part) return;
    const [, cv0] = centroid(part.base);
    part.z[1] = r3(Math.max(part.z[0] + 0.01, cv0 - v));
  }
  changed();
}

function selectHandle(h: Handle) {
  if (h.k === "foot") {
    st.foot = h.i;
    st.part = -1;
    st.vert = -1;
  } else if (h.k === "vert" || h.k === "z1") {
    st.part = h.i;
    st.vert = h.k === "vert" ? h.v : -1;
    st.foot = -1;
    st.newPart = false;
  }
  refreshPanel();
}

function insertAt(base: [number, number][], p: [number, number]): number {
  if (base.length < 3) return base.length;
  let best = base.length;
  let bd = Infinity;
  for (let i = 0; i < base.length; i++) {
    const a = base[i]!;
    const b = base[(i + 1) % base.length]!;
    const d = Math.hypot(p[0] - a[0], p[1] - a[1]) + Math.hypot(p[0] - b[0], p[1] - b[1]) - Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (d < bd) {
      bd = d;
      best = i + 1;
    }
  }
  return best;
}

function tap(x: number, y: number) {
  const a = art(st.name);
  if (!a || st.compare === "game") return;
  const u = r3(toU(x, a));
  const v = r3(toV(y, a));
  if (st.mode === "pivot") {
    edit().pivot = [u, v];
    changed();
  } else if (st.mode === "foot") {
    const s = edit();
    const feet = feetOf(s).map((f) => [...f] as ShadowFoot);
    feet.push([u, v, 0.12, 0.04]);
    setFeet(s, feet);
    st.foot = feet.length - 1;
    changed();
  } else if (st.mode === "part") {
    const s = edit();
    if (s.view !== "body") s.view = "body";
    s.parts ??= [];
    let part = s.parts[st.part];
    if (!part || st.newPart) {
      part = { base: [], z: [0, 0.3] };
      s.parts.push(part);
      st.part = s.parts.length - 1;
      st.newPart = false;
    }
    const p: [number, number] = [u, r3(v + part.z[0])];
    const at = insertAt(part.base, p);
    part.base.splice(at, 0, p);
    st.vert = at;
    changed();
  } else {
    st.foot = -1;
    st.vert = -1;
    const s = specNow(st.name);
    st.part = (s.parts ?? []).findIndex((part) => inside(part.base.map(([pu, pv]) => [pu, pv - part.z[0]] as [number, number]), [u, v]));
    refreshPanel();
    requestRender();
  }
}

function inside(poly: [number, number][], p: [number, number]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const pointers = new Map<number, { x: number; y: number }>();
let drag: { id: number; h: Handle | null; sx: number; sy: number; moved: boolean; ox: number; oy: number } | null = null;
let pinch: { d: number; k: number; mx: number; my: number; ox: number; oy: number } | null = null;

function local(e: PointerEvent) {
  const r = cv.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

cv.addEventListener("pointerdown", (e) => {
  cv.setPointerCapture(e.pointerId);
  const p = local(e);
  pointers.set(e.pointerId, p);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: st.view.k, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, ox: st.view.ox, oy: st.view.oy };
    drag = null;
    return;
  }
  const h = hitHandle(p.x, p.y, e.pointerType !== "mouse");
  if (h) selectHandle(h);
  drag = { id: e.pointerId, h, sx: p.x, sy: p.y, moved: false, ox: st.view.ox, oy: st.view.oy };
});

cv.addEventListener("pointermove", (e) => {
  if (!pointers.has(e.pointerId)) return;
  const p = local(e);
  pointers.set(e.pointerId, p);
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const k = Math.max(0.1, Math.min(12, (pinch.k * d) / Math.max(1, pinch.d)));
    const g = k / pinch.k;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    st.view = { k, ox: mx - (pinch.mx - pinch.ox) * g, oy: my - (pinch.my - pinch.oy) * g };
    st.moved = true;
    requestRender();
    return;
  }
  if (!drag || drag.id !== e.pointerId) return;
  if (!drag.moved && Math.hypot(p.x - drag.sx, p.y - drag.sy) > 5) drag.moved = true;
  if (!drag.moved) return;
  if (drag.h) dragHandle(drag.h, p.x, p.y);
  else {
    st.view.ox = drag.ox + p.x - drag.sx;
    st.view.oy = drag.oy + p.y - drag.sy;
    st.moved = true;
    requestRender();
  }
});

function release(e: PointerEvent) {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (!drag || drag.id !== e.pointerId) return;
  if (!drag.moved && !drag.h && e.type === "pointerup") {
    const p = local(e);
    tap(p.x, p.y);
  }
  drag = null;
}
cv.addEventListener("pointerup", release);
cv.addEventListener("pointercancel", release);
cv.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const p = local(e as unknown as PointerEvent);
    zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  },
  { passive: false },
);


function setMode(m: Mode) {
  st.mode = m;
  refreshPanel();
}

function boxPart(): ShadowPart | null {
  const a = art(st.name);
  if (!a) return null;
  const pv = specNow(st.name).pivot?.[1] ?? a.box.y1;
  const d = Math.min(0.25, Math.max(0.04, (pv - a.box.y0) * 0.35));
  const back = pv - d;
  return {
    base: [[r3(a.box.x0), r3(back)], [r3(a.box.x1), r3(back)], [r3(a.box.x1), r3(pv)], [r3(a.box.x0), r3(pv)]],
    z: [0, r3(Math.max(0.04, back - a.box.y0))],
  };
}

function act(name: string) {
  if (st.compare === "game") return;
  if (name === "newPart") {
    st.newPart = true;
    st.part = -1;
    st.vert = -1;
    setMode("part");
    requestRender();
  } else if (name === "box") {
    const part = boxPart();
    if (!part) return;
    const s = edit();
    s.view = "body";
    s.parts ??= [];
    s.parts.push(part);
    st.part = s.parts.length - 1;
    st.vert = -1;
    changed();
  } else if (name === "del") {
    const s = edit();
    if (st.part >= 0 && s.parts?.[st.part]) {
      const part = s.parts[st.part]!;
      if (st.vert >= 0 && part.base.length > 1) {
        part.base.splice(st.vert, 1);
        st.vert = -1;
      } else {
        s.parts.splice(st.part, 1);
        st.part = -1;
        st.vert = -1;
      }
    } else if (st.foot >= 0) {
      const feet = feetOf(s).filter((_, i) => i !== st.foot);
      setFeet(s, feet);
      st.foot = -1;
    }
    changed();
  }
}

function setView(view: ShadowView) {
  if (st.compare === "game") return;
  const s = edit();
  s.view = view;
  if (view === "lie" && s.h === undefined) s.h = 0.25;
  if (view === "lamp" && s.band === undefined) s.band = 0.2;
  if (view === "body" && !s.parts?.length) {
    const part = boxPart();
    if (part) {
      s.parts = [part];
      st.part = 0;
    }
  }
  changed();
}

function select(name: string) {
  st.name = name;
  st.part = -1;
  st.foot = -1;
  st.vert = -1;
  st.newPart = false;
  st.fitted = "";
  art(name);
  refreshList();
  refreshPanel();
  requestRender();
  try {
    localStorage.setItem("scrab.shadowMarker.current", name);
  } catch {
    // память браузера недоступна: просто не запоминаем
  }
}

function step(d: number) {
  const i = SPRITES.findIndex((s) => s.name === st.name);
  select(SPRITES[(i + d + SPRITES.length) % SPRITES.length]!.name);
}


interface DocSnap {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: { hasPendingWrites: boolean };
}
interface Db {
  collection(path: string): {
    doc(id: string): { set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> };
    onSnapshot(next: (s: { docs: DocSnap[] }) => void, error?: (e: { code: string }) => void): () => void;
  };
}

let db: Db | null = null;
let offline = false;
const timers = new Map<string, number>();
let saveState: { text: string; err: boolean } = { text: "Подключаюсь к хранилищу…", err: false };

function setSave(text: string, err = false) {
  saveState = { text, err };
  const el = $("saveState");
  el.textContent = text;
  el.classList.toggle("err", err);
}

function savedText() {
  const n = SPRITES.filter((s) => drafts.has(s.name) || lightDrafts.has(s.name)).length;
  return `${offline ? "Сохранено в этом браузере" : "Сохранено"}: размечено ${n} из ${SPRITES.length}`;
}

function scheduleSave(name: string) {
  const t = timers.get(name);
  if (t) clearTimeout(t);
  setSave("Сохраняю…");
  timers.set(name, window.setTimeout(() => void save(name), SAVE_MS));
}

async function save(name: string) {
  timers.delete(name);
  const spec = drafts.get(name);
  if (offline || !db) {
    try {
      localStorage.setItem("scrab.shadowMarker.specs", JSON.stringify(Object.fromEntries(drafts)));
      localStorage.setItem("scrab.shadowMarker.lights", JSON.stringify(Object.fromEntries(lightDrafts)));
      setSave(savedText());
    } catch {
      setSave("Не получилось сохранить: память браузера недоступна. Скопируй строки ниже.", true);
    }
    return;
  }
  try {
    const doc = db.collection("specs").doc(name);
    const body: Record<string, unknown> = { at: Date.now() };
    if (spec) body.spec = clean(spec);
    if (lightDrafts.has(name)) body.light = lightDrafts.get(name) ?? null;
    if (spec || lightDrafts.has(name)) await doc.set(body);
    else await doc.delete();
    if (!timers.size) setSave(savedText());
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    setSave(code === "invalid_argument" ? "Сохранять может только владелец страницы. Скопируй строки ниже." : "Не получилось сохранить, попробую при следующей правке.", true);
  }
}

function useLocal() {
  offline = true;
  try {
    const raw = localStorage.getItem("scrab.shadowMarker.specs");
    if (raw) for (const [k, v] of Object.entries(JSON.parse(raw) as Record<string, ShadowSpec>)) drafts.set(k, v);
    const lights = localStorage.getItem("scrab.shadowMarker.lights");
    if (lights) for (const [k, v] of Object.entries(JSON.parse(lights) as Record<string, LightDef | null>)) lightDrafts.set(k, v);
  } catch {
    // нет памяти браузера: начинаем с чистого листа
  }
  setSave(savedText());
  refreshList();
  refreshPanel();
  requestRender();
}

async function connect() {
  const claude = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
  if (!claude?.use) return useLocal();
  try {
    db = (await claude.use("db")) as Db | null;
  } catch {
    db = null;
  }
  if (!db) return useLocal();
  db.collection("specs").onSnapshot(
    (snap) => {
      const seen = new Set<string>();
      for (const d of snap.docs) {
        seen.add(d.id);
        if (timers.has(d.id) || d.metadata.hasPendingWrites) continue;
        const body = d.data() ?? {};
        const spec = body.spec as ShadowSpec | undefined;
        if (spec) drafts.set(d.id, clone(spec));
        else drafts.delete(d.id);
        if ("light" in body) lightDrafts.set(d.id, body.light ? clone(body.light as LightDef) : null);
        else lightDrafts.delete(d.id);
      }
      for (const map of [drafts, lightDrafts]) for (const k of [...map.keys()]) if (!seen.has(k) && !timers.has(k)) map.delete(k);
      if (!timers.size) setSave(savedText());
      refreshList();
      refreshPanel();
      requestRender();
    },
    () => setSave("Связь с хранилищем пропала: правки останутся только на экране. Скопируй строки ниже.", true),
  );
}


function clean(s: ShadowSpec): ShadowSpec {
  const out: ShadowSpec = { view: s.view };
  if (s.view === "none") return out;
  if (s.pivot) out.pivot = [r3(s.pivot[0]), r3(s.pivot[1])];
  const feet = s.view === "air" ? [] : feetOf(s).map((f) => f.map(r3) as ShadowFoot);
  setFeet(out, feet);
  if (s.view === "lamp" && s.band !== undefined) out.band = r3(s.band);
  if (s.view === "lie" && s.h !== undefined) out.h = r3(s.h);
  if (s.view === "body") {
    out.parts = (s.parts ?? []).filter((p) => p.base.length >= 3).map((p) => {
      const part: ShadowPart = { base: p.base.map(([u, v]) => [r3(u), r3(v)] as [number, number]), z: [r3(p.z[0]), r3(p.z[1])] };
      if (p.top && (p.top[0] !== 1 || p.top[1] !== 1)) part.top = [r3(p.top[0]), r3(p.top[1])];
      return part;
    });
  }
  return out;
}

const arr = (a: readonly unknown[]): string => `[${a.map((x) => (Array.isArray(x) ? arr(x) : String(x))).join(", ")}]`;

function line(name: string, s: ShadowSpec): string {
  const c = clean(s);
  const f: string[] = [`view: "${c.view}"`];
  if (c.pivot) f.push(`pivot: ${arr(c.pivot)}`);
  if (c.foot) f.push(`foot: ${arr(c.foot)}`);
  if (c.feet) f.push(`feet: ${arr(c.feet)}`);
  if (c.band !== undefined) f.push(`band: ${c.band}`);
  if (c.h !== undefined) f.push(`h: ${c.h}`);
  if (c.parts) f.push(`parts: [${c.parts.map((p) => `{ base: ${arr(p.base)}, z: ${arr(p.z)}${p.top ? `, top: ${arr(p.top)}` : ""} }`).join(", ")}]`);
  return `  ${name}: { ${f.join(", ")} },`;
}

function exportText(): string {
  const specs = SPRITES.filter((s) => drafts.has(s.name)).map((s) => line(s.name, drafts.get(s.name)!));
  const lights = SPRITES.filter((s) => lightDrafts.has(s.name))
    .map((s) => campLightLine(s.name, lightDrafts.get(s.name)!))
    .filter((l): l is string => !!l);
  const out: string[] = [];
  if (specs.length) out.push("// SHADOW_SPECS (game/castShadow.ts)", ...specs);
  if (lights.length) out.push("// CAMP_LIGHTS (game/lightLook.ts)", ...lights);
  return out.join("\n");
}


function buildList() {
  const groups = $("groups");
  const pick = $<HTMLSelectElement>("pick");
  groups.innerHTML = "";
  pick.innerHTML = "";
  for (const g of GROUPS) {
    const items = SPRITES.filter((s) => s.group === g);
    const sec = document.createElement("section");
    sec.className = "group";
    const h = document.createElement("h2");
    h.textContent = g;
    const ul = document.createElement("ul");
    const og = document.createElement("optgroup");
    og.label = g;
    for (const s of items) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.className = "item";
      b.dataset.name = s.name;
      const img = document.createElement("img");
      img.src = spriteUrl(s.name);
      img.alt = "";
      img.loading = "lazy";
      const span = document.createElement("span");
      span.textContent = s.label;
      const dotEl = document.createElement("i");
      dotEl.className = "dot";
      b.append(img, span, dotEl);
      b.addEventListener("click", () => select(s.name));
      li.append(b);
      ul.append(li);
      const o = document.createElement("option");
      o.value = s.name;
      o.textContent = s.label;
      og.append(o);
    }
    sec.append(h, ul);
    groups.append(sec);
    pick.append(og);
  }
  pick.addEventListener("change", () => select(pick.value));
}

function refreshList() {
  for (const b of document.querySelectorAll<HTMLButtonElement>(".item")) {
    const name = b.dataset.name!;
    b.setAttribute("aria-current", String(name === st.name));
    const from = fromOf(name);
    b.querySelector(".dot")!.className = `dot ${from === "marked" ? "marked" : from === "auto" ? "auto" : ""}`;
  }
  $<HTMLSelectElement>("pick").value = st.name;
}

const STATUS: Record<From, string> = { marked: "размечено", game: "как в игре", auto: "опора по силуэту" };

let paramsKey = "";

function refreshPanel() {
  const e = entry(st.name);
  const spec = specNow(st.name);
  const from = fromOf(st.name);
  const game = st.compare === "game";
  $("sName").textContent = e.label;
  $("sId").textContent = e.name;
  $("stageName").innerHTML = "";
  $("stageName").append(e.label, Object.assign(document.createElement("code"), { textContent: e.name }));
  const chip = $("sStatus");
  chip.textContent = STATUS[from];
  chip.className = `chip ${from === "marked" ? "marked" : from === "auto" ? "auto" : ""}`;
  $<HTMLButtonElement>("reset").disabled = from !== "marked";
  for (const b of document.querySelectorAll<HTMLButtonElement>("#views button")) {
    b.setAttribute("aria-pressed", String(b.dataset.view === spec.view));
    b.disabled = game;
  }
  $("viewNote").textContent = VIEW_NOTE[spec.view];
  const allowed: Record<Mode, boolean> = {
    move: true,
    pivot: spec.view !== "none",
    foot: spec.view !== "none" && spec.view !== "air",
    part: spec.view === "body",
  };
  if (!allowed[st.mode]) st.mode = "move";
  for (const b of document.querySelectorAll<HTMLButtonElement>("#tools [data-mode]")) {
    const m = b.dataset.mode as Mode;
    b.setAttribute("aria-pressed", String(m === st.mode));
    b.disabled = game || !allowed[m];
  }
  const hasSel = (st.part >= 0 && !!spec.parts?.[st.part]) || (st.foot >= 0 && st.foot < feetOf(spec).length);
  const btn = (n: string) => document.querySelector<HTMLButtonElement>(`#tools [data-act="${n}"]`)!;
  btn("newPart").disabled = game || spec.view !== "body";
  btn("box").disabled = game || spec.view !== "body";
  btn("del").disabled = game || !hasSel;
  btn("del").textContent = st.part >= 0 && st.vert >= 0 ? "Удалить точку" : st.part >= 0 ? "Удалить тело" : "Удалить пятно";
  $("hint").textContent = game ? "Так тень выглядит в игре сейчас. Правки — на вкладке «Моя разметка»." : MODE_HINT[st.mode];
  const glow = lightOf(st.name);
  const key = `${st.name}|${spec.view}|${st.part}|${spec.parts?.length ?? 0}|${game}|${!!glow}|${!!glow?.flicker}`;
  if (key !== paramsKey) {
    paramsKey = key;
    buildParams(spec);
  } else {
    syncParams(spec);
    syncLight();
  }
  $("out").textContent = exportText();
  if (saveState.text) setSave(saveState.text, saveState.err);
}

interface Param {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  get(s: ShadowSpec): number;
  set(s: ShadowSpec, v: number): void;
}

function params(spec: ShadowSpec): Param[] {
  const out: Param[] = [];
  if (spec.view === "lie") out.push({ id: "h", label: "Высота вещи, доля длинной стороны", min: 0.02, max: 0.8, step: 0.01, get: (s) => s.h ?? 0.25, set: (s, v) => (s.h = v) });
  if (spec.view === "lamp") out.push({ id: "band", label: "Ножка, которая даёт тень, доля высоты", min: 0.02, max: 0.9, step: 0.01, get: (s) => s.band ?? 0.2, set: (s, v) => (s.band = v) });
  if (spec.view === "body" && st.part >= 0 && spec.parts?.[st.part]) {
    const i = st.part;
    const part = (s: ShadowSpec) => s.parts![i]!;
    out.push(
      { id: "z0", label: "Низ тела над землёй", min: 0, max: 1, step: 0.005, get: (s) => part(s).z[0], set: (s, v) => (part(s).z = [v, Math.max(v + 0.01, part(s).z[1])]) },
      { id: "z1", label: "Верх тела над землёй", min: 0.01, max: 1.5, step: 0.005, get: (s) => part(s).z[1], set: (s, v) => (part(s).z = [Math.min(part(s).z[0], v - 0.01), v]) },
      { id: "tx", label: "Верх по ширине (1 — как низ, 0 — в точку)", min: 0, max: 1, step: 0.01, get: (s) => (part(s).top ?? [1, 1])[0], set: (s, v) => (part(s).top = [v, (part(s).top ?? [1, 1])[1]]) },
      { id: "ty", label: "Верх по глубине (палатка: 0)", min: 0, max: 1, step: 0.01, get: (s) => (part(s).top ?? [1, 1])[1], set: (s, v) => (part(s).top = [(part(s).top ?? [1, 1])[0], v]) },
    );
  }
  return out;
}

function buildParams(spec: ShadowSpec) {
  const box = $("params");
  box.innerHTML = "";
  const game = st.compare === "game";
  if (spec.view === "body" && (spec.parts?.length ?? 0) > 0) {
    const row = document.createElement("div");
    row.className = "parts";
    spec.parts!.forEach((_, i) => {
      const b = document.createElement("button");
      b.className = "btn";
      b.textContent = `Тело ${i + 1}`;
      b.setAttribute("aria-pressed", String(i === st.part));
      b.disabled = game;
      b.addEventListener("click", () => {
        st.part = i;
        st.vert = -1;
        st.foot = -1;
        refreshPanel();
        requestRender();
      });
      row.append(b);
    });
    box.append(row);
    if (st.part < 0) box.append(Object.assign(document.createElement("p"), { className: "note", textContent: "Выбери тело, чтобы поменять его высоту и верх." }));
  }
  if (spec.view === "air") {
    box.append(slider({ id: "air", label: "Высота полёта в предпросмотре, доля высоты", min: 0, max: 2, step: 0.05, get: () => st.air, set: (_, v) => (st.air = v) }, spec, false));
  }
  for (const p of params(spec)) box.append(slider(p, spec, true));
  for (const el of box.querySelectorAll<HTMLInputElement>("input")) el.disabled = game;
  if (campKey(st.name)) box.append(lightControls(game));
}

const LIGHT_PARAMS: { id: string; label: string; min: number; max: number; step: number; key: "power" | "r" | "flicker" }[] = [
  { id: "power", label: "Сила глубокой ночью", min: 0, max: 1, step: 0.01, key: "power" },
  { id: "r", label: "Радиус, в высотах картинки", min: 0.1, max: 6, step: 0.05, key: "r" },
  { id: "flicker", label: "Отклонение силы при мерцании", min: 0.01, max: 0.5, step: 0.01, key: "flicker" },
];
const lastFlicker = new Map<string, number>();

function checkbox(id: string, text: string, checked: boolean, disabled: boolean, on: (v: boolean) => void): HTMLElement {
  const label = document.createElement("label");
  label.className = "check";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.id = id;
  input.checked = checked;
  input.disabled = disabled;
  input.addEventListener("change", () => on(input.checked));
  label.append(input, ` ${text}`);
  return label;
}

function lightControls(game: boolean): HTMLElement {
  const box = document.createElement("div");
  box.className = "sec";
  const h = document.createElement("h3");
  h.textContent = "Свет ночью";
  box.append(h);
  const l = lightOf(st.name);
  box.append(
    checkbox("p_lightOn", "Светится", !!l, game, (v) => {
      if (v) {
        const p = specNow(st.name).pivot ?? [0.5, 0.9];
        lightDrafts.set(st.name, { at: [p[0], r3(p[1] - NEW_LIGHT.up)], r: NEW_LIGHT.r, color: NEW_LIGHT.color, power: NEW_LIGHT.power, flicker: 0 });
      } else lightDrafts.set(st.name, null);
      changed();
    }),
  );
  if (!l) return box;
  const row = document.createElement("label");
  row.className = "field";
  const color = document.createElement("input");
  color.type = "color";
  color.id = "p_lightColor";
  color.value = l.color.toLowerCase();
  color.disabled = game;
  color.addEventListener("input", () => {
    const e = editLight();
    if (!e) return;
    e.color = color.value.toUpperCase();
    changed();
  });
  row.append("Цвет", color);
  box.append(row);
  for (const p of LIGHT_PARAMS) {
    if (p.key === "flicker") {
      box.append(
        checkbox("p_flickOn", "Мерцает", l.flicker > 0, game, (v) => {
          const e = editLight();
          if (!e) return;
          if (!v && e.flicker > 0) lastFlicker.set(st.name, e.flicker);
          e.flicker = v ? (lastFlicker.get(st.name) ?? NEW_LIGHT.flicker) : 0;
          changed();
        }),
      );
      if (!(l.flicker > 0)) continue;
    }
    const label = document.createElement("label");
    label.className = "field";
    const out = document.createElement("output");
    const input = document.createElement("input");
    input.type = "range";
    input.id = `p_l_${p.id}`;
    input.min = String(p.min);
    input.max = String(p.max);
    input.step = String(p.step);
    input.value = String(l[p.key]);
    input.disabled = game;
    out.textContent = l[p.key].toFixed(2);
    input.addEventListener("input", () => {
      const e = editLight();
      if (!e) return;
      const v = r3(Number(input.value));
      e[p.key] = v;
      out.textContent = v.toFixed(2);
      changed();
    });
    label.append(p.label, out, input);
    box.append(label);
  }
  const key = campKey(st.name);
  box.append(Object.assign(document.createElement("p"), { className: "note", textContent: `В игре: CAMP_LIGHTS.${key}. Свет виден только ночью: галочка «Ночь» в разделе «Вид». Огонь и радиус двигаются ручками на холсте.` }));
  return box;
}

function syncLight() {
  const l = lightOf(st.name);
  if (!l) return;
  for (const p of LIGHT_PARAMS) {
    const input = document.getElementById(`p_l_${p.id}`) as HTMLInputElement | null;
    if (!input || document.activeElement === input) continue;
    input.value = String(l[p.key]);
    (input.previousSibling as HTMLOutputElement).textContent = l[p.key].toFixed(2);
  }
}

function slider(p: Param, spec: ShadowSpec, editsSpec: boolean): HTMLElement {
  const label = document.createElement("label");
  label.className = "field";
  const out = document.createElement("output");
  const input = document.createElement("input");
  input.type = "range";
  input.id = `p_${p.id}`;
  input.min = String(p.min);
  input.max = String(p.max);
  input.step = String(p.step);
  input.value = String(p.get(spec));
  out.textContent = p.get(spec).toFixed(2);
  input.addEventListener("input", () => {
    const v = r3(Number(input.value));
    out.textContent = v.toFixed(2);
    if (editsSpec) {
      p.set(edit(), v);
      changed();
    } else {
      p.set(spec, v);
      requestRender();
    }
  });
  label.append(p.label, out, input);
  return label;
}

function syncParams(spec: ShadowSpec) {
  for (const p of params(spec)) {
    const input = document.getElementById(`p_${p.id}`) as HTMLInputElement | null;
    if (!input || document.activeElement === input) continue;
    input.value = String(p.get(spec));
    (input.previousSibling as HTMLOutputElement | null)!.textContent = p.get(spec).toFixed(2);
  }
}

function refreshLight() {
  const L = st.light;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#lightKind button")) b.setAttribute("aria-pressed", String(b.dataset.k === L.kind));
  $("sunBox").hidden = L.kind !== "sun";
  $("lampBox").hidden = L.kind !== "lamp";
  $<HTMLInputElement>("hour").value = String(L.hour);
  $("hourOut").textContent = clock(L.hour);
  $<HTMLInputElement>("lampH").value = String(L.lamp.h);
  $("lampHOut").textContent = L.lamp.h.toFixed(2);
  $<HTMLInputElement>("tilt").value = String(L.tilt);
  $("tiltOut").textContent = L.tilt.toFixed(2);
  $<HTMLSelectElement>("season").value = L.season;
  $<HTMLSelectElement>("weather").value = L.weather;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#compare button")) b.setAttribute("aria-pressed", String(b.dataset.c === st.compare));
  $<HTMLInputElement>("spriteAlpha").value = String(st.spriteAlpha);
  $("alphaOut").textContent = st.spriteAlpha.toFixed(2);
  $<HTMLInputElement>("marks").checked = st.marks;
  $<HTMLInputElement>("nightOn").checked = st.night;
  requestRender();
}

function wire() {
  buildList();
  const season = $<HTMLSelectElement>("season");
  for (const [id, label] of SEASONS) season.append(new Option(label, id));
  const weather = $<HTMLSelectElement>("weather");
  for (const [id, label] of WEATHERS) weather.append(new Option(label, id));
  $("prev").addEventListener("click", () => step(-1));
  $("next").addEventListener("click", () => step(1));
  $("zoomIn").addEventListener("click", () => zoom(1.25));
  $("zoomOut").addEventListener("click", () => zoom(0.8));
  $("fit").addEventListener("click", () => {
    st.fitted = "";
    requestRender();
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>("#tools [data-mode]")) b.addEventListener("click", () => setMode(b.dataset.mode as Mode));
  for (const b of document.querySelectorAll<HTMLButtonElement>("#tools [data-act]")) b.addEventListener("click", () => act(b.dataset.act!));
  for (const b of document.querySelectorAll<HTMLButtonElement>("#views button")) b.addEventListener("click", () => setView(b.dataset.view as ShadowView));
  $("reset").addEventListener("click", () => {
    drafts.delete(st.name);
    lightDrafts.delete(st.name);
    st.part = st.foot = st.vert = -1;
    changed();
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>("#lightKind button"))
    b.addEventListener("click", () => {
      st.light.kind = b.dataset.k as "sun" | "lamp";
      refreshLight();
    });
  $<HTMLInputElement>("hour").addEventListener("input", (e) => {
    st.light.hour = Number((e.target as HTMLInputElement).value);
    refreshLight();
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>("#presets button"))
    b.addEventListener("click", () => {
      st.light.hour = Number(b.dataset.h);
      refreshLight();
    });
  season.addEventListener("change", () => {
    st.light.season = season.value as SeasonId;
    refreshLight();
  });
  weather.addEventListener("change", () => {
    st.light.weather = weather.value;
    refreshLight();
  });
  $<HTMLInputElement>("lampH").addEventListener("input", (e) => {
    st.light.lamp.h = Number((e.target as HTMLInputElement).value);
    refreshLight();
  });
  $<HTMLInputElement>("tilt").addEventListener("input", (e) => {
    st.light.tilt = Number((e.target as HTMLInputElement).value);
    refreshLight();
  });
  for (const b of document.querySelectorAll<HTMLButtonElement>("#compare button"))
    b.addEventListener("click", () => {
      st.compare = b.dataset.c as "draft" | "game";
      refreshLight();
      refreshPanel();
    });
  $<HTMLInputElement>("spriteAlpha").addEventListener("input", (e) => {
    st.spriteAlpha = Number((e.target as HTMLInputElement).value);
    refreshLight();
  });
  $<HTMLInputElement>("nightOn").addEventListener("change", (e) => {
    st.night = (e.target as HTMLInputElement).checked;
    refreshLight();
  });
  $<HTMLInputElement>("marks").addEventListener("change", (e) => {
    st.marks = (e.target as HTMLInputElement).checked;
    refreshLight();
  });
  $("copy").addEventListener("click", () => {
    const ta = $<HTMLTextAreaElement>("out");
    const text = exportText();
    navigator.clipboard?.writeText(text).then(
      () => setSave("Скопировано"),
      () => {
        ta.focus();
        ta.select();
      },
    ) ?? (ta.focus(), ta.select());
  });
  window.addEventListener("keydown", (e) => {
    if ((e.target as HTMLElement).closest("input, select, textarea")) return;
    if (e.key === "Delete" || e.key === "Backspace") act("del");
    else if (e.key === "[") step(-1);
    else if (e.key === "]") step(1);
    else if (e.key === "Escape") {
      st.part = st.foot = st.vert = -1;
      setMode("move");
      requestRender();
    }
  });
  new ResizeObserver(resize).observe(wrap);
}

wire();
let first = SPRITES[0]!.name;
try {
  const saved = localStorage.getItem("scrab.shadowMarker.current");
  if (saved && SPRITES.some((s) => s.name === saved)) first = saved;
} catch {
  // память браузера недоступна
}
for (const s of SPRITES) art(s.name);
select(first);
refreshLight();
resize();
void connect();
