import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { useArmed } from "./useArmed";
import { toastOutcome } from "./outcome";
import { useT } from "./useT";

export function RevisitModal() {
  const t = useT();
  const zone = useGame((s) => s.revisitSite);
  const busy = useGame((s) => s.busy);
  const armed = useArmed(350);
  useBack(zone !== null, () => void useGame.getState().confirmRevisit(false));
  if (!zone) return null;

  const answer = async (go: boolean) => {
    const r = await useGame.getState().confirmRevisit(go);
    if (r) toastOutcome(r);
  };

  return (
    <div className="modal-backdrop" onClick={() => armed && void answer(false)}>
      <ModalFrame onClose={() => void answer(false)}>
        <h2>{t("revisit.title")}</h2>
        <p>{t("revisit.text")}</p>
        <div className="confirm-actions">
          <button className="btn-primary" disabled={busy} onClick={() => void answer(true)}>
            {t("revisit.go")}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}
