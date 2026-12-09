import type * as Phaser from "phaser";
import { useHub } from "./state/hub";
import { useGame } from "./state/store";
import { useLookOverride } from "./state/world";

export interface FpsStats {
  label: string;
  frames: number;
  fps: number;
  avgMs: number;
  p50: number;
  p95: number;
  max: number;
}

export interface PerfLook {
  hour?: number;
  weather?: string;
}

export const SETTLE_MS = 3500;

const game = () => (window as unknown as { __scrabGame?: Phaser.Game }).__scrabGame;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function fps(label = "", ms = 4000): Promise<FpsStats> {
  return new Promise((resolve) => {
    const times: number[] = [];
    let last = performance.now();
    const end = last + ms;
    const tick = (t: number) => {
      times.push(t - last);
      last = t;
      if (t < end) requestAnimationFrame(tick);
      else {
        times.shift();
        times.sort((a, b) => a - b);
        const avg = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
        const at = (q: number) => times[Math.min(times.length - 1, Math.floor(times.length * q))] ?? 0;
        resolve({ label, frames: times.length, fps: +(1000 / avg).toFixed(1), avgMs: +avg.toFixed(1), p50: +at(0.5).toFixed(0), p95: +at(0.95).toFixed(0), max: +(times[times.length - 1] ?? 0).toFixed(0) });
      }
    };
    requestAnimationFrame(tick);
  });
}

async function renders(ms = 3000): Promise<number> {
  const r = game()?.renderer;
  if (!r) return 0;
  const real = r.render;
  const orig = real.bind(r) as (...a: unknown[]) => void;
  let n = 0;
  r.render = ((...a: unknown[]) => {
    n++;
    return orig(...a);
  }) as unknown as typeof r.render;
  await sleep(ms);
  r.render = real;
  return +(n / (ms / 1000)).toFixed(1);
}

async function gl(ms = 2000): Promise<Record<string, number>> {
  const ctx = (game()?.renderer as unknown as { gl?: Record<string, unknown> } | undefined)?.gl;
  if (!ctx) return {};
  const names = ["drawElements", "drawArrays", "bufferSubData", "bindTexture", "texImage2D", "useProgram", "bindFramebuffer"];
  const counts: Record<string, number> = {};
  const orig: Record<string, (...a: unknown[]) => unknown> = {};
  for (const n of names) {
    counts[n] = 0;
    orig[n] = (ctx[n] as (...a: unknown[]) => unknown).bind(ctx);
    ctx[n] = (...a: unknown[]) => {
      counts[n]!++;
      return orig[n]!(...a);
    };
  }
  let frames = 0;
  const t0 = performance.now();
  await new Promise<void>((res) => {
    const tick = () => {
      frames++;
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
      else res();
    };
    requestAnimationFrame(tick);
  });
  for (const n of names) ctx[n] = orig[n];
  return Object.fromEntries(names.map((n) => [n, +(counts[n]! / Math.max(1, frames)).toFixed(1)]));
}

function scene() {
  const g = game();
  const s = g?.scene.getScenes(true)[0];
  if (!g || !s) return null;
  const by: Record<string, number> = {};
  const walk = (o: Phaser.GameObjects.GameObject) => {
    const tex = (o as unknown as { texture?: { key: string } }).texture?.key ?? "";
    const key = `${o.type}:${tex.slice(0, 28)}`;
    by[key] = (by[key] ?? 0) + 1;
    const list = (o as unknown as { list?: Phaser.GameObjects.GameObject[] }).list;
    list?.forEach(walk);
  };
  s.children.list.forEach(walk);
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 14);
  return { key: s.scene.key, canvas: `${g.canvas.width}x${g.canvas.height}`, css: `${g.canvas.clientWidth}x${g.canvas.clientHeight}`, objects: Object.values(by).reduce((a, b) => a + b, 0), top };
}

function look(o: PerfLook | null) {
  useLookOverride.getState().set(o ? { hour: o.hour ?? null, weather: o.weather ?? null } : { hour: null, weather: null });
}

async function island(settleMs = 4000) {
  useGame.getState().goTo("hub");
  await sleep(2500);
  useHub.getState().openIsland();
  await sleep(settleMs);
}

async function table(rows: { label: string; look: PerfLook }[], ms = 4000): Promise<FpsStats[]> {
  const out: FpsStats[] = [];
  for (const r of rows) {
    look(r.look);
    await sleep(SETTLE_MS);
    out.push(await fps(r.label, ms));
  }
  look(null);
  return out;
}

export const STANDARD_LOOKS: { label: string; look: PerfLook }[] = [
  { label: "ясно 12:00", look: { hour: 12, weather: "clear" } },
  { label: "ясно 23:00 (ночь)", look: { hour: 23, weather: "clear" } },
  { label: "дождь 12:00", look: { hour: 12, weather: "rain" } },
  { label: "гроза 12:00", look: { hour: 12, weather: "thunderstorm" } },
  { label: "облачно 12:00", look: { hour: 12, weather: "cloudy" } },
  { label: "ясно 19:00 (закат)", look: { hour: 19, weather: "clear" } },
];

export function installPerf() {
  Object.assign(window, { __scrabPerf: { fps, renders, gl, scene, look, island, table, STANDARD_LOOKS, SETTLE_MS } });
  captureErrors();
}

function captureErrors() {
  const log: { t: number; kind: string; text: string }[] = [];
  const push = (kind: string, text: string, loud = true) => {
    log.push({ t: Math.round(performance.now()), kind, text: text.slice(0, 600) });
    if (log.length > 30) log.shift();
    if (loud) errorBadge();
  };
  window.addEventListener("error", (e) => push("error", `${e.message} @ ${e.filename}:${e.lineno}${e.error?.stack ? " " + String(e.error.stack) : ""}`));
  window.addEventListener("unhandledrejection", (e) => push("rejection", String((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    push("console.error", args.map((a) => (a instanceof Error ? a.stack || a.message : String(a))).join(" "), typeof args[0] === "string" && args[0].startsWith("["));
    original(...args);
  };
  Object.assign(window, { __scrabErrors: log });
}

const BADGE = { top: 6, bg: "#c0392b", fg: "#fff", z: 100000 };
let badge: HTMLDivElement | null = null;
let unseen = 0;
function errorBadge() {
  unseen++;
  if (!badge) {
    badge = document.createElement("div");
    badge.style.cssText = `position:fixed;top:calc(env(safe-area-inset-top, 0px) + ${BADGE.top}px);left:50%;transform:translateX(-50%);z-index:${BADGE.z};padding:3px 10px;border-radius:12px;background:${BADGE.bg};color:${BADGE.fg};font:600 12px/1.3 monospace;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.4)`;
    badge.addEventListener("click", () => { unseen = 0; if (badge) badge.style.display = "none"; });
    document.body.appendChild(badge);
  }
  badge.style.display = "block";
  badge.textContent = `ОШИБКИ ${unseen}`;
}
