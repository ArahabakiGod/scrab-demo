import { useEffect, useState, type FormEvent } from "react";
import type { FriendEntry } from "@scrab/shared/api";
import { socialData } from "@scrab/shared/data";
import { formatFriendCode, normalizeFriendCode } from "@scrab/shared/friend-code";
import type { FriendAction } from "../net/api";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useVisit } from "../state/visit";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { ProfileAvatar } from "./ProfileCard";
import { toast, toastOutcome } from "./outcome";
import { useT } from "./useT";
import { GiftModal, SocialSection } from "./Mail";

const { unlock_level: UNLOCK, max_friends: MAX_FRIENDS } = socialData.friends;

const FRIEND_AVATAR = 72;

function FriendRow({ entry, children }: { entry: FriendEntry; children: React.ReactNode }) {
  const t = useT();
  return (
    <li className="friend-row">
      {entry.profile && <ProfileAvatar frame={entry.profile.frame} size={FRIEND_AVATAR} appearance={entry.appearance} />}
      <div className="friend-who">
        <b>{entry.name ?? t("friends.no_name")}</b>
        {entry.profile && <span className="friend-title">{t(ck.profile(entry.profile.title))}</span>}
        <small>
          {t("hud.level", { level: entry.level })}
          {entry.online && <span className="friend-online"> · {t("friends.online")}</span>}
          {entry.visitable === false && <span> · {t("friends.home_closed")}</span>}
        </small>
      </div>
      <div className="friend-actions">{children}</div>
    </li>
  );
}

export function FriendsModal() {
  const t = useT();
  const close = () => useGame.getState().setFriendsOpen(false);
  useBack(true, close);
  const data = useGame((s) => s.friends);
  const busy = useGame((s) => s.friendsBusy);
  const visiting = useVisit((s) => s.busy);
  const [code, setCode] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [gifting, setGifting] = useState<FriendEntry | null>(null);
  const valid = normalizeFriendCode(code) !== null;

  useEffect(() => {
    void useGame.getState().loadFriends().then(toastOutcome);
  }, []);

  const act = (action: FriendAction, uuid: string) => {
    setRemoving(null);
    void useGame.getState().friendAction(action, uuid).then(toastOutcome);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    void useGame.getState().sendFriendRequest(code).then((r) => {
      if (r === "accepted") toast(t("friends.accepted"));
      else if (r === "ok") toast(t("friends.sent"));
      else return toastOutcome(r);
      setCode("");
    });
  };

  const copy = (value: string) => {
    void navigator.clipboard?.writeText(value).then(() => toast(t("friends.copied")), () => undefined);
  };

  if (gifting) return <GiftModal to={gifting.uuid} name={gifting.name ?? t("friends.no_name")} friend onClose={() => setGifting(null)} />;

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="friends-modal">
        <h2>{t("friends.title")}</h2>
        {!data ? (
          <p>{t("friends.loading")}</p>
        ) : !data.unlocked ? (
          <p className="friends-empty">{t("friends.locked", { level: UNLOCK })}</p>
        ) : (
          <>
            <SocialSection />

            <section className="friend-code">
              <small>{t("friends.my_code")}</small>
              <div className="friend-code-row">
                <b className="friend-code-value">{formatFriendCode(data.friendCode)}</b>
                <button type="button" className="pack-btn" onClick={() => copy(formatFriendCode(data.friendCode))}>
                  {t("friends.copy")}
                </button>
              </div>
            </section>

            <form className="friend-add" onSubmit={submit}>
              <label className="friend-add-label" htmlFor="friend-code-input">{t("friends.code_label")}</label>
              <input
                id="friend-code-input"
                value={code}
                maxLength={12}
                placeholder={t("friends.code_placeholder")}
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => setCode(e.target.value)}
              />
              <button type="submit" className="btn-primary" disabled={!valid || busy}>
                {t("friends.send")}
              </button>
            </form>

            {data.incoming.length > 0 && (
              <section>
                <h3>{t("friends.incoming")}</h3>
                <ul className="friend-list">
                  {data.incoming.map((f) => (
                    <FriendRow key={f.uuid} entry={f}>
                      <button className="pack-btn primary" disabled={busy} onClick={() => act("accept", f.uuid)}>
                        {t("friends.accept")}
                      </button>
                      <button className="pack-btn" disabled={busy} onClick={() => act("decline", f.uuid)}>
                        {t("friends.decline")}
                      </button>
                    </FriendRow>
                  ))}
                </ul>
              </section>
            )}

            {data.outgoing.length > 0 && (
              <section>
                <h3>{t("friends.outgoing")}</h3>
                <ul className="friend-list">
                  {data.outgoing.map((f) => (
                    <FriendRow key={f.uuid} entry={f}>
                      <button className="pack-btn" disabled={busy} onClick={() => act("cancel", f.uuid)}>
                        {t("friends.cancel")}
                      </button>
                    </FriendRow>
                  ))}
                </ul>
              </section>
            )}

            <section>
              <h3>{t("friends.list", { count: data.friends.length, max: MAX_FRIENDS })}</h3>
              {data.friends.length === 0 ? (
                <p className="friends-empty">{t("friends.empty")}</p>
              ) : (
                <ul className="friend-list">
                  {data.friends.map((f) => (
                    <FriendRow key={f.uuid} entry={f}>
                      <button
                        className="pack-btn primary"
                        disabled={!f.visitable || visiting}
                        onClick={() => void useVisit.getState().enter(f.uuid).then(toastOutcome)}
                      >
                        {t("friends.visit")}
                      </button>
                      <button className="pack-btn" onClick={() => setGifting(f)}>
                        {t("mail.gift")}
                      </button>
                      {removing === f.uuid ? (
                        <button className="btn-danger friend-remove" disabled={busy} onClick={() => act("remove", f.uuid)}>
                          {t("friends.remove_confirm")}
                        </button>
                      ) : (
                        <button className="pack-btn" disabled={busy} onClick={() => setRemoving(f.uuid)}>
                          {t("friends.remove")}
                        </button>
                      )}
                    </FriendRow>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </ModalFrame>
    </div>
  );
}
