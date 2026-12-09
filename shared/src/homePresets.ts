import { homePresetsData, type HomePresetDef } from "./data";
import { applyHomeOps, decorUid, homeDef, type DecorTarget, type HomeOp, type Surface } from "./home";
import type { SaveData } from "./save";

export const homePresets = (): HomePresetDef[] => homePresetsData.presets;

export function homePreset(id: string): HomePresetDef | null {
  return homePresetsData.presets.find((p) => p.id === id) ?? null;
}

export function presetNeeds(preset: HomePresetDef): { itemId: string; count: number }[] {
  const out = new Map<string, number>();
  for (const it of preset.items) out.set(it.item, (out.get(it.item) ?? 0) + 1);
  return [...out].map(([itemId, count]) => ({ itemId, count }));
}

const inStorage = (save: Pick<SaveData, "storage">, itemId: string): number =>
  save.storage.filter((s) => s.itemId === itemId).reduce((n, s) => n + s.count, 0);

export function presetMissing(save: Pick<SaveData, "storage">, preset: HomePresetDef): { itemId: string; need: number; have: number }[] {
  return presetNeeds(preset)
    .map(({ itemId, count }) => ({ itemId, need: count, have: inStorage(save, itemId) }))
    .filter((m) => m.have < m.need);
}

export function presetSpan(preset: HomePresetDef): [number, number] {
  const xs = preset.items.map((_, i) => absX(preset, i));
  return [Math.min(...xs), Math.max(...xs)];
}

function absX(preset: HomePresetDef, i: number, seen = 0): number {
  const it = preset.items[i]!;
  return typeof it.on === "number" && seen < preset.items.length ? absX(preset, it.on, seen + 1) + it.x : it.x;
}

export function presetRange(homeId: string, preset: HomePresetDef): [number, number] {
  const [lo, hi] = presetSpan(preset);
  return [-lo, homeDef(homeId).floor[0] - hi];
}

export function presetOps(save: SaveData, preset: HomePresetDef, x: number): HomeOp[] {
  const seq0 = save.home.seq;
  const uid = (i: number) => decorUid(seq0 + i + 1);
  const ops: HomeOp[] = preset.items.map((it) => {
    const on: Surface = it.on === "floor" ? { kind: "floor" } : it.on === "wall" ? { kind: "wall" } : { kind: "item", uid: uid(it.on) };
    const target: DecorTarget = {
      mode: it.mode,
      on,
      x: typeof it.on === "number" ? it.x : x + it.x,
      y: it.y,
      angle: it.angle ?? 0,
      flip: it.flip ?? false,
      scale: it.scale ?? 1,
    };
    return { op: "place", itemId: it.item, target };
  });
  const free = preset.items.map((it, i) => (typeof it.on === "number" ? null : uid(i))).filter((u): u is string => u !== null);
  if (free.length >= 2) ops.push({ op: "group", uids: free, group: `g${seq0 + 1}` });
  return ops;
}

export function presetFits(save: SaveData, homeId: string, preset: HomePresetDef, x: number): boolean {
  if (presetMissing(save, preset).length > 0) return false;
  return applyHomeOps(save, homeId, presetOps(save, preset, x)).ok;
}

