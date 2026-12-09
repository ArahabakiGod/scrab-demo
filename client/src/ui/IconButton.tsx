import type { GlyphIconName } from "./GlyphIcon";
import { UiIcon, type UiIconName } from "./UiIcon";

export function IconButton({ icon, art, label, badge, active, primary, disabled, muted, tut, size = 28, onClick }: {
  icon?: GlyphIconName;
  art?: UiIconName;
  label: string;
  badge?: number | string;
  active?: boolean;
  primary?: boolean;
  disabled?: boolean;
  muted?: boolean;
  tut?: string;
  size?: number;
  onClick: () => void;
}) {
  const cls = ["px-btn", active && "active", primary && "primary", muted && "muted"].filter(Boolean).join(" ");
  return (
    <button className={cls} aria-label={label} title={label} disabled={disabled} data-tut={tut} onClick={onClick}>
      {(art ?? icon) && <UiIcon name={(art ?? icon)!} size={size} />}
      {badge !== undefined && badge !== 0 && badge !== "" && <span className="px-badge">{badge}</span>}
    </button>
  );
}
