import { MAX_CRAB_LEVEL, xpToNext } from "@scrab/shared/crab";
import { getEvent } from "@scrab/shared/data";
import { CLEAN_DONE, isCellActive, isSiteActive, isSiteExhausted, itemInCell, layersCleared, tileState } from "@scrab/shared/digsite";
import { currentEnergy, travelEnergyParams } from "@scrab/shared/energy";
import { createRng } from "@scrab/shared/rng";
import type { SaveData } from "@scrab/shared/save";
import { applySortieAction, siteLayout, sortieSite, type SortieAction } from "@scrab/shared/sortie";
import { finishSortie, newPlayer, startSortie } from "../src/commands";
import { catchUp } from "../src/world";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 5, 1, 0, 0, 0);

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]! : fallback;
}
const DAYS = Number(arg("days", "120"));
const SESSIONS = arg("sessions", "8,13,20").split(",").map(Number);
const SEEDS = Number(arg("seeds", "3"));
const MARKS = [3, 6, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50];

interface DayLog { xp: number; sorties: number; finds: number; byDifficulty: Record<string, number>; xpByDifficulty: Record<string, number> }

function run(seed: string) {
  const rng = createRng(seed);
  let save: SaveData = { ...newPlayer(T0, "UTC"), tutorial: undefined };
  save = { ...save, crab: { ...save.crab, name: "Sim" } };
  const reached: Record<number, number> = {};
  const days: DayLog[] = [];
  let lastSite: string | null = null;
  let n = 0;
  for (let d = 0; d < DAYS && save.crab.level < MAX_CRAB_LEVEL; d++) {
    const log: DayLog = { xp: 0, sorties: 0, finds: 0, byDifficulty: {}, xpByDifficulty: {} };
    days.push(log);
    for (const h of SESSIONS) {
      const now = T0 + d * DAY + h * HOUR + rng.int(0, 40) * 60_000;
      save = catchUp(save, now);
      while (currentEnergy(save.travelEnergy, travelEnergyParams(save), now) >= 1) {
        const live = Object.values(save.sites).filter((s) => isSiteActive(s, now) && !isSiteExhausted(siteLayout(s), s));
        if (live.length === 0) break;
        const site = live.find((s) => s.id === lastSite) ?? rng.pick(live);
        const started = startSortie(save, site.id, now, `s${n++}`);
        if (!started.ok) break;
        lastSite = site.id;
        log.byDifficulty[site.difficulty ?? "old"] = (log.byDifficulty[site.difficulty ?? "old"] ?? 0) + 1;
        let s = started.save;
        let sortie = started.sortie;
        const actions: SortieAction[] = [];
        const act = (a: SortieAction) => {
          const step = applySortieAction(s, sortie, a);
          if (!step.result.ok) return null;
          s = step.save;
          sortie = step.sortie;
          actions.push(a);
          return step.result;
        };
        while (sortie.stamina > 0) {
          const st = sortieSite(s, sortie)!;
          const layout = siteLayout(st);
          const open = (c: number) => {
            if (!isCellActive(layout, c) || tileState(layout, st, c).ground === null) return false;
            const here = itemInCell(layout, c);
            return here === null || sortie.found.includes(here) || layersCleared(layout, st, c) < layout.items[here]!.layer;
          };
          let target: number[] = [];
          layout.items.forEach((it, i) => {
            if (sortie.found.includes(i)) return;
            if (it.cells.some((c) => layersCleared(layout, st, c) >= it.layer)) target.push(...it.cells.filter((c) => layersCleared(layout, st, c) < it.layer));
          });
          if (target.length === 0) target = Array.from({ length: layout.w * layout.h }, (_, c) => c).filter(open);
          if (target.length === 0) break;
          const r = act({ t: "dig", cell: rng.pick(target) });
          if (!r || !("uncovered" in r)) break;
          for (const item of r.ok ? r.uncovered : []) act({ t: "clean", item, progress: CLEAN_DONE });
        }
        const done = finishSortie(started.save, sortie.id, actions);
        if (!done.ok) throw new Error(done.error);
        save = done.save;
        log.sorties++;
        log.xp += done.summary.xp?.total ?? 0;
        const dk = site.difficulty ?? "old";
        log.xpByDifficulty[dk] = (log.xpByDifficulty[dk] ?? 0) + (done.summary.xp?.total ?? 0);
        log.finds += done.summary.items.length;
        for (let l = done.summary.xp?.levelFrom ?? 0; l < (done.summary.xp?.levelTo ?? 0); l++) reached[l + 1] ??= d + 1;
      }
    }
  }
  return { level: save.crab.level, reached, days };
}

const runs = Array.from({ length: SEEDS }, (_, i) => run(`pace${i}`));
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
console.log(`Дней ${DAYS}, заходы в ${SESSIONS.join(", ")} ч, прогонов ${SEEDS}. Опыт до 50-го: ${Array.from({ length: 49 }, (_, i) => xpToNext(i + 1)!).reduce((a, b) => a + b, 0)}`);
console.log("уровень за срок:", runs.map((r) => r.level).join(", "));
console.log("день уровня:", MARKS.map((m) => `${m}: ${runs.map((r) => r.reached[m] ?? "-").join("/")}`).join("  "));
for (const [a, b] of [[0, 7], [7, 30], [30, 60], [60, 90], [90, 120]] as const) {
  const ds = runs.flatMap((r) => r.days.slice(a, b));
  if (ds.length === 0) continue;
  const mix: Record<string, number> = {};
  for (const x of ds) for (const [k, v] of Object.entries(x.byDifficulty)) mix[k] = (mix[k] ?? 0) + v;
  const total = Object.values(mix).reduce((x, y) => x + y, 0);
  console.log(
    `дни ${a}-${b}: опыт/день ${avg(ds.map((x) => x.xp)).toFixed(0)}, вылазок/день ${avg(ds.map((x) => x.sorties)).toFixed(1)}, находок/вылазку ${(avg(ds.map((x) => x.finds)) / Math.max(1, avg(ds.map((x) => x.sorties)))).toFixed(2)}, сложность ${Object.entries(mix).map(([k, v]) => `${k} ${Math.round((v / total) * 100)}%`).join(" ")}`,
  );
}
const per: Record<string, [number, number]> = {};
for (const r of runs) for (const x of r.days.slice(20)) for (const [k, v] of Object.entries(x.byDifficulty)) { per[k] ??= [0, 0]; per[k][0] += x.xpByDifficulty[k] ?? 0; per[k][1] += v; }
console.log("опыт за вылазку по сложности (с 20-го дня):", Object.entries(per).map(([k, [xp, n]]) => `${k} ${(xp / n).toFixed(1)} (${n})`).join(", "));
void getEvent;
