import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ShopGrant } from "@scrab/shared/data";
import { rouletteAdsLeft, rouletteFreeLeft, rouletteSlots, rouletteTaken } from "@scrab/shared/daily";
import { bought } from "../game/uiSfx";
import { spinRouletteFree, useDaily } from "../state/daily";
import { useGame } from "../state/store";
import { AdMark } from "./AdMark";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { toastOutcome } from "./outcome";
import { amountText, GrantView, grantParts, PartArt } from "./ShopScreen";
import { useT } from "./useT";

const SPIN = { turns: 4, ms: 2600 };
const ART = 34;
const ART_RADIUS = 0.64;
const WHEEL_COLORS = ["#f6d58b", "#f3b49a", "#a9d8cf", "#f6d58b", "#f3b49a", "#a9d8cf", "#e6dff0"];

const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function Roulette() {
  const t = useT();
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const busy = useGame((s) => s.busy);
  const [spinning, setSpinning] = useState(false);
  const close = () => !spinning && useDaily.getState().setRoulette(false);
  useBack(true, close);
  const [turn, setTurn] = useState(0);
  const [got, setGot] = useState<ShopGrant | null>(null);
  const [hideTaken, setHideTaken] = useState<number | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!save) return null;
  const slots = rouletteSlots();
  const sector = 360 / slots.length;
  const taken = rouletteTaken(save, now).filter((i) => i !== hideTaken);
  const free = rouletteFreeLeft(save, now);
  const adsLeft = rouletteAdsLeft(save, now);

  const land = (slot: number, grant: ShopGrant) => {
    const center = (slot + 0.5) * sector;
    const target = ((-center - turn) % 360 + 360) % 360;
    const quick = reducedMotion();
    setHideTaken(slot);
    setGot(null);
    setSpinning(true);
    setTurn(turn + (quick ? 0 : SPIN.turns * 360) + target);
    timer.current = window.setTimeout(() => {
      setSpinning(false);
      setHideTaken(null);
      setGot(grant);
      bought();
    }, quick ? 0 : SPIN.ms);
  };

  const spin = async () => {
    if (free) {
      const r = await spinRouletteFree();
      if (typeof r === "string") return toastOutcome(r);
      land(r.slot, r.grant);
      return;
    }
    const r = await useGame.getState().watchAd("roulette");
    if (r === "cancelled") return;
    if (typeof r === "string") return toastOutcome(r);
    if (r.roulette_slot === undefined) return;
    const { roulette_slot: slot, ...grant } = r;
    land(slot, grant);
  };

  const stops = slots.map((_, i) => `${WHEEL_COLORS[i % WHEEL_COLORS.length]} ${i * sector}deg ${(i + 1) * sector}deg`).join(", ");
  const wheel = { background: `conic-gradient(${stops})`, ["--turn" as string]: `${turn}deg`, ["--spin-ms" as string]: `${SPIN.ms}ms` } as CSSProperties;

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="roulette">
        <h2>{t("roulette_ui.title")}</h2>
        <div className="roulette-stage">
          <span className="roulette-pointer" aria-hidden />
          <div className={spinning ? "roulette-wheel spinning" : "roulette-wheel"} style={wheel}>
            {slots.map((s, i) => {
              const part = grantParts(s.grant)[0]!;
              const a = ((i + 0.5) * sector * Math.PI) / 180;
              const pos = {
                left: `${50 + 50 * ART_RADIUS * Math.sin(a)}%`,
                top: `${50 - 50 * ART_RADIUS * Math.cos(a)}%`,
              } as CSSProperties;
              return (
                <span key={i} className={taken.includes(i) ? "roulette-prize taken" : "roulette-prize"} style={pos}>
                  <PartArt part={part} size={ART} />
                  <b>{amountText(part)}</b>
                </span>
              );
            })}
          </div>
        </div>
        {/* место под итог занято заранее: иначе после вращения окно вырастает и колесо прыгает вверх */}
        <div className="roulette-result" role="status">
          {got && (
            <div className="roulette-got">
              <b>{t("roulette_ui.got")}</b>
              <GrantView grant={got} wide pile={1} />
            </div>
          )}
        </div>
        {free ? (
          <button type="button" className="btn-primary" disabled={busy || spinning} onClick={() => void spin()}>
            {t("roulette_ui.spin_free")}
          </button>
        ) : adsLeft > 0 ? (
          <button type="button" className="btn-primary roulette-ad" disabled={busy || spinning} onClick={() => void spin()}>
            <AdMark size={18} />
            {t("roulette_ui.spin_ad", { count: adsLeft })}
          </button>
        ) : (
          <small className="roulette-hint">{t("roulette_ui.empty")}</small>
        )}
      </ModalFrame>
    </div>
  );
}
