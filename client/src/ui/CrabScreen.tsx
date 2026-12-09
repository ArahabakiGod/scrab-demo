import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { socialData } from "@scrab/shared/data";
import { cleanCrabName, isSpecialReward, levelRewards, renameCost, validCrabName, xpToNext, type LevelReward } from "@scrab/shared/crab";
import { ck, num } from "../i18n";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { profileOf } from "@scrab/shared/profile";
import { ItemSprite } from "./ItemSprite";
import { LevelCoral } from "./LevelCoral";
import { ModalFrame } from "./ModalFrame";
import { toast, toastOutcome } from "./outcome";
import { ProfileCard } from "./ProfileCard";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";
import { CharacterEditor } from "./CharacterEditor";
import { appearanceOf } from "@scrab/shared/appearance";
import { canLearnAnyPerk, perkPointsFree } from "@scrab/shared/progress";

const { max_len: NAME_MAX, min_len: NAME_MIN } = socialData.profile.crab_name;

const NAME_PX_MAX = 32;
const NAME_PX_MIN = 12;
const NAME_FIT_PAD = 2;

const COIN_ICON = 20;
const REWARD_ITEM = 40;

function FitName({ text }: { text: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let alive = true;
    const fit = () => {
      if (!alive) return;
      const range = document.createRange();
      range.selectNodeContents(el);
      let size = NAME_PX_MAX;
      el.style.fontSize = `${size}px`;
      while (size > NAME_PX_MIN && range.getBoundingClientRect().width > el.getBoundingClientRect().width - NAME_FIT_PAD) {
        size -= 1;
        el.style.fontSize = `${size}px`;
      }
    };
    fit();
    void document.fonts.ready.then(fit);
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => { alive = false; watch.disconnect(); };
  }, [text]);
  return (
    <h2 ref={ref} className="crab-name">
      {text}
    </h2>
  );
}

function PencilIcon() {
  return (
    <UiIcon name="pencil" size={28} />
  );
}

function Coin({ kind, n }: { kind: "shell" | "pearl"; n: number }) {
  return (
    <span className="crab-coin">
      <UiIcon name={kind} size={COIN_ICON} />
      <b>{num(n)}</b>
    </span>
  );
}

function unlockName(t: ReturnType<typeof useT>, key: string): string {
  const [type, id] = key.split(":") as [string, string];
  if (type === "zone") return t(ck.location(id));
  if (type === "home") return t(ck.home(id, "name"));
  return t(`crab_ui.feature_${id}` as "crab_ui.feature_friends");
}

export function RewardRow({ reward, reached, next }: { reward: LevelReward; reached: boolean; next: boolean }) {
  const t = useT();
  const cls = ["crab-reward", reached ? "reached" : "", next ? "next" : "", isSpecialReward(reward) ? "special" : ""].filter(Boolean).join(" ");
  return (
    <li className={cls}>
      <LevelCoral level={reward.level} size="small" label={t("crab_ui.level", { level: reward.level })} />
      <div className="crab-reward-body">
        <div className="crab-reward-coins">
          <Coin kind="shell" n={reward.shells} />
          {reward.pearls > 0 && <Coin kind="pearl" n={reward.pearls} />}
        </div>
        {reward.items.map((id) => (
          <div key={id} className="crab-reward-line">
            <ItemSprite itemId={id} size={REWARD_ITEM} />
            <span>{t(ck.item(id, "name"))}</span>
          </div>
        ))}
        {reward.unlock.map((key) => (
          <div key={key} className="crab-reward-line">
            <span className="crab-reward-tag">{t("crab_ui.unlock")}</span>
            <span>{unlockName(t, key)}</span>
          </div>
        ))}
        {reward.profile.map((id) => (
          <div key={id} className="crab-reward-line">
            <span className="crab-reward-tag">{t("crab_ui.profile")}</span>
            <span>{t(ck.profile(id))}</span>
          </div>
        ))}
      </div>
    </li>
  );
}

export function CrabScreen() {
  const t = useT();
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [showReached, setShowReached] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const close = () => useGame.getState().setCrabOpen(false);
  useBack(!appearanceOpen, () => (editing ? setEditing(false) : close()));
  if (!save) return null;
  if (appearanceOpen) return <CharacterEditor onClose={() => setAppearanceOpen(false)} />;

  const { name, level, xp } = save.crab;
  const need = xpToNext(level);
  const cost = renameCost(save);
  const cleaned = cleanCrabName(draft);
  const canSave = validCrabName(cleaned) && cleaned !== name && !busy;

  const costNote =
    cost === 0 ? (
      t("crab_ui.rename_free")
    ) : (
      <span className={save.currencies.pearls < cost ? "crab-cost lack" : "crab-cost"}>
        {t("crab_ui.rename_cost")} <Coin kind="pearl" n={cost} />
      </span>
    );

  const startEdit = () => {
    setDraft(name ?? "");
    setEditing(true);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    void useGame.getState().renameCrab(cleaned).then((outcome) => {
      if (outcome === "ok") {
        setEditing(false);
        toast(t("crab_ui.renamed", { name: cleaned }));
      } else toastOutcome(outcome);
    });
  };

  const all = levelRewards();
  const upcoming = all.filter((r) => r.level > level);
  const reached = all.filter((r) => r.level <= level);
  const shown = showReached ? all : upcoming;

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame
        onClose={close}
        className="crab-screen"
        corner={
          !editing && (
            <button type="button" className="crab-pencil" aria-label={t("crab_ui.rename")} title={t("crab_ui.rename")} onPointerDown={(e) => e.stopPropagation()} onClick={startEdit}>
              <PencilIcon />
            </button>
          )
        }
      >
        {editing ? (
          <form className="crab-name-edit" onSubmit={submit}>
            <input autoFocus value={draft} maxLength={NAME_MAX} placeholder={t("onboarding.name_placeholder")} onChange={(e) => setDraft(e.target.value)} />
            <div className="crab-name-actions">
              <button type="submit" className="btn-primary" disabled={!canSave}>
                {t("crab_ui.save")}
              </button>
              <button type="button" className="pack-btn" onClick={() => setEditing(false)}>
                {t("crab_ui.cancel")}
              </button>
            </div>
            <small className="crab-name-hint">
              {t("crab_ui.name_rules", { min: NAME_MIN, max: NAME_MAX })} {costNote}
            </small>
          </form>
        ) : (
          <FitName text={name ?? ""} />
        )}

        <ProfileCard profile={profileOf(save.crab)} level={level} appearance={appearanceOf(save.crab)} />
        <div className="crab-actions">
          <button type="button" className="btn-primary crab-appearance-open" onClick={() => setAppearanceOpen(true)}>{t("character.open")}</button>
          {/* «Развитие» поверх экрана краба: экран краба закрывается, чтобы окна не стояли стопкой */}
          <button
            type="button"
            className="btn-primary crab-progress-open"
            onClick={() => {
              close();
              useGame.getState().setProgressOpen(canLearnAnyPerk(save) ? "perks" : "upgrades");
            }}
          >
            {t("progress.open")}
            {perkPointsFree(save) > 0 && <span className="crab-progress-points">{perkPointsFree(save)}</span>}
          </button>
        </div>

        <section className="crab-level">
          <div className="crab-level-head">
            <span>{t("crab_ui.level", { level })}</span>
            {need !== null ? <b>{t("crab_ui.xp", { xp: num(xp), need: num(need) })}</b> : <b>{t("crab_ui.max_level")}</b>}
          </div>
          <div className="crab-bar" role="progressbar" aria-valuemin={0} aria-valuemax={need ?? 1} aria-valuenow={need === null ? 1 : xp}>
            <div className="crab-bar-fill" style={{ width: need === null ? "100%" : `${Math.min(100, (xp / need) * 100)}%` }} />
          </div>
          {need !== null && (
            <small>{t("crab_ui.xp_left", { left: num(Math.max(0, need - xp)), next: level + 1 })}</small>
          )}
        </section>


        <section className="crab-rewards">
          <h3>{t("crab_ui.rewards_title")}</h3>
          {reached.length > 0 && (
            <button type="button" className="pack-btn crab-toggle" onClick={() => setShowReached(!showReached)}>
              {showReached ? t("crab_ui.hide_got", { count: reached.length }) : t("crab_ui.show_got", { count: reached.length })}
            </button>
          )}
          <ul className="crab-reward-list">
            {shown.map((r) => (
              <RewardRow key={r.level} reward={r} reached={r.level <= level} next={r.level === level + 1} />
            ))}
          </ul>
        </section>
      </ModalFrame>
    </div>
  );
}
