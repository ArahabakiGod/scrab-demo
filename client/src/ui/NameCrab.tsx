import { useState, type FormEvent } from "react";
import { socialData } from "@scrab/shared/data";
import { useGame } from "../state/store";
import { ModalFrame } from "./ModalFrame";
import { toastOutcome } from "./outcome";
import { useT } from "./useT";

const { min_len: MIN, max_len: MAX } = socialData.profile.crab_name;

export function NameCrab() {
  const t = useT();
  const setCrabName = useGame((s) => s.setCrabName);
  const busy = useGame((s) => s.busy);
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const valid = trimmed.length >= MIN && trimmed.length <= MAX;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) void setCrabName(trimmed).then(toastOutcome);
  };

  return (
    <div className="modal-backdrop">
      <ModalFrame onSubmit={submit}>
        <h2>{t("onboarding.storm_title")}</h2>
        <p>{t("onboarding.storm_text")}</p>
        <input
          autoFocus
          value={name}
          maxLength={MAX}
          placeholder={t("onboarding.name_placeholder")}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn-primary" disabled={!valid || busy}>
          {t("onboarding.start")}
        </button>
        <small>{t("onboarding.name_rules", { min: MIN, max: MAX })}</small>
      </ModalFrame>
    </div>
  );
}
