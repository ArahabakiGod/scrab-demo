import { create } from "zustand";
import { progressionData } from "@scrab/shared/data";
import { applyHomeOp, applyHomeOps, compactOps, currentHomeId, layoutOf, placedByUid, targetOf, type HomeError, type HomeOp } from "@scrab/shared/home";
import type { SaveData } from "@scrab/shared/save";
import { sameTraits, type ItemTraits } from "@scrab/shared/traits";
import { storage } from "../platform/storage";
import { t } from "../i18n";
import { toast } from "../ui/outcome";
import { useGame } from "./store";

export interface TrayDrag {
  itemId: string;
  traits: ItemTraits | null;
  x: number;
  y: number;
  dropped: boolean;
}

export interface HomeRing {
  x: number;
  y: number;
  r: number;
}

export type DraftError = HomeError | "too_many";

interface DraftStep {
  draft: SaveData;
  ops: HomeOp[];
}

const DRAFT_KEY = "scrab.homeDraft";

interface HomeEditState {
  editing: boolean;
  picked: string | null;
  pickedTraits: ItemTraits | null;
  selected: string | null;
  drag: TrayDrag | null;
  ring: HomeRing | null;
  liveScale: { uid: string; scale: number } | null;
  draft: SaveData | null;
  ops: HomeOp[];
  history: DraftStep[];
  saving: boolean;
  askExit: boolean;
  multi: boolean;
  marked: string[];
  placingPreset: string | null;
  presetBook: string | null;

  setEditing(on: boolean): void;
  pick(itemId: string | null, traits?: ItemTraits | null): void;
  select(uid: string | null): void;
  setLiveScale(live: { uid: string; scale: number } | null): void;
  setDrag(drag: TrayDrag | null): void;
  apply(op: HomeOp): DraftError | null;
  applyMany(ops: HomeOp[]): DraftError | null;
  undo(): void;
  discard(): void;
  requestExit(): void;
  save(): Promise<string>;
  setMulti(on: boolean): void;
  toggleMark(uid: string): void;
}

const freshDraft = (): SaveData | null => useGame.getState().save;

function persist(ops: HomeOp[], draft: SaveData | null) {
  if (ops.length === 0 || !draft) void storage.remove(DRAFT_KEY).catch(() => {});
  else void storage.set(DRAFT_KEY, JSON.stringify({ homeId: currentHomeId(draft), ops })).catch(() => {});
}

function fullOp(op: HomeOp, after: SaveData): HomeOp {
  if (op.op !== "move") return op;
  const moved = placedByUid(layoutOf(after, currentHomeId(after)), op.uid);
  return moved ? { op: "move", uid: op.uid, target: targetOf(moved) } : op;
}

export const useHomeEdit = create<HomeEditState>((set, get) => {
  const commit = (next: SaveData, added: HomeOp[]) => {
    const { draft, ops, history } = get();
    if (!draft) return;
    const depth = progressionData.home_edit.undo_depth;
    const nextOps = compactOps([...ops, ...added]);
    set({ draft: next, ops: nextOps, history: [...history, { draft, ops }].slice(-depth) });
    persist(nextOps, next);
  };

  const restore = async () => {
    let raw: string | null = null;
    try {
      raw = await storage.get(DRAFT_KEY);
    } catch {
      return;
    }
    const s = get();
    if (!raw || !s.editing || !s.draft || s.ops.length > 0) return;
    try {
      const saved = JSON.parse(raw) as { homeId?: string; ops?: HomeOp[] };
      const ops = Array.isArray(saved.ops) ? saved.ops : [];
      if (ops.length === 0 || saved.homeId !== currentHomeId(s.draft)) throw new Error("stale");
      const r = applyHomeOps(s.draft, saved.homeId, ops);
      if (!r.ok) throw new Error("stale");
      set({ draft: r.save, ops, history: [{ draft: s.draft, ops: [] }] });
      toast(t("home_edit.draft_restored"));
    } catch {
      void storage.remove(DRAFT_KEY).catch(() => {});
    }
  };

  return {
    editing: false,
    picked: null,
    pickedTraits: null,
    selected: null,
    drag: null,
    ring: null,
    liveScale: null,
    draft: null,
    ops: [],
    history: [],
    saving: false,
    askExit: false,
    multi: false,
    marked: [],
    placingPreset: null,
    presetBook: null,

    setEditing(on) {
      set({
        editing: on, picked: null, selected: null, drag: null, liveScale: null, draft: on ? freshDraft() : null, ops: [], history: [], askExit: false,
        multi: false, marked: [], placingPreset: null, presetBook: null,
      });
      if (on) void restore();
    },
    discard() {
      persist([], null);
      get().setEditing(false);
    },
    pick(itemId, traits = null) {
      set((s) => {
        const same = s.picked === itemId && sameTraits(s.pickedTraits ?? undefined, traits ?? undefined);
        return { picked: same ? null : itemId, pickedTraits: same ? null : traits, selected: null, placingPreset: null };
      });
    },
    select(uid) {
      set({ selected: uid, picked: null, liveScale: null });
    },
    setLiveScale(liveScale) {
      set({ liveScale });
    },
    setDrag(drag) {
      set(drag ? { drag, picked: null, selected: null } : { drag: null });
    },
    apply(op) {
      return get().applyMany([op]);
    },
    applyMany(list) {
      const { draft, ops, saving } = get();
      if (!draft || saving || list.length === 0) return "bad_request";
      if (ops.length + list.length > progressionData.home_edit.max_ops) return "too_many";
      const homeId = currentHomeId(draft);
      let cur = draft;
      const added: HomeOp[] = [];
      for (const op of list) {
        const r = applyHomeOp(cur, homeId, op);
        if (!r.ok) return r.error;
        cur = r.save;
        added.push(fullOp(op, cur));
      }
      commit(cur, added);
      return null;
    },
    undo() {
      const { history, saving } = get();
      const last = history[history.length - 1];
      if (!last || saving) return;
      const layout = layoutOf(last.draft, currentHomeId(last.draft));
      const selected = get().selected;
      set({
        draft: last.draft,
        ops: last.ops,
        history: history.slice(0, -1),
        selected: selected && placedByUid(layout, selected) ? selected : null,
        marked: get().marked.filter((uid) => placedByUid(layout, uid)),
      });
      persist(last.ops, last.draft);
    },
    requestExit() {
      if (get().ops.length === 0) get().discard();
      else set({ askExit: true });
    },
    async save() {
      const { ops, saving } = get();
      if (saving) return "busy";
      if (ops.length === 0) {
        get().discard();
        return "ok";
      }
      set({ saving: true, askExit: false });
      const r = await useGame.getState().saveHome(ops);
      set({ saving: false });
      if (r === "ok") get().discard();
      return r;
    },
    setMulti(on) {
      set({ multi: on, marked: [], selected: null, picked: null });
    },
    toggleMark(uid) {
      const marked = get().marked;
      set({ marked: marked.includes(uid) ? marked.filter((m) => m !== uid) : [...marked, uid] });
    },
  };
});
