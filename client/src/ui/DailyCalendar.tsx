import { useEffect, useState } from "react";
import { gameDayKey } from "@scrab/shared/clock";
import type { ShopGrant } from "@scrab/shared/data";
import { calendarAfter, calendarSize, calendarSlots, calendarView, canClaimDaily } from "@scrab/shared/daily";
import { isTutorialActive } from "@scrab/shared/tutorial";
import { bought } from "../game/uiSfx";
import { claimDaily, useDaily } from "../state/daily";
import { useArrival } from "../state/arrival";
import { useHomeEdit } from "../state/homeEdit";
import { usePhotoMode } from "../state/photoMode";
import { useGame } from "../state/store";
import { useVisit } from "../state/visit";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { toastOutcome } from "./outcome";
import { GrantView, grantParts, PartArt } from "./ShopScreen";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const SLOT_ART = 26;

interface Got {
  slot: number;
  grant: ShopGrant;
  mail: boolean;
}

function SlotArt({ index }: { index: number }) {
  const def = calendarSlots()[index]!;
  if (def.season_box) return <UiIcon name="gift" size={SLOT_ART + 4} />;
  const parts = grantParts(def);
  if (!parts[0]) return null;
  return (
    <>
      <PartArt part={parts[0]} size={SLOT_ART} />
      {parts.length > 1 && <span className="daily-more">+{parts.length - 1}</span>}
    </>
  );
}

export function DailyCalendar() {
  const t = useT();
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const busy = useGame((s) => s.busy);
  const close = () => useDaily.getState().closeCalendar();
  useBack(true, close);
  const [got, setGot] = useState<Got | null>(null);
  if (!save) return null;
  const view = calendarView(save, now);
  const size = calendarSize();
  const ready = !view.claimedToday;
  const today = ready ? (view.opened < size ? view.opened + 1 : 0) : view.opened;

  const take = async () => {
    const r = await claimDaily();
    if (typeof r === "string") return toastOutcome(r);
    bought();
    setGot({ slot: r.slot, grant: r.grant, mail: r.mailId !== null });
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="daily-calendar">
        <h2>{t("daily_ui.title")}</h2>
        <ol className="daily-grid">
          {Array.from({ length: size }, (_, i) => {
            const n = i + 1;
            const opened = n <= view.opened;
            const isToday = ready && n === today;
            const cls = `daily-slot${opened ? " opened" : ""}${isToday ? " today" : ""}${calendarSlots()[i]!.season_box ? " box" : ""}`;
            return (
              <li key={n} className={cls}>
                <button type="button" disabled={!isToday || busy} onClick={() => void take()} aria-label={t("daily_ui.slot", { n })}>
                  <span className="daily-num">{n}</span>
                  <SlotArt index={i} />
                  {opened && <span className="daily-stamp" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ol>
        <div className="daily-after">
          <span>{t("daily_ui.after", { count: size })}</span>
          <GrantView grant={calendarAfter()} wide pile={1} />
        </div>
        {ready && today === 0 && (
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void take()}>
            {t("daily_ui.take")}
          </button>
        )}
        {got && (
          <div className="daily-got" role="status">
            <b>{got.slot > 0 ? t("daily_ui.got_slot", { n: got.slot }) : t("daily_ui.got_after")}</b>
            {grantParts(got.grant).length > 0 && <GrantView grant={got.grant} wide pile={1} />}
            {got.mail && <small>{t("daily_ui.got_mail")}</small>}
          </div>
        )}
      </ModalFrame>
    </div>
  );
}

export function DailyAutoOpen() {
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const screen = useGame((s) => s.screen);
  const blocked = useGame(
    (s) =>
      s.save === null || s.save.crab.name === null || s.settings.controls === null || s.sortie !== null || s.levelUp !== null || s.settingsOpen
      || s.journalOpen || s.crabOpen || s.tradeOpen || s.workshopOpen || s.shopSection !== null || s.friendsOpen || s.progressTab !== null || s.lastSortieOpen,
  );
  const arriving = useArrival((s) => s.playing);
  const editing = useHomeEdit((s) => s.editing);
  const shooting = usePhotoMode((s) => s.active);
  const guesting = useVisit((s) => s.guest !== null);
  const autoShown = useDaily((s) => s.autoShown);
  const anyOpen = useDaily((s) => s.calendar || s.mail || s.roulette);
  useEffect(() => {
    if (!save || screen !== "home" || blocked || arriving || editing || shooting || guesting || anyOpen) return;
    if (isTutorialActive(save) || !canClaimDaily(save, now)) return;
    const day = gameDayKey(now, save.timezone.id);
    if (autoShown === day) return;
    useDaily.getState().markAutoShown(day);
    useDaily.getState().openCalendar();
  }, [save, now, screen, blocked, arriving, editing, shooting, guesting, anyOpen, autoShown]);
  return null;
}
