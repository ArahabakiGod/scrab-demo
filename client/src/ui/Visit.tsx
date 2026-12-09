import { useEffect, useState } from "react";
import { HOME_PRIVACIES, VISIT, type HomePrivacy } from "@scrab/shared/visit";
import { useGame } from "../state/store";
import { useHomeEdit } from "../state/homeEdit";
import { useVisit } from "../state/visit";
import { EmoteWheel } from "./EmoteWheel";
import { UiIcon } from "./UiIcon";
import type { UiKey } from "../i18n";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { ProfileAvatar } from "./ProfileCard";
import { MerchantPortrait } from "./TradeScreen";
import { hubData } from "@scrab/shared/data";
import { hubNodeName } from "../state/hub";
import { toastOutcome } from "./outcome";
import { useArmed } from "./useArmed";
import { useT } from "./useT";
import { GiftModal } from "./Mail";
import { mailUnlocked } from "@scrab/shared/mail";

const VISIT_AVATAR = 64;

const COUNTDOWN_MS = 250;
const KNOCK_ARM_MS = 500;

function useCountdown(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), COUNTDOWN_MS);
    return () => window.clearInterval(id);
  }, [until]);
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

function npcHomeTitle(merchantId: string): string | null {
  const node = hubData.nodes.find((n) => n.kind === "friend_home" && n.ref === merchantId);
  return node ? hubNodeName(node) : null;
}

export function VisitScreen() {
  const t = useT();
  const guest = useVisit((s) => s.guest);
  const session = useVisit((s) => s.session);
  const knocking = useVisit((s) => s.knocking);
  const connected = useVisit((s) => s.connected);
  const busy = useVisit((s) => s.busy);
  const [emotesOpen, setEmotesOpen] = useState(false);
  const [gifting, setGifting] = useState(false);
  const canMail = useGame((s) => !!s.save && mailUnlocked(s.save));
  const friendUuids = useGame((s) => s.friends?.friends.map((f) => f.uuid).join(",") ?? "");
  const left = useCountdown(knocking?.until ?? null);
  const leave = () => useVisit.getState().leave();
  useBack(true, leave);
  useEffect(() => {
    if (!session) setEmotesOpen(false);
  }, [session]);
  if (!guest) return null;

  const name = guest.host.name ?? t("friends.no_name");
  if (guest.npc)
    return (
      <>
        <div className="visit-top">
          <div className="visit-card hud-scrap">
            <MerchantPortrait id={guest.npc} size={VISIT_AVATAR} />
            <div className="visit-card-body">
              <div className="visit-card-title">
                <b>{npcHomeTitle(guest.npc) ?? name}</b>
              </div>
              <small>{t("visit.npc_welcome")}</small>
            </div>
          </div>
        </div>
        <nav className="bottom-bar ui-panel visit-bar">
          <button className="pack-btn" onClick={leave}>
            {t("visit.leave")}
          </button>
        </nav>
      </>
    );
  const status = session
    ? t(session.peerLost ? "visit.peer_lost" : session.peerAway ? "visit.peer_away" : "visit.together", { name })
    : t(guest.hostState === "offline" ? "visit.state_offline" : guest.hostState === "open" ? "visit.state_open" : "visit.state_busy");
  const canKnock = connected && guest.hostState === "open";

  return (
    <>
      <div className="visit-top">
        <div className="visit-card hud-scrap">
          {guest.host.profile && <ProfileAvatar frame={guest.host.profile.frame} size={VISIT_AVATAR} appearance={guest.host.appearance} />}
          <div className="visit-card-body">
            <div className="visit-card-title">
              <b>{t("visit.home_of", { name })}</b>
              <span>{t("hud.level", { level: guest.host.level })}</span>
            </div>
            <small>{status}</small>
            <small>{t("visit.likes", { count: guest.likes })}</small>
          </div>
        </div>
      </div>
      {emotesOpen && session && <EmoteWheel onClose={() => setEmotesOpen(false)} />}
      {gifting && <GiftModal to={guest.host.uuid} name={name} friend={friendUuids.split(",").includes(guest.host.uuid)} onClose={() => setGifting(false)} />}
      <nav className="bottom-bar ui-panel visit-bar">
        <button className="pack-btn" onClick={leave}>
          {t("visit.leave")}
        </button>
        {canMail && (
          <button className="pack-btn" onClick={() => setGifting(true)}>
            {t("mail.gift")}
          </button>
        )}
        {session ? (
          <button aria-label={t("visit.emotes")} className="pack-btn emote-trigger" onClick={() => setEmotesOpen((o) => !o)}>
            <UiIcon name="emote" size={34} />
          </button>
        ) : knocking ? (
          <button className="pack-btn" onClick={() => useVisit.getState().cancelKnock()}>
            {t("visit.knocking")} {mmss(left)} · {t("visit.cancel")}
          </button>
        ) : (
          <button className="btn-primary" disabled={!canKnock} onClick={() => useVisit.getState().knock()}>
            {t("visit.knock")}
          </button>
        )}
        <button className="pack-btn" disabled={busy || guest.liked} onClick={() => void useVisit.getState().like().then(toastOutcome)}>
          {guest.liked ? t("visit.liked") : t("visit.like")}
        </button>
      </nav>
    </>
  );
}

export function KnockAsk() {
  const t = useT();
  const knock = useVisit((s) => s.knockIn);
  const sortie = useGame((s) => s.sortie !== null);
  const left = useCountdown(knock?.until ?? null);
  const armed = useArmed(KNOCK_ARM_MS);
  const refuse = () => useVisit.getState().answer(false);
  useBack(!!knock, refuse);
  if (!knock || sortie) return null;
  const who = knock.from.name ?? t("friends.no_name");
  return (
    <div className="modal-backdrop" onClick={refuse}>
      <ModalFrame>
        <h2>{t("visit.knock_title")}</h2>
        <p>{t("visit.knock_text", { name: who, level: knock.from.level })}</p>
        <div className="visit-knock-timer" aria-hidden="true">
          <span style={{ width: `${Math.min(100, (left * 1000 * 100) / VISIT.knockTtlMs)}%` }} />
        </div>
        <div className="confirm-actions">
          <button className="btn-primary" disabled={!armed} onClick={() => useVisit.getState().answer(true)}>
            {t("visit.knock_let")}
          </button>
          <button className="pack-btn" onClick={refuse}>
            {t("visit.knock_refuse")}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}

export function HostBanner() {
  const t = useT();
  const session = useVisit((s) => s.session);
  const editing = useHomeEdit((s) => s.editing);
  const [emotesOpen, setEmotesOpen] = useState(false);
  useEffect(() => {
    if (!session) setEmotesOpen(false);
  }, [session]);
  if (!session || session.role !== "host" || editing) return null;
  const name = session.peer.name ?? t("friends.no_name");
  return (
    <>
      {emotesOpen && <EmoteWheel onClose={() => setEmotesOpen(false)} />}
      <div className="visit-host ui-panel">
        <span>{session.peerLost ? t("visit.peer_lost", { name }) : t("visit.host_banner", { name })}</span>
        <button aria-label={t("visit.emotes")} className="pack-btn emote-trigger" onClick={() => setEmotesOpen((o) => !o)}>
          <UiIcon name="emote" size={32} />
        </button>
        <button className="pack-btn" onClick={() => useVisit.getState().endSession()}>
          {t("visit.host_end")}
        </button>
      </div>
    </>
  );
}

export function HomePrivacySection() {
  const t = useT();
  const level = useGame((s) => s.save?.crab.level ?? 0);
  const value = useGame((s) => s.save?.player.homePrivacy ?? "friends");
  if (level < VISIT.unlockLevel) return null;
  return (
    <>
      <h3>{t("settings.home_privacy")}</h3>
      <div className="picker">
        {HOME_PRIVACIES.map((id: HomePrivacy) => (
          <button
            key={id}
            type="button"
            className={value === id ? "picker-option selected" : "picker-option"}
            onClick={() => void useGame.getState().setHomePrivacy(id).then(toastOutcome)}
          >
            <b>{t(`settings.privacy_${id}_title` as UiKey)}</b>
          </button>
        ))}
      </div>
    </>
  );
}
