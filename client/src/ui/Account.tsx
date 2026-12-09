import { useState } from "react";
import type { ConflictChoice, SaveSummary } from "@scrab/shared/api";
import { googleSignInKind } from "../platform/auth";
import { useGame, type SignInOutcome } from "../state/store";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { toast, toastOutcome } from "./outcome";
import { useArmed } from "./useArmed";
import { useT } from "./useT";

const CONFIRM_DELAY_MS = 1000;

function useSignInToast() {
  const t = useT();
  return (r: SignInOutcome) => {
    if (r === "linked") toast(t("account.linked_toast"));
    else if (r === "switched") toast(t("account.switched_toast"));
    else if (r !== "conflict" && r !== "cancelled") toastOutcome(r);
  };
}

export function AccountSection() {
  const t = useT();
  const linked = useGame((s) => s.save?.player.linked.google ?? null);
  const inSortie = useGame((s) => s.sortie !== null);
  const busy = useGame((s) => s.busy);
  const [devName, setDevName] = useState("");
  const done = useSignInToast();
  const dev = googleSignInKind === "dev";

  return (
    <>
      <h3>{t("account.title")}</h3>
      <p>{linked !== null ? t("account.linked") : t("account.guest")}</p>
      {googleSignInKind === "none" ? (
        linked === null && <small>{t("account.unavailable")}</small>
      ) : (
        <>
          {dev && <input value={devName} maxLength={32} placeholder={t("account.dev_name")} onChange={(e) => setDevName(e.target.value)} />}
          <button
            className={linked !== null ? "pack-btn" : "btn-primary"}
            disabled={busy || inSortie || (dev && !devName.trim())}
            onClick={() => void useGame.getState().signInGoogle(devName).then(done)}
          >
            {linked !== null ? t("account.switch") : t("account.sign_in")}
          </button>
          {inSortie && <small>{t("account.after_sortie")}</small>}
        </>
      )}
      <DeleteAccount />
    </>
  );
}

function DeleteAccount() {
  const t = useT();
  const busy = useGame((s) => s.busy);
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button className="pack-btn" disabled={busy} onClick={() => setAsking(true)}>
        {t("account.delete")}
      </button>
    );
  }
  return <DeleteConfirm onCancel={() => setAsking(false)} />;
}

function DeleteConfirm({ onCancel }: { onCancel: () => void }) {
  const t = useT();
  const ready = useArmed(CONFIRM_DELAY_MS);
  const busy = useGame((s) => s.busy);
  const go = () =>
    void useGame
      .getState()
      .deleteAccount()
      .then((r) => (r === "ok" ? toast(t("account.deleted_toast")) : toastOutcome(r)));
  return (
    <>
      <p>{t("account.delete_text")}</p>
      <div className="confirm-actions">
        <button className="btn-primary" disabled={busy} onClick={onCancel}>
          {t("account.delete_cancel")}
        </button>
        <button className={ready ? "btn-danger" : "btn-danger arming"} disabled={!ready || busy} onClick={go}>
          {t("account.delete_go")}
        </button>
      </div>
    </>
  );
}

function SummaryCard({ title, summary, onKeep }: { title: string; summary: SaveSummary; onKeep: () => void }) {
  const t = useT();
  return (
    <section className="account-card">
      <small>{title}</small>
      <b>{summary.name ?? t("friends.no_name")}</b>
      <small>{t("account.summary", { level: summary.level, items: summary.items, discovered: summary.discovered })}</small>
      <button className="btn-primary" onClick={onKeep}>
        {t("account.keep")}
      </button>
    </section>
  );
}

function ConfirmChoice({ choice, keep, lose, onBack }: { choice: ConflictChoice; keep: SaveSummary; lose: SaveSummary; onBack: () => void }) {
  const t = useT();
  const ready = useArmed(CONFIRM_DELAY_MS);
  const busy = useGame((s) => s.busy);
  const done = useSignInToast();
  const name = keep.name ?? t("friends.no_name");
  const lost = lose.name ?? t("friends.no_name");
  return (
    <>
      <p>{t(choice === "account" ? "account.confirm_account" : "account.confirm_device", { name, lost })}</p>
      <div className="confirm-actions">
        <button className="btn-primary" onClick={onBack}>
          {t("account.back")}
        </button>
        <button
          className={ready ? "btn-danger" : "btn-danger arming"}
          disabled={!ready || busy}
          onClick={() => void useGame.getState().resolveAccountConflict(choice).then(done)}
        >
          {t("account.confirm_go", { name })}
        </button>
      </div>
    </>
  );
}

export function AccountConflict() {
  const t = useT();
  const conflict = useGame((s) => s.accountConflict);
  const [choice, setChoice] = useState<ConflictChoice | null>(null);
  const close = () => useGame.getState().dismissAccountConflict();
  useBack(conflict !== null, () => (choice ? setChoice(null) : close()));
  if (!conflict) return null;

  return (
    <div className="modal-backdrop">
      <ModalFrame onClose={close} label={t("account.conflict_title")}>
        <h2>{t("account.conflict_title")}</h2>
        {choice ? (
          <ConfirmChoice
            choice={choice}
            keep={choice === "account" ? conflict.account : conflict.device}
            lose={choice === "account" ? conflict.device : conflict.account}
            onBack={() => setChoice(null)}
          />
        ) : (
          <>
            <p>{t("account.conflict_text")}</p>
            <SummaryCard title={t("account.here")} summary={conflict.device} onKeep={() => setChoice("device")} />
            <SummaryCard title={t("account.in_account")} summary={conflict.account} onKeep={() => setChoice("account")} />
          </>
        )}
      </ModalFrame>
    </div>
  );
}
