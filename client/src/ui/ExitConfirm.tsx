import { quitGame } from "../game/lifecycle";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { useT } from "./useT";

export function ExitConfirm() {
  const t = useT();
  const hasSortie = useGame((s) => s.sortie !== null);
  const close = () => useGame.getState().setExitAsk(false);
  useBack(true, close);

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} role="alertdialog" label={t("exit.title")}>
        <h2>{t("exit.title")}</h2>
        <p>{hasSortie ? t("exit.text_sortie") : t("exit.text")}</p>
        <div className="confirm-actions">
          <button
            className="btn-danger"
            onClick={() => {
              close();
              void quitGame();
            }}
          >
            {t("exit.close")}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}
