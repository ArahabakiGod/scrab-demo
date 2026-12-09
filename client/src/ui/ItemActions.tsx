import type { ItemInteract } from "@scrab/shared/data";
import { useBack } from "./backStack";
import { IconButton } from "./IconButton";
import type { GlyphIconName } from "./GlyphIcon";
import { useT } from "./useT";

export type ItemAction = ItemInteract | "light_on" | "light_off";

const BUBBLE = { btn: 52, icon: 32, gap: 6, pad: 7, tail: 10, edge: 8 };

const ICONS: Record<ItemAction, GlyphIconName> = {
  feed: "feed",
  sleep: "sleep",
  view: "view",
  write: "write",
  light_on: "light",
  light_off: "light",
};

export function ItemActions({ uid, itemId, x, y, actions, onAction, onClose }: {
  uid: string;
  itemId: string;
  x: number;
  y: number;
  actions: ItemAction[];
  onAction: (action: ItemAction) => void;
  onClose: () => void;
}) {
  const t = useT();
  useBack(true, onClose);
  if (actions.length === 0) return null;
  const width = actions.length * BUBBLE.btn + (actions.length - 1) * BUBBLE.gap + BUBBLE.pad * 2;
  const height = BUBBLE.btn + BUBBLE.pad * 2;
  const left = Math.min(Math.max(x - width / 2, BUBBLE.edge), Math.max(BUBBLE.edge, window.innerWidth - width - BUBBLE.edge));
  const top = Math.max(BUBBLE.edge, y - height - BUBBLE.tail);
  const tail = Math.min(Math.max(x - left, 16), width - 16);
  return (
    <>
      <div className="item-actions-backdrop" onPointerDown={onClose} />
      <div
        className="item-actions"
        style={{ left, top, width, ["--tail" as string]: `${tail}px` }}
        role="group"
        aria-label={t("home_fun.actions")}
        data-uid={uid}
        data-item={itemId}
      >
        {actions.map((a) => (
          <IconButton
            key={a}
            icon={ICONS[a]}
            label={t(`home_fun.action_${a}`)}
            size={BUBBLE.icon}
            active={a === "light_on"}
            onClick={() => onAction(a)}
          />
        ))}
      </div>
    </>
  );
}
