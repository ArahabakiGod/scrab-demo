import { useState } from "react";
import { appearanceOf, cosmeticOptions, COSMETIC_SLOTS, PAINT_PARTS, type CrabAppearance, type PaintPart } from "@scrab/shared/appearance";
import { characterData, type CosmeticSlot } from "@scrab/shared/data";
import { storageCount } from "@scrab/shared/inventory";
import { PROFILE_SLOTS, profileOf, type CrabProfile } from "@scrab/shared/profile";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { CrabPortrait } from "./CrabPortrait";
import { ItemSprite } from "./ItemSprite";
import { ModalFrame } from "./ModalFrame";
import { toast, toastOutcome } from "./outcome";
import { ProfileCard } from "./ProfileCard";
import { ProfileEditor } from "./ProfileEditor";
import { useT } from "./useT";
import "./character-editor.css";

type EditorMode = "look" | "profile";
const MODES: readonly EditorMode[] = ["look", "profile"];

const SWATCH_PAIR: Record<PaintPart, readonly ["main" | "deep", "light" | "accent" | "fang" | "vein"]> = {
  shell: ["main", "light"], legs: ["main", "accent"], claws: ["main", "fang"], pack: ["deep", "vein"],
};
const swatchOf = (part: PaintPart, tones: { main: string; light: string; accent: string; fang: string; deep: string; vein: string }) => {
  const [a, b] = SWATCH_PAIR[part];
  return `linear-gradient(145deg, ${tones[a]} 58%, ${tones[b]} 58%)`;
};

export function CharacterEditor({ onClose }: { onClose: () => void }) {
  const t = useT();
  const save = useGame((s) => s.save)!;
  const busy = useGame((s) => s.busy);
  const [draft, setDraft] = useState<CrabAppearance>(() => appearanceOf(save.crab));
  const [profile, setProfile] = useState<CrabProfile>(() => profileOf(save.crab));
  const [mode, setMode] = useState<EditorMode>("look");
  const [slot, setSlot] = useState<CosmeticSlot>("head");
  const [part, setPart] = useState<PaintPart>("shell");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const close = () => { if (!saving) onClose(); };
  useBack(true, close);
  const options = cosmeticOptions(slot).filter((item) => storageCount(save.storage, item.id) > 0);
  const lookDirty = JSON.stringify(draft) !== JSON.stringify(appearanceOf(save.crab));
  const saved = profileOf(save.crab);
  const profilePatch = Object.fromEntries(PROFILE_SLOTS.filter((s) => profile[s] !== saved[s]).map((s) => [s, profile[s]])) as Partial<CrabProfile>;
  const profileDirty = Object.keys(profilePatch).length > 0;
  const dirty = lookDirty || profileDirty;
  const apply = async () => {
    if (busy || saving || !dirty || !ready) return;
    setSaving(true);
    let outcome = lookDirty ? await useGame.getState().setAppearance(draft) : "ok";
    if (outcome === "ok" && profileDirty) outcome = await useGame.getState().setProfile(profilePatch);
    setSaving(false);
    if (outcome === "ok") { toast(t("character.saved")); onClose(); } else toastOutcome(outcome);
  };
  return <div className="modal-backdrop character-backdrop" onClick={close} onMouseUp={(event) => event.stopPropagation()}>
    <ModalFrame onClose={close} className="character-editor" frameClass="character-frame" role="dialog" label={t("character.title")}>
      <h2>{t("character.title")}</h2>
      <div className="character-tabs character-mode" role="group" aria-label={t("character.title")}>{MODES.map((m) => <button key={m} type="button" disabled={saving} aria-pressed={m === mode} onClick={() => setMode(m)}>{t(`character.mode_${m}` as "character.mode_look")}</button>)}</div>
      {/* портрет держим смонтированным и на вкладке профиля: он готовит примерку (onReady), без него «Сохранить» не включится */}
      <div className="character-preview" hidden={mode !== "look"}><CrabPortrait appearance={draft} onReady={setReady} /></div>
      {mode === "profile" ? <>
        <ProfileCard profile={profile} level={save.crab.level} appearance={draft} />
        <ProfileEditor owner={save.crab} profile={profile} disabled={saving} onPick={(s, id) => setProfile((p) => ({ ...p, [s]: id }))} />
      </> : <>
      <fieldset disabled={saving} className="character-colors">
        <legend>{t("character.color")}</legend>
        <div className="character-paint-tabs" role="group" aria-label={t("character.color")}>{PAINT_PARTS.map((p) => {
          const color = characterData.colors.find((c) => c.id === draft.colors[p])!;
          return <button key={p} type="button" aria-pressed={p === part} onClick={() => setPart(p)}>
            <i style={{ background: swatchOf(p, color.tones) }} aria-hidden="true" />{t(`character.paint_${p}` as "character.paint_shell")}
          </button>;
        })}</div>
        <div>{characterData.colors.map((c) => <button key={c.id} type="button" className="character-color" style={{ background: swatchOf(part, c.tones) }} aria-label={t(`character.color_${c.id}` as "character.color_coral")} title={t(`character.color_${c.id}` as "character.color_coral")} aria-pressed={draft.colors[part] === c.id} onClick={() => setDraft({ ...draft, colors: { ...draft.colors, [part]: c.id } })}>{draft.colors[part] === c.id ? <span aria-hidden="true">✓</span> : null}</button>)}</div>
      </fieldset>
      <div className="character-tabs" role="group" aria-label={t("character.open")}>{COSMETIC_SLOTS.map((s) => <button key={s} type="button" disabled={saving} aria-pressed={s === slot} onClick={() => setSlot(s)}>{t(`character.slot_${s}`)}</button>)}</div>
      <div className="character-options" role="group" aria-label={t(`character.slot_${slot}`)}>
        <button type="button" className="character-option" disabled={saving} aria-pressed={draft[slot] === null} onClick={() => setDraft({ ...draft, [slot]: null })}><span className="character-none" aria-hidden="true">—</span><span>{t("character.none")}</span></button>
        {options.map((item) => <button key={item.id} type="button" className="character-option" disabled={saving} aria-pressed={draft[slot] === item.id} onClick={() => setDraft({ ...draft, [slot]: item.id })}><ItemSprite itemId={item.id} size={48} /><span>{t(ck.item(item.id, "name"))}</span></button>)}
      </div>
      {options.length === 0 && <p className="character-empty">{t("character.empty")}</p>}
      </>}
      <div className="character-actions"><button type="button" className="pack-btn" disabled={saving} onClick={close}>{t("character.cancel")}</button><button type="button" className="btn-primary" disabled={busy || saving || !dirty || !ready} onClick={() => void apply()}>{t(saving ? "character.saving" : "character.save")}</button></div>
    </ModalFrame>
  </div>;
}
