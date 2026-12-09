import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { getItem, itemsData } from "@scrab/shared/data";
import { GEAR_SLOT_COUNT, isGearItem, isSlotOpen, slotUnlockLevel } from "@scrab/shared/gear";
import { storageCount } from "@scrab/shared/inventory";
import { TUTORIAL_TOOL } from "@scrab/shared/tutorial";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { AppPortal } from "./AppPortal";
import { ItemSprite } from "./ItemSprite";
import { ModalFrame } from "./ModalFrame";
import { toastOutcome } from "./outcome";
import { useBack } from "./backStack";
import { usePalettes } from "./usePalettes";
import { useT } from "./useT";

const HOLD_MS = 260;
const MOVE_PX = 8;

interface Drag {
  itemId: string;
  x: number;
  y: number;
  over: number | null;
}

function slotAt(x: number, y: number): number | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-gear-slot]");
  const n = el ? Number(el.dataset.gearSlot) : NaN;
  return Number.isInteger(n) ? n : null;
}

export function GearScreen() {
  const t = useT();
  const open = useGame((s) => s.gearOpen);
  const close = () => useGame.getState().setGearOpen(false);
  useBack(open, close);
  usePalettes();
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  const [picked, setPicked] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<{ itemId: string; sx: number; sy: number; timer: number; moved: boolean; started: boolean; mouse: boolean } | null>(null);

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const stop = (e: TouchEvent) => e.preventDefault();
    document.addEventListener("touchmove", stop, { passive: false });
    return () => document.removeEventListener("touchmove", stop);
  }, [dragging]);
  useEffect(() => () => window.clearTimeout(press.current?.timer), []);

  if (!open || !save) return null;
  const level = save.crab.level;
  const slots = Array.from({ length: GEAR_SLOT_COUNT }, (_, i) => save.gear.slots[i] ?? null);
  const firstEmpty = slots.findIndex((id, i) => id === null && isSlotOpen(i, level));
  const target = picked !== null && isSlotOpen(picked, level) ? picked : firstEmpty >= 0 ? firstEmpty : 0;

  const wearable = [...new Set(save.storage.filter((s) => s.count > 0 && isGearItem(s.itemId)).map((s) => s.itemId))];
  const consumables = itemsData.items.filter((it) => it.category === "consumable" && storageCount(save.storage, it.id) > 0);

  const equip = (index: number, itemId: string | null) => void useGame.getState().equipGear(index, itemId).then(toastOutcome);
  const pick = (itemId: string) => equip(target, slots[target] === itemId ? null : itemId);

  const down = (e: ReactPointerEvent<HTMLElement>, itemId: string) => {
    if (busy || e.button > 0) return;
    const p = { itemId, sx: e.clientX, sy: e.clientY, moved: false, started: false, timer: 0, mouse: e.pointerType === "mouse" };
    if (!p.mouse) {
      p.timer = window.setTimeout(() => {
        if (press.current !== p || p.moved) return;
        p.started = true;
        setDrag({ itemId, x: p.sx, y: p.sy, over: slotAt(p.sx, p.sy) });
      }, HOLD_MS);
    }
    press.current = p;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p) return;
    if (!p.started && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > MOVE_PX) {
      p.moved = true;
      if (p.mouse) p.started = true;
      else window.clearTimeout(p.timer);
    }
    if (p.started) setDrag({ itemId: p.itemId, x: e.clientX, y: e.clientY, over: slotAt(e.clientX, e.clientY) });
  };
  const up = (e: ReactPointerEvent<HTMLElement>, cancelled = false) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    window.clearTimeout(p.timer);
    if (p.started) {
      const over = slotAt(e.clientX, e.clientY);
      setDrag(null);
      if (!cancelled && over !== null && isSlotOpen(over, level)) {
        setPicked(over);
        if (slots[over] !== p.itemId) equip(over, p.itemId);
      }
    } else if (!cancelled && !p.moved) {
      pick(p.itemId);
    }
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="gear-screen">
        <h2>{t("gear.title")}</h2>
        <h3>{t("gear.slots")}</h3>
        <div className="gear-slots" data-tut="gear-slots">
          {slots.map((id, i) => {
            const isOpen = isSlotOpen(i, level);
            const unlock = slotUnlockLevel(i) ?? 0;
            const cls = ["gear-tile", !isOpen && "locked", isOpen && i === target && "picked", drag?.over === i && "over", id && "filled"].filter(Boolean).join(" ");
            return (
              <div key={i} className="gear-tile-wrap">
                <button
                  type="button"
                  className={cls}
                  data-gear-slot={i}
                  disabled={!isOpen}
                  aria-label={isOpen ? (id ? t(ck.item(id, "name")) : `${t("gear.slot_n", { n: i + 1 })}: ${t("gear.empty")}`) : t("gear.locked_label", { level: unlock })}
                  aria-pressed={isOpen && i === target}
                  onClick={() => setPicked(i)}
                >
                  {!isOpen ? (
                    <svg className="gear-lock" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
                      <rect x="5" y="11" width="14" height="10" rx="2.5" />
                      <path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" />
                    </svg>
                  ) : id ? (
                    <ItemSprite itemId={id} size={52} />
                  ) : (
                    <span className="gear-plus" aria-hidden="true">+</span>
                  )}
                </button>
                <span className="gear-tile-label">
                  {!isOpen ? t("gear.locked", { level: unlock }) : id ? t(ck.item(id, "name")) : t("gear.empty")}
                </span>
                {isOpen && id && (
                  <button type="button" className="gear-unequip" aria-label={`${t("gear.unequip")}: ${t(ck.item(id, "name"))}`} disabled={busy} onClick={() => equip(i, null)}>
                    ×
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <h3>{t("gear.items")}</h3>
        {wearable.length === 0 ? (
          <p className="gear-hint">{t("gear.items_empty")}</p>
        ) : (
          <ul className="gear-items">
            {wearable.map((id) => {
              const where = slots.indexOf(id);
              return (
                <li
                  key={id}
                  className={drag?.itemId === id ? "gear-item dragging" : "gear-item"}
                  style={{ borderColor: itemsData.rarities[getItem(id).rarity].color }}
                  data-tut={id === TUTORIAL_TOOL ? "equip" : undefined}
                  onPointerDown={(e) => down(e, id)}
                  onPointerMove={move}
                  onPointerUp={(e) => up(e)}
                  onPointerCancel={(e) => up(e, true)}
                >
                  <ItemSprite itemId={id} size={40} />
                  <span className="gear-item-text">
                    <b>{t(ck.item(id, "name"))}</b>
                    <small>{t(ck.item(id, "desc"))}</small>
                  </span>
                  {where >= 0 && <span className="gear-worn">{t("gear.worn")}</span>}
                </li>
              );
            })}
          </ul>
        )}

        <h3>{t("gear.consumables")}</h3>
        {consumables.length === 0 ? (
          <p className="gear-hint">{t("gear.consumables_empty")}</p>
        ) : (
          <ul className="gear-items consumables">
            {consumables.map((it) => (
              <li key={it.id} className="gear-item static" style={{ borderColor: itemsData.rarities[it.rarity].color }}>
                <ItemSprite itemId={it.id} size={40} />
                <span className="gear-item-text">
                  <b>{t(ck.item(it.id, "name"))}</b>
                  <small>{t(ck.item(it.id, "desc"))}</small>
                </span>
                <span className="gear-worn">{t("gear.count", { count: storageCount(save.storage, it.id) })}</span>
              </li>
            ))}
          </ul>
        )}

        <button type="button" className="btn-primary gear-done" onClick={close}>
          {t("gear.done")}
        </button>
      </ModalFrame>
      {drag && (
        <AppPortal>
          <div className="gear-ghost" style={{ left: drag.x, top: drag.y }}>
            <ItemSprite itemId={drag.itemId} size={56} />
          </div>
        </AppPortal>
      )}
    </div>
  );
}
