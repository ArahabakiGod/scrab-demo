import { useEffect, type CSSProperties } from "react";
import { EMOTES, useVisit } from "../state/visit";
import type { UiKey } from "../i18n";
import { useBack } from "./backStack";
import { useCrabAnchor } from "./crabAnchor";
import { useLayout } from "./layout";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const WHEEL = { size: 300, radius: 104, above: 170, edge: 8, minY: 230 };

export function EmoteWheel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { x, y } = useCrabAnchor();
  const app = useLayout((s) => s.app);
  useBack(true, onClose);
  useEffect(() => {
    useCrabAnchor.setState({ active: true });
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", escape);
    return () => { useCrabAnchor.setState({ active: false }); window.removeEventListener("keydown", escape); };
  }, [onClose]);
  const margin = WHEEL.size / 2 + WHEEL.edge;
  const centerX = Math.max(margin, Math.min(window.innerWidth - margin, x || app.w / 2));
  const centerY = Math.max(WHEEL.minY, Math.min(window.innerHeight - margin - 80, (y || app.h * .7) - WHEEL.above));
  return <div className="emote-wheel-backdrop" onPointerDown={(e) => e.stopPropagation()} onClick={onClose}>
    <div className="emote-wheel" role="dialog" aria-label={t("visit.emotes")} style={{ left: centerX, top: centerY, width: WHEEL.size, height: WHEEL.size }} onClick={(e) => e.stopPropagation()}>
      {EMOTES.map((id, i) => {
        const angle = -Math.PI / 2 + i * Math.PI * 2 / EMOTES.length;
        return <button type="button" key={id} className="pack-btn emote-choice" style={{ "--emote-x": `${Math.cos(angle) * WHEEL.radius}px`, "--emote-y": `${Math.sin(angle) * WHEEL.radius}px` } as CSSProperties}
          onClick={() => { useVisit.getState().emote(id); onClose(); }}>{t(`visit.emote_${id}` as UiKey)}</button>;
      })}
      <button type="button" className="emote-wheel-center" aria-label={t("common.close")} onClick={onClose}><UiIcon name="emote" size={48} /></button>
    </div>
  </div>;
}
