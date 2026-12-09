import { useState } from "react";
import { upgradesData } from "@scrab/shared/data";
import {
  canLearnAnyPerk, hasPerks, perkBlock, perkCost, perkPointsFree, perkRank, perkResetCost, perkStatAt, PERKS, trackCost, trackLevel, trackStatAt,
  upgradeBlock, UPGRADE_TRACKS,
} from "@scrab/shared/progress";
import type { PerkDef, UpgradeTrackDef } from "@scrab/shared/data";
import type { SaveData } from "@scrab/shared/save";
import { bought, reward } from "../game/uiSfx";
import { ck, num, t as tr } from "../i18n";
import { useGame, type ProgressTab } from "../state/store";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { toast, toastOutcome } from "./outcome";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const COIN_ICON = 18;

export function formatStat(stat: string, value: number): string {
  const unit = upgradesData.stats[stat]?.unit ?? "count";
  if (unit === "pct") return tr("progress.unit_pct", { value: num(Math.round(value * 1000) / 10) });
  if (unit === "min") return tr("progress.unit_min", { value: num(value) });
  return num(value);
}

function Pips({ done, max }: { done: number; max: number }) {
  return (
    <span className="progress-pips" aria-hidden="true">
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < done ? "on" : ""} />
      ))}
    </span>
  );
}

function StatLine({ stat, now, next }: { stat: string; now: number; next: number | null }) {
  const t = useT();
  return (
    <small className="progress-stat">
      {t(ck.stat(stat))}:{" "}
      <b>{next === null ? formatStat(stat, now) : t("progress.now_next", { now: formatStat(stat, now), next: formatStat(stat, next) })}</b>
    </small>
  );
}

function TrackRow({ save, track, busy }: { save: SaveData; track: UpgradeTrackDef; busy: boolean }) {
  const t = useT();
  const level = trackLevel(save, track.id);
  const cost = trackCost(track, level);
  const block = upgradeBlock(save, track);
  const name = t(ck.track(track.id));
  const buy = () => {
    void useGame.getState().buyUpgrade(track.id).then((outcome) => {
      if (outcome !== "ok") return toastOutcome(outcome);
      bought();
      toast(t("progress.bought", { name, level: level + 1 }));
    });
  };
  return (
    <li className={block === "upgrade_max" ? "progress-row maxed" : "progress-row"}>
      <div className="progress-row-head">
        <b>{name}</b>
        <span>{t("progress.level", { level, max: track.max_level })}</span>
      </div>
      <Pips done={level} max={track.max_level} />
      {track.desc && <p className="progress-desc">{t(ck.trackDesc(track.id))}</p>}
      <StatLine stat={track.stat} now={trackStatAt(save, track, level)} next={cost === null ? null : trackStatAt(save, track, level + 1)} />
      <div className="progress-row-foot">
        {block === "upgrade_max" ? (
          <span className="progress-note">{t("progress.maxed")}</span>
        ) : block === "upgrade_locked" ? (
          <span className="progress-note">{t("progress.locked", { level: track.requires_level ?? 1 })}</span>
        ) : (
          <button type="button" className="btn-primary progress-buy" disabled={busy || block !== null} onClick={buy}>
            {t("progress.buy")}
            <span className={block === "no_shells" ? "crab-coin lack" : "crab-coin"}>
              <UiIcon name="shell" size={COIN_ICON} />
              <b>{num(cost ?? 0)}</b>
            </span>
          </button>
        )}
      </div>
    </li>
  );
}

function PerkRow({ save, perk, busy }: { save: SaveData; perk: PerkDef; busy: boolean }) {
  const t = useT();
  const rank = perkRank(save, perk.id);
  const cost = perkCost(perk, rank);
  const block = perkBlock(save, perk);
  const name = t(ck.perk(perk.id, "name"));
  const learn = () => {
    void useGame.getState().learnPerk(perk.id).then((outcome) => {
      if (outcome !== "ok") return toastOutcome(outcome);
      reward();
      toast(t("progress.learned", { name, rank: rank + 1 }));
    });
  };
  const cls = ["progress-row", "perk", block === "upgrade_max" ? "maxed" : "", block === "upgrade_locked" ? "locked" : "", block === null ? "ready" : ""];
  return (
    <li className={cls.filter(Boolean).join(" ")}>
      <div className="progress-row-head">
        <b>{name}</b>
        <span>{t("progress.rank", { rank, max: perk.max_rank })}</span>
      </div>
      <Pips done={rank} max={perk.max_rank} />
      <p className="progress-desc">{t(ck.perk(perk.id, "desc"))}</p>
      <StatLine stat={perk.stat} now={perkStatAt(save, perk, rank)} next={cost === null ? null : perkStatAt(save, perk, rank + 1)} />
      <div className="progress-row-foot">
        {block === "upgrade_max" ? (
          <span className="progress-note">{t("progress.maxed")}</span>
        ) : block === "upgrade_locked" ? (
          <span className="progress-note">{t("progress.locked", { level: perk.requires_level })}</span>
        ) : (
          <button type="button" className="btn-primary progress-buy" disabled={busy || block !== null} onClick={learn}>
            {t("progress.learn")}
            <span className={block === "no_perk_points" ? "progress-cost lack" : "progress-cost"}>{t("progress.cost_points", { count: cost ?? 0 })}</span>
          </button>
        )}
      </div>
    </li>
  );
}

function PerksTab({ save, busy }: { save: SaveData; busy: boolean }) {
  const t = useT();
  const free = perkPointsFree(save);
  const resetCost = perkResetCost(save);
  const reset = () => {
    if (!window.confirm(t("progress.reset_confirm"))) return;
    void useGame.getState().resetPerks().then((outcome) => (outcome === "ok" ? toast(t("progress.reset_done")) : toastOutcome(outcome)));
  };
  return (
    <>
      <div className={free > 0 ? "progress-points has" : "progress-points"}>
        <b>{t("progress.points", { count: free })}</b>
      </div>
      <ul className="progress-list">
        {PERKS.map((p) => (
          <PerkRow key={p.id} save={save} perk={p} busy={busy} />
        ))}
      </ul>
      {hasPerks(save) && (
        <div className="progress-reset">
          <button type="button" className="pack-btn" disabled={busy || save.currencies.pearls < resetCost} onClick={reset}>
            {t("progress.reset")}
          </button>
          <small>
            {resetCost === 0 ? (
              t("progress.reset_free")
            ) : (
              <span className={save.currencies.pearls < resetCost ? "crab-cost lack" : "crab-cost"}>
                {t("progress.reset_cost")}
                <span className="crab-coin">
                  <UiIcon name="pearl" size={COIN_ICON} />
                  <b>{num(resetCost)}</b>
                </span>
              </span>
            )}
          </small>
        </div>
      )}
    </>
  );
}

export function ProgressScreen({ initial }: { initial: ProgressTab }) {
  const t = useT();
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  const [tab, setTab] = useState<ProgressTab>(initial);
  const close = () => useGame.getState().setProgressOpen(null);
  useBack(true, close);
  if (!save) return null;

  const tabs: [ProgressTab, string][] = [["upgrades", t("progress.tab_upgrades")], ["perks", t("progress.tab_perks")]];

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="progress-screen">
        <h2>{t("progress.title")}</h2>
        <div className="progress-wallet" aria-label={t("trade.wallet")}>
          <span className="crab-coin">
            <UiIcon name="shell" size={COIN_ICON + 2} />
            <b>{num(save.currencies.shells)}</b>
          </span>
          <span className="crab-coin">
            <UiIcon name="pearl" size={COIN_ICON + 2} />
            <b>{num(save.currencies.pearls)}</b>
          </span>
        </div>
        <div className="trade-tabs" role="tablist">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "toggle-btn on" : "toggle-btn"} onClick={() => setTab(id)}>
              {label}
              {id === "perks" && canLearnAnyPerk(save) && <span className="progress-tab-dot" aria-hidden="true" />}
            </button>
          ))}
        </div>
        {tab === "upgrades" ? (
          <>
            <ul className="progress-list">
              {UPGRADE_TRACKS.map((track) => (
                <TrackRow key={track.id} save={save} track={track} busy={busy} />
              ))}
            </ul>
          </>
        ) : (
          <PerksTab save={save} busy={busy} />
        )}
      </ModalFrame>
    </div>
  );
}
