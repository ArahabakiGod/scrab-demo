import { useState } from "react";
import { getItem, itemsData, postcardData, socialData } from "@scrab/shared/data";
import { freeCount } from "@scrab/shared/inventory";
import { giftableItem, mailboxCapacity, mailboxOf, mailUnlocked, sendsLeft, type MailGift } from "@scrab/shared/mail";
import { socialPoints, socialRewards, socialRewardsDue } from "@scrab/shared/social-points";
import { rewardText } from "./Journal";
import { EventBus, GameEvents } from "../game/EventBus";
import { reward } from "../game/uiSfx";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { ItemSprite } from "./ItemSprite";
import { ModalFrame } from "./ModalFrame";
import { toastOutcome } from "./outcome";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const rules = socialData.mailbox.rules;

function MailRow({ gift }: { gift: MailGift }) {
  const t = useT();
  const busy = useGame((s) => s.busy);
  const open = async () => {
    const r = await useGame.getState().openMail(gift.id);
    if (typeof r === "string") return toastOutcome(r);
    reward();
    EventBus.emit(GameEvents.Toast, r.itemId ? t("mail.opened_item", { item: t(ck.item(r.itemId, "name")) }) : t("mail.opened_shells", { count: r.shells ?? 0 }));
  };
  return (
    <li className="friend-row mail-row">
      <span className="mail-what">{gift.itemId ? <ItemSprite itemId={gift.itemId} traits={gift.traits} size={44} /> : <UiIcon name="shell" size={40} />}</span>
      <div className="friend-who">
        <b>{gift.itemId ? t(ck.item(gift.itemId, "name")) : t("mail.opened_shells", { count: gift.shells ?? 0 })}</b>
        <small>{t("mail.from", { name: gift.fromName ?? t("friends.no_name") })}</small>
        {gift.phrase && <small className="mail-phrase">«{t(ck.postcard("phrase", gift.phrase))}»</small>}
      </div>
      <div className="friend-actions">
        <button className="pack-btn primary" disabled={busy} onClick={() => void open()}>
          {t("mail.open")}
        </button>
      </div>
    </li>
  );
}

const points = socialData.social_points.sources;

export function SocialSection() {
  const t = useT();
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  if (!save) return null;
  const have = socialPoints(save);
  const due = new Set(socialRewardsDue(save).map((r) => r.at));
  const claimed = new Set(save.social?.claimed ?? []);
  const claim = async (at: number) => {
    const r = await useGame.getState().claimSocialReward(at);
    if (r !== "ok") return toastOutcome(r);
    reward();
    const def = socialRewards().find((x) => x.at === at)!;
    EventBus.emit(GameEvents.Toast, t("mail.social_claimed", { what: rewardText(t, def) }));
  };
  return (
    <section className="social-track">
      <h3>{t("mail.social_title", { points: have })}</h3>
      <p className="friends-empty">
        {t("mail.social_how", { gift: points.gift_sent.points, like: points.home_like.points, visit: points.home_visit.points, cap: points.gift_sent.daily_cap })}
      </p>
      <ul className="friend-list">
        {socialRewards().map((r) => (
          <li key={r.at} className={["friend-row", "social-reward", claimed.has(r.at) && "got"].filter(Boolean).join(" ")}>
            <span className="mail-what">{r.items?.[0] ? <ItemSprite itemId={r.items[0]} size={44} /> : <UiIcon name={r.pearls ? "pearl" : "shell"} size={36} />}</span>
            <div className="friend-who">
              <b>{rewardText(t, r)}</b>
              <small>{r.at}</small>
            </div>
            <div className="friend-actions">
              {claimed.has(r.at) ? (
                <small>{t("mail.social_got")}</small>
              ) : due.has(r.at) ? (
                <button className="pack-btn primary" disabled={busy} onClick={() => void claim(r.at)}>
                  {t("mail.social_claim")}
                </button>
              ) : (
                <small>{t("mail.social_next", { left: r.at - have })}</small>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function useSocialDue(): boolean {
  return useGame((s) => (s.save ? socialRewardsDue(s.save).length > 0 : false));
}

export function FriendGifts() {
  const t = useT();
  const save = useGame((s) => s.save);
  if (!save) return null;
  if (!mailUnlocked(save)) return <p className="mail-empty">{t("mail_ui.friends_locked", { level: socialData.mailbox.unlock_level })}</p>;
  const box = mailboxOf(save);
  return (
    <section className="mail-friends">
      <p className="mail-capacity">{t("mail.capacity", { count: box.length, max: mailboxCapacity(save) })}</p>
      {box.length === 0 ? <p className="mail-empty">{t("mail.empty")}</p> : <ul className="friend-list">{box.map((g) => <MailRow key={g.id} gift={g} />)}</ul>}
    </section>
  );
}

export function GiftModal({ to, name, friend, onClose }: { to: string; name: string; friend: boolean; onClose: () => void }) {
  const t = useT();
  useBack(true, onClose);
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const busy = useGame((s) => s.busy);
  const [tab, setTab] = useState<"item" | "shells">("item");
  const [itemId, setItemId] = useState<string | null>(null);
  const [shells, setShells] = useState(10);
  const [phrase, setPhrase] = useState("");
  if (!save) return null;
  const shellsMax = Math.min(save.currencies.shells, friend ? Infinity : rules.from_strangers.shells_max);
  const items = [...new Set(save.storage.map((r) => r.itemId))].filter((id) => giftableItem(id, friend) && freeCount(save, id) > 0);
  const left = sendsLeft(save, now, friend);
  const amount = Math.max(1, Math.min(Math.floor(shells) || 1, shellsMax));
  const ready = left > 0 && (tab === "item" ? !!itemId && items.includes(itemId) : shellsMax >= 1);

  const send = async () => {
    const r = await useGame.getState().sendMail({ to, ...(tab === "item" ? { itemId: itemId! } : { shells: amount }), ...(phrase ? { phrase } : {}) });
    if (typeof r === "string") return toastOutcome(r);
    reward();
    EventBus.emit(GameEvents.Toast, t("mail.sent", { left: r.left }));
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalFrame onClose={onClose} className="gift-modal">
        <h2>{t("mail.gift_title", { name })}</h2>
        <p className="friends-empty">{t("mail.left", { left })}</p>
        {!friend && (
          <p className="friends-empty">{t("mail.stranger_note", { rarity: t(ck.rarity(rules.from_strangers.max_rarity)).toLocaleLowerCase(), shells: rules.from_strangers.shells_max })}</p>
        )}
        <div className="trade-tabs" role="tablist">
          {(["item", "shells"] as const).map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "toggle-btn on" : "toggle-btn"} onClick={() => setTab(id)}>
              {t(id === "item" ? "mail.tab_item" : "mail.tab_shells")}
            </button>
          ))}
        </div>
        {tab === "item" ? (
          items.length === 0 ? (
            <p className="friends-empty">{t("mail.no_items")}</p>
          ) : (
            <ul className="gift-items" aria-label={t("mail.pick_item")}>
              {items.map((id) => (
                <li key={id}>
                  <button
                    type="button"
                    className={id === itemId ? "gift-item on" : "gift-item"}
                    style={{ "--rarity": itemsData.rarities[getItem(id).rarity].color } as React.CSSProperties}
                    title={t(ck.item(id, "name"))}
                    onClick={() => setItemId(id)}
                  >
                    <ItemSprite itemId={id} size={40} />
                    <small>{t(ck.item(id, "name"))}</small>
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          <label className="gift-shells">
            <span>{t("mail.shells_amount")}</span>
            <input type="number" min={1} max={Number.isFinite(shellsMax) ? shellsMax : undefined} value={shells} onChange={(e) => setShells(Number(e.target.value))} />
            {!friend && <small>{t("mail.shells_max", { max: rules.from_strangers.shells_max })}</small>}
          </label>
        )}
        <label className="gift-phrase">
          <span>{t("mail.phrase")}</span>
          <select value={phrase} onChange={(e) => setPhrase(e.target.value)}>
            <option value="">{t("mail.phrase_none")}</option>
            {postcardData.phrases.map((p) => (
              <option key={p.id} value={p.id}>
                {t(ck.postcard("phrase", p.id))}
              </option>
            ))}
          </select>
        </label>
        <div className="confirm-actions">
          <button className="btn-primary" disabled={!ready || busy} onClick={() => void send()}>
            {t("mail.send")}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}
