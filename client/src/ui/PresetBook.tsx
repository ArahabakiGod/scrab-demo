import { useEffect, useState, type CSSProperties } from "react";
import { getItem, type HomePresetDef } from "@scrab/shared/data";
import { homePreset, homePresets, presetMissing, presetNeeds } from "@scrab/shared/homePresets";
import { artUrl, ART_FOLDER } from "../game/artUrl";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useHomeEdit } from "../state/homeEdit";
import { useBack } from "./backStack";
import { hasItemSprite, ItemSprite } from "./ItemSprite";
import { ModalFrame } from "./ModalFrame";
import { useT } from "./useT";

const PREVIEW = { tilt: 0.5, pad: 0.08, wall: "#d8b583", floor: "#f0d9a8", line: "#b98f5a" };
const SURFACE_TOP = 0.08;

interface Box {
  id: string;
  mode: string;
  x: number;
  y: number;
  w: number;
  h: number;
  ox: number;
  oy: number;
  angle: number;
  flip: boolean;
  depth: number;
}

const aspects = new Map<string, number>();

function useAspects(preset: HomePresetDef, style: string): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    for (const it of preset.items) {
      if (aspects.has(it.item) || !hasItemSprite(style, it.item)) continue;
      const img = new Image();
      img.onload = () => {
        aspects.set(it.item, img.naturalHeight / Math.max(1, img.naturalWidth));
        if (alive) setTick((n) => n + 1);
      };
      img.src = artUrl(style, `item_${it.item}`);
    }
    return () => {
      alive = false;
    };
  }, [preset, style]);
  return tick;
}

function boxes(preset: HomePresetDef): Box[] {
  const out: Box[] = [];
  const anchors: { x: number; y: number; top: number }[] = [];
  preset.items.forEach((it) => {
    const c = getItem(it.item).cm * (it.scale ?? 1);
    const a = aspects.get(it.item) ?? 1;
    const iw = a > 1 ? c / a : c;
    const ih = a > 1 ? c : c * a;
    let ax: number;
    let ay: number;
    let depth: number;
    if (it.on === "wall") {
      ax = it.x;
      ay = -it.y;
      depth = 0;
    } else if (it.on === "floor") {
      ax = it.x;
      ay = it.y * PREVIEW.tilt;
      depth = 1000 + it.y;
    } else {
      const host = anchors[it.on]!;
      ax = host.x + it.x;
      ay = host.top + it.y * PREVIEW.tilt;
      depth = out[it.on]!.depth + 0.5;
    }
    const lay = it.mode === "lay";
    const hang = it.mode === "hang";
    const h = lay ? ih * PREVIEW.tilt : ih;
    const y = hang ? ay : lay ? ay - h / 2 : ay - ih;
    anchors.push({ x: ax, y: ay, top: ay - ih * (1 - (getItem(it.item).surface_y ?? SURFACE_TOP)) });
    out.push({
      id: it.item, mode: it.mode, x: ax - iw / 2, y, w: iw, h, ox: 0.5, oy: hang ? 0 : lay ? 0.5 : 1,
      angle: it.angle ?? 0, flip: it.flip ?? false, depth,
    });
  });
  return out;
}

export function PresetPreview({ preset, width }: { preset: HomePresetDef; width: number }) {
  const style = ART_FOLDER;
  useAspects(preset, style);
  const list = boxes(preset);
  const x0 = Math.min(...list.map((b) => b.x));
  const x1 = Math.max(...list.map((b) => b.x + b.w));
  const y0 = Math.min(...list.map((b) => b.y), -4);
  const y1 = Math.max(...list.map((b) => b.y + b.h), 4);
  const pad = Math.max(x1 - x0, y1 - y0) * PREVIEW.pad;
  const k = width / (x1 - x0 + pad * 2);
  const height = Math.round((y1 - y0 + pad * 2) * k);
  const floorAt = (pad - y0) * k;
  const px = (v: number) => (v - x0 + pad) * k;
  const py = (v: number) => (v - y0 + pad) * k;
  return (
    <div
      className="preset-preview"
      style={{ width, height, background: `linear-gradient(${PREVIEW.wall} ${floorAt}px, ${PREVIEW.line} ${floorAt}px, ${PREVIEW.floor} ${floorAt + 2}px)` }}
      aria-hidden="true"
    >
      {[...list].sort((a, b) => a.depth - b.depth).map((b, i) => {
        const css: CSSProperties = {
          left: px(b.x),
          top: py(b.y),
          width: b.w * k,
          height: b.h * k,
          objectPosition: b.mode === "hang" ? "center top" : b.mode === "lay" ? "center" : "center bottom",
          transformOrigin: `${b.ox * 100}% ${b.oy * 100}%`,
          transform: `rotate(${b.angle}deg)${b.flip ? " scaleX(-1)" : ""}`,
        };
        return hasItemSprite(style, b.id) ? <img key={i} src={artUrl(style, `item_${b.id}`)} style={css} alt="" /> : <span key={i} className="preset-preview-stub" style={css} />;
      })}
    </div>
  );
}

export function PresetBook() {
  const t = useT();
  const page = useHomeEdit((s) => s.presetBook);
  const save = useHomeEdit((s) => s.draft) ?? useGame.getState().save;
  const close = () => useHomeEdit.setState({ presetBook: null });
  const back = () => useHomeEdit.setState({ presetBook: page ? "" : null });
  useBack(page !== null, back);
  if (page === null || !save) return null;
  const preset = page ? homePreset(page) : null;

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="preset-book">
        {!preset ? (
          <>
            <h2 className="j-hand">{t("presets_ui.title")}</h2>
            <p className="preset-book-lead">{t("presets_ui.lead")}</p>
            <div className="preset-grid">
              {homePresets().map((p) => {
                const ready = presetMissing(save, p).length === 0;
                return (
                  <button key={p.id} className={ready ? "preset-card ready" : "preset-card"} onClick={() => useHomeEdit.setState({ presetBook: p.id })}>
                    <PresetPreview preset={p} width={136} />
                    <span className="preset-card-name">{t(ck.preset(p.id, "name"))}</span>
                  </button>
                );
              })}
            </div>
          </>
        ) : (
          <PresetPage preset={preset} />
        )}
      </ModalFrame>
    </div>
  );
}

function PresetPage({ preset }: { preset: HomePresetDef }) {
  const t = useT();
  const save = useHomeEdit((s) => s.draft) ?? useGame.getState().save;
  if (!save) return null;
  const missing = presetMissing(save, preset);
  const have = (itemId: string) => save.storage.filter((s) => s.itemId === itemId).reduce((n, s) => n + s.count, 0);
  const place = () => useHomeEdit.setState({ presetBook: null, placingPreset: preset.id, selected: null, picked: null, multi: false, marked: [] });
  return (
    <div className="preset-page">
      <button className="preset-back" onClick={() => useHomeEdit.setState({ presetBook: "" })}>
        {t("presets_ui.back")}
      </button>
      <h2 className="j-hand">{t(ck.preset(preset.id, "name"))}</h2>
      <PresetPreview preset={preset} width={280} />
      <p>{t(ck.preset(preset.id, "desc"))}</p>
      <h3>{t("presets_ui.needs")}</h3>
      <ul className="preset-needs">
        {presetNeeds(preset).map(({ itemId, count }) => {
          const n = have(itemId);
          return (
            <li key={itemId} className={n >= count ? "ok" : "lack"}>
              <ItemSprite itemId={itemId} size={36} />
              <span className="preset-need-name">{t(ck.item(itemId, "name"))}</span>
              <span className="preset-need-count">{t("presets_ui.have_need", { have: n, need: count })}</span>
            </li>
          );
        })}
      </ul>
      <button className="btn-primary" disabled={missing.length > 0} onClick={place}>
        {t("presets_ui.place")}
      </button>
      {missing.length > 0 && <p className="preset-missing">{t("presets_ui.missing")}</p>}
    </div>
  );
}
