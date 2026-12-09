import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { getItem, itemsData } from "@scrab/shared/data";
import { hangClampY, hangMaxScale } from "../game/hangFit";
import {
  allowsMode, currentHomeId, dependents, floorMode, homeDef, homeItem, hostUid, isLit, layerZ, layoutOf, modeTarget, placeModes, placedByUid, scaleOf, scaleRange, storedScale, targetOf,
  type DecorTarget, type HomeOp, type LayerOp, type Placement, type PlaceMode,
} from "@scrab/shared/home";
import type { SaveData } from "@scrab/shared/save";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useHomeEdit } from "../state/homeEdit";
import { useEdgeLines } from "../state/edgeLines";
import { IconButton } from "./IconButton";
import { sameTraits, traitsKey, type ItemTraits } from "@scrab/shared/traits";
import { traitLabel } from "./traitLabel";
import { ItemSprite } from "./ItemSprite";
import type { GlyphIconName } from "./GlyphIcon";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { PresetBook } from "./PresetBook";
import { AppPortal } from "./AppPortal";
import { toastOutcome } from "./outcome";
import { useT } from "./useT";

const DRAG_UP = 14;

const MODE_ICONS: Record<PlaceMode, GlyphIconName> = { stand: "mode_stand", lay: "mode_lay", hang: "mode_hang", part: "mode_part" };
const MODE_ORDER: PlaceMode[] = ["stand", "lay", "hang", "part"];
const CHIPS = { gap: 10, size: 34 };
const ACTION_SIZE = 30;
const SCALE_STICK = 0.04;

const LAYER_OPS: { op: LayerOp; icon: GlyphIconName }[] = [
  { op: "front", icon: "layer_front" },
  { op: "forward", icon: "layer_forward" },
  { op: "backward", icon: "layer_backward" },
  { op: "back", icon: "layer_back" },
];

export function HomeEditButton() {
  const t = useT();
  const busy = useGame((s) => s.busy);
  return <IconButton icon="decor" label={t("home_edit.edit")} size={44} disabled={busy} onClick={() => useHomeEdit.getState().setEditing(true)} />;
}

function useEditSave(): SaveData | null {
  const draft = useHomeEdit((s) => s.draft);
  const save = useGame((s) => s.save);
  return draft ?? save;
}

function applyOp(op: HomeOp): boolean {
  const err = useHomeEdit.getState().apply(op);
  if (err) toastOutcome(err === "too_many" ? "home_too_many" : err);
  return err === null;
}

function useHint() {
  const t = useT();
  const picked = useHomeEdit((s) => s.picked);
  const pickedTraits = useHomeEdit((s) => s.pickedTraits);
  const selected = useHomeEdit((s) => s.selected);
  const save = useEditSave();
  const multi = useHomeEdit((s) => s.multi);
  const placing = useHomeEdit((s) => s.placingPreset);
  if (!save) return t("home_edit.hint_idle");
  if (placing) return t("home_edit.hint_preset", { name: t(ck.preset(placing, "name")) });
  if (multi) return t("home_edit.hint_multi");
  if (picked) {
    const it = getItem(picked);
    const name = [t(ck.item(it.id, "name")), traitLabel(t, it.id, pickedTraits ?? undefined)].filter(Boolean).join(", ");
    const key = floorMode(it) ? "home_edit.hint_ground" : allowsMode(it, "hang") ? "home_edit.hint_hanging" : "home_edit.hint_part";
    return t(key, { name });
  }
  if (selected) {
    const p = placedByUid(layoutOf(save, currentHomeId(save)), selected);
    if (p) {
      const fixed = getItem(p.itemId).fixed === true;
      const loaded = dependents(layoutOf(save, currentHomeId(save)), p.uid).length > 0;
      const key =
        p.mode === "part"
          ? "home_edit.hint_selected_part"
          : fixed
            ? "home_edit.hint_selected_fixed"
            : loaded
              ? "home_edit.hint_selected_loaded"
              : p.mode === "hang"
                ? "home_edit.hint_selected_hanging"
                : "home_edit.hint_selected";
      return t(key, { name: t(ck.item(p.itemId, "name")) });
    }
  }
  return t("home_edit.hint_idle");
}

function TrayCard({ itemId, traits, count, active }: { itemId: string; traits: ItemTraits | null; count: number; active: boolean }) {
  const t = useT();
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const dragging = useRef(false);
  const dragged = useRef(false);

  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    dragging.current = false;
  };
  const move = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    if (!dragging.current) {
      if (s.y - e.clientY < DRAG_UP || Math.abs(e.clientX - s.x) > s.y - e.clientY) return;
      dragging.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    useHomeEdit.getState().setDrag({ itemId, traits, x: e.clientX, y: e.clientY, dropped: false });
  };
  const up = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const was = dragging.current;
    start.current = null;
    dragging.current = false;
    if (was) {
      e.preventDefault();
      dragged.current = true;
      useHomeEdit.getState().setDrag({ itemId, traits, x: e.clientX, y: e.clientY, dropped: true });
    }
  };
  const cancel = () => {
    if (dragging.current) useHomeEdit.getState().setDrag(null);
    start.current = null;
    dragging.current = false;
  };

  return (
    <button
      className={active ? "home-card active" : "home-card"}
      style={{ borderColor: itemsData.rarities[getItem(itemId).rarity].color }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onClick={() => {
        if (dragged.current) {
          dragged.current = false;
          return;
        }
        useHomeEdit.getState().pick(itemId, traits);
      }}
      title={[t(ck.item(itemId, "name")), traitLabel(t, itemId, traits ?? undefined)].filter(Boolean).join(": ")}
    >
      <ItemSprite itemId={itemId} traits={traits ?? undefined} size={44} />
      {count > 1 && <span className="home-card-count">x{count}</span>}
    </button>
  );
}

export function HomeEditor() {
  const t = useT();
  const save = useEditSave();
  const saving = useHomeEdit((s) => s.saving);
  const dirty = useHomeEdit((s) => s.ops.length > 0);
  const askExit = useHomeEdit((s) => s.askExit);
  const picked = useHomeEdit((s) => s.picked);
  const pickedTraits = useHomeEdit((s) => s.pickedTraits);
  const selected = useHomeEdit((s) => s.selected);
  const grid = useGame((s) => s.settings.homeGrid);
  const canUndo = useHomeEdit((s) => s.history.length > 0);
  const multi = useHomeEdit((s) => s.multi);
  const marked = useHomeEdit((s) => s.marked);
  const placing = useHomeEdit((s) => s.placingPreset);
  const book = useHomeEdit((s) => s.presetBook);
  const [layersOpen, setLayersOpen] = useState(false);
  const hint = useHint();
  const exit = () => {
    const edit = useHomeEdit.getState();
    if (edit.placingPreset) useHomeEdit.setState({ placingPreset: null });
    else if (edit.multi) edit.setMulti(false);
    else edit.requestExit();
  };
  useBack(true, () => (layersOpen ? setLayersOpen(false) : askExit ? useHomeEdit.setState({ askExit: false }) : exit()));

  const homeId = save ? currentHomeId(save) : "";
  const layout = save ? layoutOf(save, homeId) : null;
  const items = useMemo(() => (save?.storage ?? []).filter((s) => homeItem(s.itemId) && s.count > 0), [save?.storage]);
  const chosen: Placement | undefined = layout && selected ? placedByUid(layout, selected) : undefined;
  const ground = chosen?.on.kind === "floor" ? chosen : undefined;
  const lamp = chosen && getItem(chosen.itemId).light ? chosen : undefined;
  useEffect(() => {
    if (!ground) setLayersOpen(false);
  }, [ground]);

  const reshape = (change: Partial<{ flip: boolean; z: number; lit: boolean }>) => {
    if (chosen) applyOp({ op: "move", uid: chosen.uid, target: { ...targetOf(chosen), ...change } });
  };
  const layer = (op: LayerOp) => {
    const z = layout && ground ? layerZ(layout, ground.uid, op) : null;
    if (z !== null) reshape({ z });
  };
  const remove = () => {
    if (!selected) return;
    setLayersOpen(false);
    if (applyOp({ op: "remove", uid: selected })) useHomeEdit.getState().select(null);
  };
  const saveAll = async () => {
    setLayersOpen(false);
    toastOutcome((await useHomeEdit.getState().save()) as Parameters<typeof toastOutcome>[0]);
  };
  const free = layout ? marked.map((uid) => placedByUid(layout, uid)).filter((p): p is Placement => !!p && hostUid(p) === null) : [];
  const markedGroups = [...new Set(free.map((p) => p.group).filter((g): g is string => !!g))];
  const group = () => {
    if (!layout || free.length < 2) return;
    const base = `g${free[0]!.uid.slice(1)}`;
    const taken = new Set(layout.items.map((p) => p.group).filter(Boolean));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
    if (applyOp({ op: "group", uids: free.map((p) => p.uid), group: id })) useHomeEdit.getState().setMulti(false);
  };
  const ungroup = () => {
    if (!layout || markedGroups.length === 0) return;
    const uids = layout.items.filter((p) => p.group && markedGroups.includes(p.group)).map((p) => p.uid);
    if (useHomeEdit.getState().applyMany([{ op: "group", uids, group: null }]) === null) useHomeEdit.getState().setMulti(false);
  };

  return (
    <div className="home-editor">
      <EdgeLines />
      {chosen && layout && !multi && <ModeChips p={chosen} />}
      {chosen && layout && !multi && chosen.mode !== "part" && <SizeSlider key={chosen.uid} p={chosen} />}
      {/* инструменты правки столбиком справа над панелью: отмена, сетка, выбор нескольких, справочник уголков */}
      <div className="home-edit-tools">
        <IconButton icon="undo" label={t("home_edit.undo")} size={ACTION_SIZE} disabled={saving || !canUndo} onClick={() => useHomeEdit.getState().undo()} />
        <IconButton icon="grid" label={t("home_edit.grid")} size={ACTION_SIZE} active={grid} onClick={() => useGame.getState().setHomeGrid(!grid)} />
        <IconButton icon="select" label={t("home_edit.select_many")} size={ACTION_SIZE} active={multi} disabled={saving} onClick={() => useHomeEdit.getState().setMulti(!multi)} />
        <IconButton icon="presets" label={t("presets_ui.open")} size={ACTION_SIZE} active={book !== null || !!placing} disabled={saving} onClick={() => useHomeEdit.setState({ presetBook: "", placingPreset: null })} />
      </div>
      <div className="home-editor-top">
        <p className="home-editor-hint">{hint}</p>
        <IconButton icon="close" label={t("home_edit.exit")} size={ACTION_SIZE} disabled={saving} onClick={exit} />
      </div>
      <div className="home-tray" aria-label={t("home_edit.tray")}>
        {items.length === 0 ? (
          <span className="home-tray-empty">{t("home_edit.empty")}</span>
        ) : (
          items.map((s) => (
            <TrayCard
              key={`${s.itemId}#${traitsKey(s.traits)}`}
              itemId={s.itemId}
              traits={s.traits ?? null}
              count={s.count}
              active={picked === s.itemId && sameTraits(pickedTraits ?? undefined, s.traits)}
            />
          ))
        )}
      </div>
      {multi ? (
        <div className="home-editor-actions">
          <IconButton icon="group" label={t("home_edit.group")} size={ACTION_SIZE} disabled={saving || free.length < 2} onClick={group} />
          <IconButton icon="ungroup" label={t("home_edit.ungroup")} size={ACTION_SIZE} disabled={saving || markedGroups.length === 0} onClick={ungroup} />
          <span className="home-editor-count">{t("home_edit.marked", { count: marked.length })}</span>
          <button className="btn-primary home-editor-done" disabled={saving || !dirty} onClick={() => void saveAll()}>
            {t("home_edit.save")}
          </button>
        </div>
      ) : (
      <div className="home-editor-actions">
        <IconButton icon="mirror" label={t("home_edit.mirror")} size={ACTION_SIZE} disabled={saving || !chosen || chosen.mode === "part"} onClick={() => reshape({ flip: !chosen!.flip })} />
        <div className="home-layers">
          <IconButton icon="layers" label={t("home_edit.layers")} size={ACTION_SIZE} active={layersOpen} disabled={saving || !ground} onClick={() => setLayersOpen(!layersOpen)} />
          {layersOpen && ground && layout && (
            <div className="home-layers-menu" role="menu">
              {LAYER_OPS.map(({ op, icon }) => (
                <IconButton key={op} icon={icon} label={t(`home_edit.layer_${op}`)} size={28} disabled={saving || layerZ(layout, ground.uid, op) === null} onClick={() => layer(op)} />
              ))}
            </div>
          )}
        </div>
        <IconButton
          icon="light"
          label={t(lamp && isLit(lamp) ? "home_edit.light_off" : "home_edit.light_on")}
          size={ACTION_SIZE}
          active={!!lamp && isLit(lamp)}
          disabled={saving || !lamp}
          onClick={() => lamp && reshape({ lit: !isLit(lamp) })}
        />
        <IconButton icon="trash" label={t("home_edit.remove")} size={ACTION_SIZE} disabled={saving || !selected} onClick={remove} />
        <button className="btn-primary home-editor-done" disabled={saving || !dirty} onClick={() => void saveAll()}>
          {t("home_edit.save")}
        </button>
      </div>
      )}
      {/* окна поверх всей игры, а не внутри панели */}
      <AppPortal>
        {askExit && <ExitAsk onSave={() => void saveAll()} />}
        {book !== null && <PresetBook />}
      </AppPortal>
    </div>
  );
}

function ExitAsk({ onSave }: { onSave: () => void }) {
  const t = useT();
  const saving = useHomeEdit((s) => s.saving);
  const back = () => useHomeEdit.setState({ askExit: false });
  return (
    <div className="modal-backdrop" onClick={back}>
      <ModalFrame onClose={back}>
        <h2>{t("home_edit.ask_title")}</h2>
        <p>{t("home_edit.ask_text")}</p>
        <div className="confirm-actions">
          <button className="btn-danger" disabled={saving} onClick={() => useHomeEdit.getState().discard()}>
            {t("home_edit.ask_discard")}
          </button>
          <button className="btn-primary" disabled={saving} onClick={onSave}>
            {t("home_edit.save")}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}

function SizeSlider({ p }: { p: Placement }) {
  const t = useT();
  const saving = useHomeEdit((s) => s.saving);
  const live = useHomeEdit((s) => s.liveScale);
  const [lo, top] = scaleRange(p.itemId);
  const save = useEditSave();
  const wall = save ? homeDef(currentHomeId(save)).wall_cm : Infinity;
  const hi = p.mode === "hang" ? Math.min(top, hangMaxScale(p, wall, lo)) : top;
  const value = Math.min(hi, live?.uid === p.uid ? live.scale : scaleOf(p));
  const onChange = (raw: number) => {
    const k = Math.abs(raw - 1) <= SCALE_STICK ? 1 : raw;
    useHomeEdit.getState().setLiveScale({ uid: p.uid, scale: Math.min(hi, storedScale(p.itemId, k)) });
  };
  const commit = () => {
    const cur = useHomeEdit.getState().liveScale;
    useHomeEdit.getState().setLiveScale(null);
    if (cur && cur.uid === p.uid && Math.abs(cur.scale - scaleOf(p)) >= 0.005) applyOp({ op: "move", uid: p.uid, target: fitted(p, { scale: cur.scale }, wall) });
  };
  const untouched = p.angle === 0 && scaleOf(p) === 1;
  const reset = () => {
    useHomeEdit.getState().setLiveScale(null);
    applyOp({ op: "move", uid: p.uid, target: fitted(p, { angle: 0, scale: 1 }, wall) });
  };
  return (
    <div className="home-size" role="group" aria-label={t("home_edit.size")}>
      <span className="home-size-value">{Math.round(value * 100)}%</span>
      <input
        type="range"
        className="home-size-range"
        min={lo}
        max={hi}
        step={0.01}
        value={value}
        disabled={saving}
        aria-label={t("home_edit.size")}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={commit}
        onPointerCancel={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <button type="button" className="home-size-reset" aria-label={t("home_edit.reset")} title={t("home_edit.reset")} disabled={saving || untouched} onClick={reset}>
        {/* круговая стрелка «вернуть как было», линиями, а не символом шрифта */}
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12a7 7 0 1 0 2.2-5.1" />
          <path d="M4.5 3.5v4.4h4.4" />
        </svg>
      </button>
    </div>
  );
}

function EdgeLines() {
  const lines = useEdgeLines((s) => s.lines);
  if (lines.length === 0) return null;
  return (
    <svg className="home-edge-lines" aria-hidden="true">
      {lines.map((l, i) => (
        <line key={i} x1={l.x0} y1={l.y0} x2={l.x1} y2={l.y1} />
      ))}
    </svg>
  );
}

function fitted(p: Placement, change: { angle?: number; scale?: number }, wall: number): DecorTarget {
  const target = { ...targetOf(p), ...change };
  return p.mode === "hang" ? { ...target, y: hangClampY(p, p.y, wall, change) } : target;
}

function ModeChips({ p }: { p: Placement }) {
  const t = useT();
  const save = useEditSave();
  const saving = useHomeEdit((s) => s.saving);
  const ring = useHomeEdit((s) => s.ring);
  const item = homeItem(p.itemId);
  if (!save || !ring || !item) return null;
  const modes = MODE_ORDER.filter((m) => placeModes(item).includes(m));
  if (modes.length < 2) return null;
  const homeId = currentHomeId(save);
  const layout = layoutOf(save, homeId);
  const tall = modes.length * (CHIPS.size + 6);
  const right = ring.x + ring.r + CHIPS.gap + CHIPS.size < window.innerWidth - 8;
  const style = {
    left: right ? ring.x + ring.r + CHIPS.gap : ring.x - ring.r - CHIPS.gap - CHIPS.size,
    top: Math.max(8, ring.y - tall / 2),
  };
  const choose = (mode: PlaceMode) => {
    const target = modeTarget(homeId, layout, p, mode);
    if (target) applyOp({ op: "move", uid: p.uid, target });
  };
  return (
    <div className="home-mode-chips" style={style} role="group" aria-label={t("home_edit.modes")}>
      {modes.map((m) => (
        <IconButton
          key={m}
          icon={MODE_ICONS[m]}
          label={t(`home_edit.mode_${m}`)}
          size={CHIPS.size - 6}
          active={p.mode === m}
          disabled={saving || (p.mode !== m && !modeTarget(homeId, layout, p, m))}
          onClick={() => choose(m)}
        />
      ))}
    </div>
  );
}
