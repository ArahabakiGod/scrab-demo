import { useState } from "react";
import { StorageItems } from "./StorageItems";
import { worldData } from "@scrab/shared/data";
import type { ControlScheme } from "../state/local";
import { getLanguage, languagesData, resolveLanguage } from "../i18n";
import { useGame } from "../state/store";
import { AccountSection } from "./Account";
import { ControlsPicker } from "./ControlsPicker";
import { HomePrivacySection } from "./Visit";
import { toastOutcome } from "./outcome";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { useT } from "./useT";
import { usePalettes } from "./usePalettes";
import { isTutorialActive } from "@scrab/shared/tutorial";

export function ChooseControls() {
  const t = useT();
  const setControls = useGame((s) => s.setControls);
  const [choice, setChoice] = useState<ControlScheme | null>(null);
  return (
    <div className="modal-backdrop">
      <ModalFrame>
        <h2>{t("controls.choose_title")}</h2>
        <ControlsPicker value={choice} onChange={setChoice} />
        <button className="btn-primary" disabled={!choice} onClick={() => choice && setControls(choice)}>
          {t("controls.done")}
        </button>
        <small>{t("controls.change_later")}</small>
      </ModalFrame>
    </div>
  );
}

function LanguagePicker({ value }: { value: string | null }) {
  const t = useT();
  const setLanguage = useGame((s) => s.setLanguage);
  const system = getLanguage(resolveLanguage(null)).native;
  return (
    <select value={value ?? ""} onChange={(e) => void setLanguage(e.target.value || null)}>
      <option value="">{t("settings.language_auto", { language: system })}</option>
      {languagesData.languages.map((l) => (
        <option key={l.code} value={l.code} lang={l.code}>
          {l.native}
        </option>
      ))}
    </select>
  );
}

function VolumeRow({ on, volume, onText, offText, label, onToggle, onVolume }: {
  on: boolean;
  volume: number;
  onText: string;
  offText: string;
  label: string;
  onToggle: (on: boolean) => void;
  onVolume: (v: number) => void;
}) {
  const percent = Math.round(volume * 100);
  return (
    <div className="volume-row">
      <button className={on ? "toggle-btn on" : "toggle-btn"} aria-pressed={on} onClick={() => onToggle(!on)}>
        {on ? onText : offText}
      </button>
      <input
        type="range"
        className="volume-slider"
        min={0}
        max={100}
        step={5}
        value={percent}
        disabled={!on}
        aria-label={label}
        style={{ ["--fill" as string]: `${percent}%` }}
        onChange={(e) => onVolume(Number(e.target.value) / 100)}
      />
    </div>
  );
}

export function Settings() {
  const t = useT();
  const save = useGame((s) => s.save);
  const settings = useGame((s) => s.settings);
  const setControls = useGame((s) => s.setControls);
  const busy = useGame((s) => s.busy);
  const close = () => useGame.getState().setSettingsOpen(false);
  useBack(true, close);
  if (!save) return null;

  const reset = () => {
    if (window.confirm(t("settings.reset_confirm"))) void useGame.getState().resetSave();
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close}>
        <h2>{t("settings.title")}</h2>
        <h3>{t("settings.language")}</h3>
        <LanguagePicker value={settings.language} />
        <h3>{t("settings.controls")}</h3>
        <ControlsPicker value={settings.controls} onChange={setControls} />
        <h3>{t("settings.sound")}</h3>
        <VolumeRow
          on={settings.sound}
          volume={settings.soundVolume}
          onText={t("settings.sound_on")}
          offText={t("settings.sound_off")}
          label={t("settings.sound_volume")}
          onToggle={(on) => useGame.getState().setSound(on)}
          onVolume={(v) => useGame.getState().setSoundVolume(v)}
        />
        <h3>{t("settings.music")}</h3>
        <VolumeRow
          on={settings.music}
          volume={settings.musicVolume}
          onText={t("settings.music_on")}
          offText={t("settings.music_off")}
          label={t("settings.music_volume")}
          onToggle={(on) => useGame.getState().setMusic(on)}
          onVolume={(v) => useGame.getState().setMusicVolume(v)}
        />
        <h3>{t("settings.item_anims")}</h3>
        <div className="toggle-row" role="group" aria-label={t("settings.item_anims")}>
          {([null, true, false] as const).map((v) => (
            <button
              key={String(v)}
              className={settings.itemAnims === v ? "toggle-btn on" : "toggle-btn"}
              aria-pressed={settings.itemAnims === v}
              onClick={() => useGame.getState().setItemAnims(v)}
            >
              {t(v === null ? "settings.item_anims_auto" : v ? "settings.item_anims_on" : "settings.item_anims_off")}
            </button>
          ))}
        </div>
        <small>{t("settings.item_anims_hint")}</small>
        <h3>{t("settings.fps_meter")}</h3>
        <button className={settings.fpsMeter ? "toggle-btn on" : "toggle-btn"} aria-pressed={settings.fpsMeter} onClick={() => useGame.getState().setFpsMeter(!settings.fpsMeter)}>
          {settings.fpsMeter ? t("settings.fps_meter_on") : t("settings.fps_meter_off")}
        </button>
        <small>{t("settings.fps_meter_hint")}</small>
        {isTutorialActive(save) && (
          <>
            <h3>{t("settings.tutorial")}</h3>
            <button className={settings.tutorialHints ? "toggle-btn on" : "toggle-btn"} aria-pressed={settings.tutorialHints} onClick={() => useGame.getState().setTutorialHints(!settings.tutorialHints)}>
              {settings.tutorialHints ? t("settings.tutorial_on") : t("settings.tutorial_off")}
            </button>
          </>
        )}
        <HomePrivacySection />
        <AccountSection />
        <h3>{t("settings.timezone")}</h3>
        <p>{t("settings.timezone_text", { zone: save.timezone.id, count: worldData.time.timezone_change_cooldown_days })}</p>
        {/* ВРЕМЕННО: тестовые кнопки, убрать вместе с командами /dev/* на сервере */}
        <h3>{t("settings.dev_title")}</h3>
        <div className="confirm-actions">
          <button className="pack-btn" disabled={busy} onClick={() => void useGame.getState().devRefillEnergy().then(toastOutcome)}>
            {t("settings.dev_energy")}
          </button>
          <button className="pack-btn" disabled={busy} onClick={() => void useGame.getState().devRefreshSites().then(toastOutcome)}>
            {t("settings.dev_sites")}
          </button>
          <button className="pack-btn" disabled={busy} onClick={() => void useGame.getState().devGiveGear().then(toastOutcome)}>
            {t("settings.dev_gear")}
          </button>
        </div>
        <button className="btn-danger" onClick={reset}>
          {t("settings.reset")}
        </button>
      </ModalFrame>
    </div>
  );
}

export function StorageModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  useBack(true, onClose);
  usePalettes();
  const gearOpen = useGame((s) => s.gearOpen);
  return (
    <div className="modal-backdrop" style={gearOpen ? { display: "none" } : undefined} onClick={onClose}>
      <ModalFrame onClose={onClose} className="storage-modal">
        <h2>{t("storage.title")}</h2>
        {/* экипировка живёт в своём окне; со склада в него можно попасть и дома, где рюкзака в нижней панели нет */}
        <button type="button" className="pack-btn gear-open" data-tut="gear-open" onClick={() => useGame.getState().setGearOpen(true)}>
          {t("gear.button")}
        </button>
        <StorageItems />
      </ModalFrame>
    </div>
  );
}
