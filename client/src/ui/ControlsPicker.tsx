import type { ControlScheme } from "../state/local";
import type { UiKey } from "../i18n";
import { useT } from "./useT";

const OPTIONS: { id: ControlScheme; title: UiKey; text: UiKey }[] = [
  { id: "tap", title: "controls.tap_title", text: "controls.tap_text" },
  { id: "joystick", title: "controls.joystick_title", text: "controls.joystick_text" },
];

export function ControlsPicker({ value, onChange }: { value: ControlScheme | null; onChange: (c: ControlScheme) => void }) {
  const t = useT();
  return (
    <div className="picker">
      {OPTIONS.map((o) => (
        <button key={o.id} type="button" className={value === o.id ? "picker-option selected" : "picker-option"} onClick={() => onChange(o.id)}>
          <b>{t(o.title)}</b>
          <span>{t(o.text)}</span>
        </button>
      ))}
    </div>
  );
}
