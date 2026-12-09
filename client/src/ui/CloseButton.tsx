import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const CLOSE_SIZE = 34;

export function CloseButton({ onClick, inline = false }: { onClick: () => void; inline?: boolean }) {
  const t = useT();
  return (
    <button
      type="button"
      className={inline ? "close-x" : "close-x modal-x"}
      aria-label={t("common.close")}
      title={t("common.close")}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
    >
      <UiIcon name="close" size={inline ? 26 : CLOSE_SIZE} />
    </button>
  );
}
