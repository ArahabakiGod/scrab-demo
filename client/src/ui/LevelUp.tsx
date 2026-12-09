import { levelReward } from "@scrab/shared/crab";
import { perkPointsEarned } from "@scrab/shared/progress";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { RewardRow } from "./CrabScreen";
import { LevelCoral } from "./LevelCoral";
import { ModalFrame } from "./ModalFrame";
import { useT } from "./useT";

export function LevelUpModal({ levelUp }: { levelUp: { from: number; to: number } }) {
  const t = useT();
  const close = () => useGame.getState().setLevelUp(null);
  useBack(true, close);
  const levels = Array.from({ length: levelUp.to - levelUp.from }, (_, i) => levelUp.from + 1 + i);
  const points = perkPointsEarned(levelUp.to) - perkPointsEarned(levelUp.from);

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="crab-screen levelup">
        <h2 className="levelup-title">{t("crab_ui.levelup_title")}</h2>
        <div className="levelup-level">
          <LevelCoral level={levelUp.to} size="big" label={t("crab_ui.level", { level: levelUp.to })} />
        </div>
        {levels.length > 1 && <small className="levelup-range">{t("crab_ui.levelup_levels", { from: levelUp.from, to: levelUp.to })}</small>}
        <ul className="crab-reward-list">
          {levels.map((level) => (
            <RewardRow key={level} reward={levelReward(level)} reached={false} next={false} />
          ))}
        </ul>
        <small className="levelup-gift">{t("crab_ui.levelup_gift")}</small>
        {points > 0 && <p className="levelup-points">{t("progress.levelup_points", { count: points })}</p>}
        <div className="confirm-actions">
          <button className="btn-primary" onClick={close}>
            {t("crab_ui.levelup_ok")}
          </button>
          {points > 0 && (
            <button
              className="btn-primary"
              onClick={() => {
                close();
                useGame.getState().setProgressOpen("perks");
              }}
            >
              {t("progress.open")}
            </button>
          )}
        </div>
      </ModalFrame>
    </div>
  );
}
