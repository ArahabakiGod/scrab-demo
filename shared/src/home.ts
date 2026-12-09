// Placing items in the home. Pure logic: the server validates client commands with it and the client draws the ghost item from it. Only items with a place mode can be placed.

import { getItem, itemsData, postcardData, progressionData, type HomeDef, type ItemDef, type ItemSlotDef, type PlaceMode, type ShelfDef } from "./data";
import { addToStorage, removeFromStorage } from "./inventory";
import { npcHomeDef } from "./npcHomes";
import type { StoredItem } from "./save";
import type { SaveData } from "./save";
import type { ItemTraits } from "./traits";

export type { PlaceMode };

export type Surface =
  | { kind: "floor" }
  | { kind: "wall" }
  | { kind: "shelf"; shelf: number }
  | { kind: "item"; uid: string }
  | { kind: "slot"; uid: string; slot: string };

export interface Placement {
  uid: string;
  itemId: string;
  mode: PlaceMode;
  on: Surface;
  x: number;
  y: number;
  angle: number;
  flip: boolean;
  z: number;
  scale?: number;
  lit?: false;
  group?: string;
  note?: PostcardNote;
  photo?: string;
  traits?: ItemTraits;
}

export interface PostcardNote {
  lines: string[];
  stamps: string[];
}

export interface HomeLayout {
  items: Placement[];
}

export interface HomeState {
  layouts: Record<string, HomeLayout>;
  seq: number;
}

export interface DecorTarget {
  mode: PlaceMode;
  on: Surface;
  x: number;
  y: number;
  angle: number;
  flip: boolean;
  z?: number;
  scale?: number;
  lit?: boolean;
}

export type HomeOp =
  | { op: "place"; itemId: string; target: DecorTarget; traits?: ItemTraits | null }
  | { op: "move"; uid: string; target: DecorTarget }
  | { op: "remove"; uid: string }
  | { op: "group"; uids: string[]; group: string | null }
  | { op: "shift"; uids: string[]; dx: number; dd: number; dh: number }
  | { op: "note"; uid: string; note: PostcardNote | null }
  | { op: "photo"; uid: string; photo: string | null };

export type LayerOp = "front" | "forward" | "backward" | "back";

export type HomeError = "bad_request" | "not_enough" | "no_room" | "home_full";

export const MAX_HOME_ITEMS = progressionData.home_edit.max_items;
export type HomeResult = { ok: true; save: SaveData } | { ok: false; error: HomeError };

export const START_HOME_ID = "dune_burrow";

const MODE_SURFACES: Record<PlaceMode, Surface["kind"][]> = {
  stand: ["floor", "shelf", "item"],
  lay: ["floor", "shelf", "item"],
  hang: ["wall"],
  part: ["slot"],
};

const POS_STEP = 0.1;
const Z_STEP = 0.001;
const SCALE_STEP = 0.01;
const OVERLAP_SHARE = 0.9;

export const decorUid = (seq: number): string => `d${seq}`;

export const emptyLayout = (): HomeLayout => ({ items: [] });
export const emptyHomeState = (): HomeState => ({ layouts: {}, seq: 0 });

export function currentHomeId(_save: SaveData): string {
  return START_HOME_ID;
}

export function homeDef(homeId: string): HomeDef {
  const home = progressionData.homes.find((h) => h.id === homeId) ?? npcHomeDef(homeId);
  if (!home) throw new Error(`Unknown home id: ${homeId}`);
  return home;
}

export function layoutOf(save: Pick<SaveData, "home">, homeId: string): HomeLayout {
  return save.home.layouts[homeId] ?? emptyLayout();
}

export function homeItem(itemId: string): ItemDef | null {
  try {
    const it = getItem(itemId);
    return itemsData.home_placeable.includes(it.category) && placeModes(it).length > 0 ? it : null;
  } catch {
    return null;
  }
}

export function placeModes(item: ItemDef): PlaceMode[] {
  return item.place ?? [];
}

export const allowsMode = (item: ItemDef, mode: PlaceMode): boolean => placeModes(item).includes(mode);

export function floorMode(item: ItemDef): "stand" | "lay" | null {
  return (placeModes(item).find((m) => m === "stand" || m === "lay") as "stand" | "lay" | undefined) ?? null;
}

export const slotsOf = (item: ItemDef): ItemSlotDef[] => item.slots ?? [];

export function placedCounts(layout: HomeLayout): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of layout.items) out[p.itemId] = (out[p.itemId] ?? 0) + 1;
  return out;
}

export function placedTotal(save: Pick<SaveData, "home">): number {
  return Object.values(save.home.layouts).reduce((n, l) => n + l.items.length, 0);
}

export function onFloor(homeId: string, x: number, y: number): boolean {
  const w = homeDef(homeId).floor[0];
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= w && y >= 0 && y <= placeDepth(homeId);
}

export function placeDepth(homeId: string): number {
  return homeDef(homeId).floor[1] * (1 - progressionData.home_edit.floor_cut);
}

export function onWall(homeId: string, x: number, y: number): boolean {
  const home = homeDef(homeId);
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= home.floor[0] && y >= 0 && y <= home.wall_cm;
}

export function shelfOf(homeId: string, index: number): ShelfDef | null {
  return Number.isInteger(index) ? (homeDef(homeId).shelves[index] ?? null) : null;
}

export function onShelf(shelf: ShelfDef, x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && x >= shelf.x0 && x <= shelf.x1 && y >= 0 && y <= shelf.depth;
}

export const placedByUid = (layout: HomeLayout, uid: string): Placement | undefined => layout.items.find((p) => p.uid === uid);

export function hostUid(p: Placement): string | null {
  return p.on.kind === "item" || p.on.kind === "slot" ? p.on.uid : null;
}

export function dependents(layout: HomeLayout, uid: string): Placement[] {
  const out: Placement[] = [];
  const todo = [uid];
  while (todo.length > 0) {
    const cur = todo.pop()!;
    for (const p of layout.items) {
      if (hostUid(p) === cur && !out.includes(p)) {
        out.push(p);
        todo.push(p.uid);
      }
    }
  }
  return out;
}

const standingHost = (host: Placement | undefined): host is Placement => !!host && host.mode === "stand" && host.angle === 0;

export function slotTaker(layout: HomeLayout, hostUidV: string, slot: string, ignoreUid?: string): string | null {
  const p = layout.items.find((q) => q.on.kind === "slot" && q.on.uid === hostUidV && q.on.slot === slot && q.uid !== ignoreUid);
  return p?.uid ?? null;
}

export function freeSlots(layout: HomeLayout, itemId: string, ignoreUid?: string): { uid: string; slot: ItemSlotDef }[] {
  const out: { uid: string; slot: ItemSlotDef }[] = [];
  for (const host of layout.items) {
    if (host.uid === ignoreUid || !standingHost(host)) continue;
    if (ignoreUid && dependents(layout, ignoreUid).some((d) => d.uid === host.uid)) continue;
    for (const slot of slotsOf(getItem(host.itemId))) {
      if (slot.accepts.includes(itemId) && !slotTaker(layout, host.uid, slot.id, ignoreUid)) out.push({ uid: host.uid, slot });
    }
  }
  return out;
}

export function canPlaceDecor(homeId: string, layout: HomeLayout, itemId: string, target: DecorTarget, ignoreUid?: string): boolean {
  const item = homeItem(itemId);
  if (!item || !targetShapeOk(target) || !allowsMode(item, target.mode) || !MODE_SURFACES[target.mode].includes(target.on.kind)) return false;
  const on = target.on;
  switch (on.kind) {
    case "floor":
      return onFloor(homeId, target.x, target.y);
    case "wall":
      return onWall(homeId, target.x, target.y);
    case "shelf": {
      const shelf = shelfOf(homeId, on.shelf);
      return !!shelf && onShelf(shelf, target.x, target.y);
    }
    case "item": {
      const host = placedByUid(layout, on.uid);
      const size = host ? getItem(host.itemId).surface : undefined;
      if (!standingHost(host) || !size || host.uid === ignoreUid) return false;
      if (ignoreUid && dependents(layout, ignoreUid).some((d) => d.uid === host.uid)) return false;
      return Math.abs(target.x) <= size[0] / 2 && Math.abs(target.y) <= size[1] / 2;
    }
    case "slot":
      return freeSlots(layout, itemId, ignoreUid).some((f) => f.uid === on.uid && f.slot.id === on.slot);
  }
}

function surfaceShapeOk(on: unknown): on is Surface {
  if (!on || typeof on !== "object") return false;
  const s = on as Record<string, unknown>;
  switch (s.kind) {
    case "floor":
    case "wall":
      return true;
    case "shelf":
      return Number.isInteger(s.shelf);
    case "item":
      return typeof s.uid === "string";
    case "slot":
      return typeof s.uid === "string" && typeof s.slot === "string";
    default:
      return false;
  }
}

function targetShapeOk(target: DecorTarget): boolean {
  return (
    !!target &&
    MODE_SURFACES[target.mode] !== undefined &&
    surfaceShapeOk(target.on) &&
    Number.isFinite(target.x) &&
    Number.isFinite(target.y) &&
    Number.isFinite(target.angle) &&
    typeof target.flip === "boolean" &&
    (target.z === undefined || Number.isFinite(target.z)) &&
    (target.scale === undefined || Number.isFinite(target.scale)) &&
    (target.lit === undefined || typeof target.lit === "boolean")
  );
}

const stored = (v: number) => Number((Math.round(v / POS_STEP) * POS_STEP).toFixed(1));
const storedZ = (v: number) => Number((Math.round(v / Z_STEP) * Z_STEP).toFixed(3));
export const normAngle = (a: number) => ((Math.round(a) % 360) + 360) % 360;
export const isFixed = (itemId: string): boolean => getItem(itemId).fixed === true;
export function storedAngle(itemId: string, mode: PlaceMode, a: number): number {
  if (mode === "part" || isFixed(itemId)) return 0;
  return normAngle(a);
}
export const spinsFully = (mode: PlaceMode): boolean => mode !== "part";

export function scaleRange(itemId: string): [number, number] {
  const { scale, min_cm } = progressionData.home_edit;
  const lo = Math.max(scale[0], Math.min(1, min_cm / getItem(itemId).cm));
  return [Math.ceil(lo / SCALE_STEP - 1e-9) * SCALE_STEP, scale[1]].map((v) => Number(v.toFixed(2))) as [number, number];
}
export function storedScale(itemId: string, s: number): number {
  const [lo, hi] = scaleRange(itemId);
  return Number(Math.min(hi, Math.max(lo, Math.round(s / SCALE_STEP) * SCALE_STEP)).toFixed(2));
}
export const scaleOf = (p: Pick<Placement, "scale">): number => p.scale ?? 1;
export const isLit = (p: Pick<Placement, "lit">): boolean => p.lit !== false;

const sameSurface = (a: Surface, b: Surface): boolean => JSON.stringify(a) === JSON.stringify(b);

function placementOf(uid: string, itemId: string, t: DecorTarget, prev?: Placement, traits = prev?.traits): Placement {
  const slot = t.mode === "part";
  const x = slot ? 0 : stored(t.x);
  const y = slot ? 0 : stored(t.y);
  const keepLayer = prev && sameSurface(prev.on, t.on);
  const z = t.z !== undefined ? t.z : keepLayer ? y + (prev.z - prev.y) : y;
  const on: Surface = { ...t.on } as Surface;
  const p: Placement = { uid, itemId, mode: t.mode, on, x, y, angle: storedAngle(itemId, t.mode, t.angle), flip: t.flip, z: storedZ(z) };
  const scale = storedScale(itemId, t.scale ?? prev?.scale ?? 1);
  if (scale !== 1) p.scale = scale;
  if ((t.lit === false || (t.lit === undefined && prev?.lit === false)) && getItem(itemId).light) p.lit = false;
  if (prev?.group) p.group = prev.group;
  if (prev?.note) p.note = prev.note;
  if (prev?.photo) p.photo = prev.photo;
  return traits ? { ...p, traits } : p;
}

const withLayout = (save: SaveData, homeId: string, layout: HomeLayout, seq = save.home.seq): SaveData => ({
  ...save,
  home: { layouts: { ...save.home.layouts, [homeId]: layout }, seq },
});

const fail = (error: HomeError) => ({ ok: false, error }) as const;

export function placeDecor(save: SaveData, homeId: string, itemId: string, target: DecorTarget, traits: ItemTraits | undefined | "any" = "any"): HomeResult {
  const item = homeItem(itemId);
  if (!item || !targetShapeOk(target) || !allowsMode(item, target.mode) || !MODE_SURFACES[target.mode].includes(target.on.kind)) return fail("bad_request");
  const layout = layoutOf(save, homeId);
  if (!surfaceExists(homeId, layout, target.on)) return fail("bad_request");
  if (layout.items.length >= MAX_HOME_ITEMS) return fail("home_full");
  const row = traits === "any" ? save.storage.find((s) => s.itemId === itemId && s.count > 0) : null;
  const taken = traits === "any" ? row?.traits : traits;
  const storage = row === undefined ? null : removeFromStorage(save.storage, itemId, 1, taken);
  if (!storage) return fail("not_enough");
  if (!canPlaceDecor(homeId, layout, itemId, target)) return fail("no_room");

  const uid = decorUid(save.home.seq + 1);
  const next: HomeLayout = { items: [...layout.items, placementOf(uid, itemId, target, undefined, taken)] };
  return { ok: true, save: { ...withLayout(save, homeId, next, save.home.seq + 1), storage } };
}

function surfaceExists(homeId: string, layout: HomeLayout, on: Surface): boolean {
  if (on.kind === "shelf") return shelfOf(homeId, on.shelf) !== null;
  if (on.kind === "item" || on.kind === "slot") return !!placedByUid(layout, on.uid);
  return true;
}

export function moveDecor(save: SaveData, homeId: string, uid: string, target: DecorTarget): HomeResult {
  if (!targetShapeOk(target)) return fail("bad_request");
  const layout = layoutOf(save, homeId);
  const cur = placedByUid(layout, uid);
  if (!cur) return fail("bad_request");
  const item = homeItem(cur.itemId);
  if (!item || !allowsMode(item, target.mode) || !MODE_SURFACES[target.mode].includes(target.on.kind)) return fail("bad_request");
  if (!surfaceExists(homeId, layout, target.on)) return fail("bad_request");
  if (target.mode !== cur.mode && dependents(layout, uid).length > 0) return fail("no_room");
  if (storedAngle(cur.itemId, target.mode, target.angle) !== cur.angle && dependents(layout, uid).length > 0) return fail("no_room");
  if (!canPlaceDecor(homeId, layout, cur.itemId, target, uid)) return fail("no_room");
  const next: HomeLayout = { items: layout.items.map((p) => (p.uid === uid ? placementOf(uid, cur.itemId, target, p) : p)) };
  return { ok: true, save: withLayout(save, homeId, next) };
}

export function removeDecor(save: SaveData, homeId: string, uid: string): HomeResult {
  const layout = layoutOf(save, homeId);
  const placed = placedByUid(layout, uid);
  if (!placed) return fail("bad_request");
  const gone = [placed, ...dependents(layout, uid)];
  const back: StoredItem[] = gone.map((p) => (p.traits ? { itemId: p.itemId, count: 1, traits: p.traits } : { itemId: p.itemId, count: 1 }));
  const next: HomeLayout = { items: layout.items.filter((p) => !gone.includes(p)) };
  return { ok: true, save: { ...withLayout(save, homeId, next), storage: addToStorage(save.storage, back) } };
}

export function floorOrder(layout: HomeLayout): Placement[] {
  const seq = (uid: string) => Number(uid.slice(1)) || 0;
  return layout.items.filter((p) => p.on.kind === "floor").sort((a, b) => a.z - b.z || seq(a.uid) - seq(b.uid));
}

export function overlaps(a: Placement, b: Placement): boolean {
  const reach = ((getItem(a.itemId).cm + getItem(b.itemId).cm) / 2) * OVERLAP_SHARE;
  return Math.hypot(a.x - b.x, a.y - b.y) < reach;
}

export function wallOrder(layout: HomeLayout): Placement[] {
  const seq = (uid: string) => Number(uid.slice(1)) || 0;
  return layout.items.filter((p) => p.on.kind === "wall").sort((a, b) => a.z - b.z || seq(a.uid) - seq(b.uid));
}

export const hasLayers = (p: Pick<Placement, "on">): boolean => p.on.kind === "floor" || p.on.kind === "wall";

export function layerZ(layout: HomeLayout, uid: string, op: LayerOp): number | null {
  const kind = layout.items.find((p) => p.uid === uid)?.on.kind;
  const order = kind === "floor" ? floorOrder(layout) : kind === "wall" ? wallOrder(layout) : [];
  const i = order.findIndex((p) => p.uid === uid);
  if (i < 0) return null;
  const me = order[i]!;
  if (op === "front") return i === order.length - 1 ? null : storedZ(order[order.length - 1]!.z + 1);
  if (op === "back") return i === 0 ? null : storedZ(order[0]!.z - 1);
  const step = op === "forward" ? 1 : -1;
  for (let j = i + step; j >= 0 && j < order.length; j += step) {
    const other = order[j]!;
    if (!overlaps(me, other)) continue;
    const beyond = order[j + step];
    const z = beyond ? (other.z + beyond.z) / 2 : other.z + step;
    return storedZ(beyond && Math.abs(beyond.z - other.z) < Z_STEP * 2 ? other.z + step * Z_STEP : z);
  }
  return null;
}

export function targetOf(p: Placement): DecorTarget {
  return { mode: p.mode, on: p.on, x: p.x, y: p.y, angle: p.angle, flip: p.flip, z: p.z, scale: scaleOf(p), lit: isLit(p) };
}

export function applyHomeOp(save: SaveData, homeId: string, op: HomeOp, cleanTraitsOf: (itemId: string, t: ItemTraits | null) => ItemTraits | undefined = (_i, t) => t ?? undefined): HomeResult {
  if (!op || typeof op !== "object") return fail("bad_request");
  switch (op.op) {
    case "place":
      return placeDecor(save, homeId, op.itemId, op.target, op.traits === undefined ? "any" : cleanTraitsOf(op.itemId, op.traits));
    case "move":
      return moveDecor(save, homeId, op.uid, op.target);
    case "remove":
      return removeDecor(save, homeId, op.uid);
    case "group":
      return groupDecor(save, homeId, op.uids, op.group);
    case "shift":
      return shiftDecor(save, homeId, op.uids, op.dx, op.dd, op.dh);
    case "note":
      return noteDecor(save, homeId, op.uid, op.note);
    case "photo":
      return photoDecor(save, homeId, op.uid, op.photo);
    default:
      return fail("bad_request");
  }
}

export const groupMembers = (layout: HomeLayout, group: string): Placement[] => layout.items.filter((p) => p.group === group);

const GROUP_ID = /^[a-z0-9_]{1,32}$/;

export function groupDecor(save: SaveData, homeId: string, uids: string[], group: string | null): HomeResult {
  const layout = layoutOf(save, homeId);
  if (!Array.isArray(uids) || uids.length === 0 || new Set(uids).size !== uids.length || uids.length > layout.items.length) return fail("bad_request");
  if (group !== null && (typeof group !== "string" || !GROUP_ID.test(group) || uids.length < 2)) return fail("bad_request");
  const set = new Set(uids);
  const chosen = layout.items.filter((p) => set.has(p.uid));
  if (chosen.length !== uids.length || (group !== null && chosen.some((p) => hostUid(p) !== null))) return fail("bad_request");
  const items = layout.items.map((p) => {
    if (!set.has(p.uid)) return p;
    const { group: _old, ...rest } = p;
    return group === null ? rest : { ...rest, group };
  });
  return { ok: true, save: withLayout(save, homeId, { items }) };
}

function shiftedTarget(p: Placement, dx: number, dd: number, dh: number): DecorTarget | null {
  if (hostUid(p)) return null;
  const t = targetOf(p);
  if (p.on.kind === "floor") return { ...t, x: p.x + dx, y: p.y + dd, z: p.z + dd };
  if (p.on.kind === "wall") return { ...t, x: p.x + dx, y: p.y + dh };
  return { ...t, x: p.x + dx };
}

export function shiftDecor(save: SaveData, homeId: string, uids: string[], dx: number, dd: number, dh: number): HomeResult {
  if (!Array.isArray(uids) || uids.length === 0 || ![dx, dd, dh].every(Number.isFinite)) return fail("bad_request");
  let cur = save;
  for (const uid of new Set(uids)) {
    const p = placedByUid(layoutOf(cur, homeId), uid);
    if (!p) return fail("bad_request");
    const t = shiftedTarget(p, dx, dd, dh);
    if (!t) continue;
    const r = moveDecor(cur, homeId, uid, t);
    if (!r.ok) return r;
    cur = r.save;
  }
  return { ok: true, save: cur };
}

export function noteDecor(save: SaveData, homeId: string, uid: string, note: PostcardNote | null): HomeResult {
  const layout = layoutOf(save, homeId);
  const p = placedByUid(layout, uid);
  if (!p || !(getItem(p.itemId).interact ?? []).includes("write")) return fail("bad_request");
  if (note !== null && !validNote(note)) return fail("bad_request");
  const items = layout.items.map((q) => {
    if (q.uid !== uid) return q;
    const { note: _old, ...rest } = q;
    return note === null || (note.lines.length === 0 && note.stamps.length === 0) ? rest : { ...rest, note: { lines: [...note.lines], stamps: [...note.stamps] } };
  });
  return { ok: true, save: withLayout(save, homeId, { items }) };
}

export function validNote(note: unknown): note is PostcardNote {
  if (!note || typeof note !== "object") return false;
  const n = note as Record<string, unknown>;
  const { max_lines, max_stamps } = progressionData.home_fun.postcard;
  const ids = (v: unknown, known: Set<string>, max: number) => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string" && known.has(x));
  return ids(n.lines, new Set(postcardData.phrases.map((x) => x.id)), max_lines) && ids(n.stamps, new Set(postcardData.stamps.map((x) => x.id)), max_stamps);
}

export function photoDecor(save: SaveData, homeId: string, uid: string, photo: string | null): HomeResult {
  const layout = layoutOf(save, homeId);
  const p = placedByUid(layout, uid);
  if (!p || !(getItem(p.itemId).interact ?? []).includes("view")) return fail("bad_request");
  if (photo !== null && (typeof photo !== "string" || !(save.photos ?? []).includes(photo))) return fail("bad_request");
  const items = layout.items.map((q) => {
    if (q.uid !== uid) return q;
    const { photo: _old, ...rest } = q;
    return photo === null ? rest : { ...rest, photo };
  });
  return { ok: true, save: withLayout(save, homeId, { items }) };
}

export function dropPhoto(save: SaveData, photo: string): SaveData {
  const layouts: Record<string, HomeLayout> = {};
  for (const [id, l] of Object.entries(save.home.layouts)) {
    layouts[id] = { items: l.items.map((p) => (p.photo === photo ? (({ photo: _p, ...rest }) => rest)(p) : p)) };
  }
  return { ...save, home: { ...save.home, layouts }, photos: (save.photos ?? []).filter((x) => x !== photo) };
}

export function applyHomeOps(
  save: SaveData,
  homeId: string,
  ops: HomeOp[],
  cleanTraitsOf?: (itemId: string, t: ItemTraits | null) => ItemTraits | undefined,
): { ok: true; save: SaveData } | { ok: false; error: HomeError; at: number } {
  if (!Array.isArray(ops) || ops.length > progressionData.home_edit.max_ops) return { ok: false, error: "bad_request", at: 0 };
  let cur = save;
  for (let i = 0; i < ops.length; i++) {
    const r = applyHomeOp(cur, homeId, ops[i]!, cleanTraitsOf);
    if (!r.ok) return { ok: false, error: r.error, at: i };
    cur = r.save;
  }
  return { ok: true, save: cur };
}

export function compactOps(ops: HomeOp[]): HomeOp[] {
  const out: HomeOp[] = [];
  for (const op of ops) {
    const last = out[out.length - 1];
    const full = op.op === "move" && op.target.z !== undefined && op.target.scale !== undefined && op.target.lit !== undefined;
    if (full && last?.op === "move" && last.uid === op.uid) out[out.length - 1] = op;
    else out.push(op);
  }
  return out;
}

export function absX(layout: HomeLayout, p: Placement, seen = new Set<string>()): number {
  const host = hostUid(p);
  if (!host || seen.has(p.uid)) return p.x;
  seen.add(p.uid);
  const h = placedByUid(layout, host);
  return h ? absX(layout, h, seen) + (p.on.kind === "item" ? p.x : 0) : p.x;
}

const HANG_AT = 30;

export function modeTarget(homeId: string, layout: HomeLayout, p: Placement, mode: PlaceMode): DecorTarget | null {
  const item = homeItem(p.itemId);
  if (!item || !allowsMode(item, mode) || mode === p.mode || dependents(layout, p.uid).length > 0) return null;
  return targetInMode(homeId, layout, p, mode);
}

function targetInMode(homeId: string, layout: HomeLayout, p: Placement, mode: PlaceMode): DecorTarget | null {
  const home = homeDef(homeId);
  const x = Math.max(0, Math.min(home.floor[0], absX(layout, p)));
  let target: DecorTarget | null = null;
  if (mode === "hang") target = { mode, on: { kind: "wall" }, x, y: Math.min(HANG_AT, home.wall_cm), angle: 0, flip: p.flip };
  else if (mode === "stand" || mode === "lay") {
    target =
      p.mode === "hang" || p.mode === "part"
        ? { mode, on: { kind: "floor" }, x, y: 2, angle: 0, flip: p.flip }
        : { mode, on: p.on, x: p.x, y: p.y, angle: 0, flip: p.flip };
  } else {
    const best = freeSlots(layout, p.itemId, p.uid)
      .map((f) => ({ f, d: Math.abs(absX(layout, placedByUid(layout, f.uid)!) - x) }))
      .sort((a, b) => a.d - b.d)[0];
    if (best) target = { mode, on: { kind: "slot", uid: best.f.uid, slot: best.f.slot.id }, x: 0, y: 0, angle: 0, flip: false };
  }
  return target && canPlaceDecor(homeId, layout, p.itemId, target, p.uid) ? target : null;
}

const knownItem = (itemId: string): boolean => {
  try {
    getItem(itemId);
    return true;
  } catch {
    return false;
  }
};

function fitsData(homeId: string, layout: HomeLayout, p: Placement): boolean {
  return !knownItem(p.itemId) || canPlaceDecor(homeId, layout, p.itemId, targetOf(p), p.uid);
}

export function reconcileHome(save: SaveData): SaveData {
  let out = save;
  for (const homeId of Object.keys(save.home.layouts)) {
    const loaded = new Set(layoutOf(out, homeId).items.map(hostUid).filter((u): u is string => u !== null));
    if (layoutOf(out, homeId).items.some((p) => loaded.has(p.uid) && p.angle !== 0)) {
      out = withLayout(out, homeId, { items: layoutOf(out, homeId).items.map((p) => (loaded.has(p.uid) && p.angle !== 0 ? { ...p, angle: 0 } : p)) });
    }
    const depth = placeDepth(homeId);
    const edge = Math.floor(depth / POS_STEP + 1e-9) * POS_STEP;
    if (layoutOf(out, homeId).items.some((p) => p.on.kind === "floor" && p.y > depth)) {
      out = withLayout(out, homeId, {
        items: layoutOf(out, homeId).items.map((p) => (p.on.kind === "floor" && p.y > depth ? { ...p, y: stored(edge), z: storedZ(p.z - (p.y - edge)) } : p)),
      });
    }
    for (let guard = layoutOf(out, homeId).items.length; guard >= 0; guard--) {
      const layout = layoutOf(out, homeId);
      const bad = layout.items.find((p) => !fitsData(homeId, layout, p));
      if (!bad) break;
      const item = homeItem(bad.itemId);
      const target =
        item && dependents(layout, bad.uid).length === 0
          ? placeModes(item).reduce<DecorTarget | null>((found, mode) => found ?? targetInMode(homeId, layout, bad, mode), null)
          : null;
      if (target) out = withLayout(out, homeId, { items: layout.items.map((p) => (p.uid === bad.uid ? placementOf(p.uid, p.itemId, target, p) : p)) });
      else {
        const r = removeDecor(out, homeId, bad.uid);
        if (r.ok) out = r.save;
      }
    }
    const layout = layoutOf(out, homeId);
    let changed = false;
    const items = layout.items.map((p) => {
      if (!knownItem(p.itemId)) return p;
      const angle = storedAngle(p.itemId, p.mode, p.angle);
      const scale = storedScale(p.itemId, scaleOf(p));
      if (angle === p.angle && scale === scaleOf(p)) return p;
      changed = true;
      const { scale: _old, ...rest } = p;
      return scale === 1 ? { ...rest, angle } : { ...rest, angle, scale };
    });
    if (changed) out = withLayout(out, homeId, { items });
  }
  return out;
}
