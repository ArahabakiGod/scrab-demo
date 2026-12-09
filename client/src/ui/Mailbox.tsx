import { useState } from "react";
import { boxChoices, mailboxOf, type MailEntry } from "@scrab/shared/mail";
import { FriendGifts } from "./Mail";
import { bought } from "../game/uiSfx";
import { ck } from "../i18n";
import { claimMail, useDaily } from "../state/daily";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { ItemSprite } from "./ItemSprite";
import { ModalFrame } from "./ModalFrame";
import { toast, toastOutcome } from "./outcome";
import { GrantView } from "./ShopScreen";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const PICK_ART = 64;

const SEASON_KEYS = { winter: "mail_ui.season_winter", spring: "mail_ui.season_spring", summer: "mail_ui.season_summer", autumn: "mail_ui.season_autumn" } as const;

export function seasonName(t: ReturnType<typeof useT>, season: string): string {
  const [year, id] = season.split("_");
  const key = SEASON_KEYS[id as keyof typeof SEASON_KEYS];
  return t("mail_ui.season", { season: key ? t(key) : (id ?? ""), year: year ?? "" });
}

function BoxPicker({ entry, onDone }: { entry: MailEntry; onDone: () => void }) {
  const t = useT();
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  const [pick, setPick] = useState<string | null>(null);
  if (!save || !entry.box) return null;
  const choices = boxChoices(save, entry.box);
  const take = async () => {
    const r = await claimMail(entry.id, choices.length > 0 ? (pick ?? undefined) : undefined);
    if (typeof r === "string") return toastOutcome(r);
    bought();
    const got = Object.keys(r.grant.items ?? {})[0];
    toast(got ? t("mail_ui.box_got", { name: t(ck.item(got, "name")) }) : t("mail_ui.box_empty_got"));
    onDone();
  };
  return (
    <div className="mail-box-pick">
      <b>{seasonName(t, entry.box.season)}</b>
      {choices.length === 0 ? (
        <small>{t("mail_ui.box_empty")}</small>
      ) : (
        <>
          <div className="mail-box-options" role="radiogroup">
            {entry.box.options.map((id) => {
              const taken = !choices.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={pick === id}
                  className={`mail-box-option${pick === id ? " on" : ""}${taken ? " taken" : ""}`}
                  disabled={taken}
                  onClick={() => setPick(id)}
                >
                  <ItemSprite itemId={id} size={PICK_ART} />
                  <span>{t(ck.item(id, "name"))}</span>
                  {taken && <small>{t("mail_ui.box_taken")}</small>}
                </button>
              );
            })}
          </div>
        </>
      )}
      <button type="button" className="btn-primary" disabled={busy || (choices.length > 0 && !pick)} onClick={() => void take()}>
        {t("mail_ui.box_take")}
      </button>
    </div>
  );
}

export function Mailbox() {
  const t = useT();
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  const close = () => useDaily.getState().setMail(false);
  useBack(true, close);
  const [tab, setTab] = useState<"world" | "friends">(() => {
    const s = useGame.getState().save;
    return s && s.mail.world.length === 0 && mailboxOf(s).length > 0 ? "friends" : "world";
  });
  const [opening, setOpening] = useState<string | null>(null);
  if (!save) return null;
  const world = save.mail.world;
  const gifts = mailboxOf(save).length;
  const plain = world.filter((m) => !m.box);
  const box = opening ? world.find((m) => m.id === opening) : undefined;

  const take = async (id?: string) => {
    const r = await claimMail(id);
    if (typeof r === "string") return toastOutcome(r);
    bought();
    toast(t("mail_ui.taken"));
  };

  const from = (m: MailEntry) => (m.box ? t("mail_ui.from_box") : m.from === "calendar" && m.slot ? t("mail_ui.from_calendar", { n: m.slot }) : t("mail_ui.from_system"));

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="mailbox">
        <h2>{t("mail_ui.title")}</h2>
        <div className="mail-tabs" role="tablist">
          {(["world", "friends"] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "toggle-btn on" : "toggle-btn"} onClick={() => setTab(id)}>
              {t(`mail_ui.tab_${id}`)}
              {id === "world" && world.length > 0 && <span className="mail-count">{world.length}</span>}
              {id === "friends" && gifts > 0 && <span className="mail-count">{gifts}</span>}
            </button>
          ))}
        </div>
        {tab === "friends" ? (
          <FriendGifts />
        ) : box ? (
          <BoxPicker entry={box} onDone={() => setOpening(null)} />
        ) : world.length === 0 ? (
          <p className="mail-empty">{t("mail_ui.empty")}</p>
        ) : (
          <>
            <ul className="mail-list">
              {world.map((m) => (
                <li key={m.id} className={m.box ? "mail-entry box" : "mail-entry"}>
                  <span className="mail-from">
                    {m.box && <UiIcon name="gift" size={28} />}
                    {from(m)}
                  </span>
                  {m.items && <GrantView grant={{ items: m.items }} wide pile={1} />}
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => (m.box ? setOpening(m.id) : void take(m.id))}>
                    {m.box ? t("mail_ui.open_box") : t("mail_ui.take")}
                  </button>
                </li>
              ))}
            </ul>
            {plain.length > 1 && (
              <button type="button" className="btn-primary mail-all" disabled={busy} onClick={() => void take()}>
                {t("mail_ui.take_all")}
              </button>
            )}
          </>
        )}
      </ModalFrame>
    </div>
  );
}
