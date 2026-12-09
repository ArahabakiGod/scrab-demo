import { useEffect, useState, type CSSProperties } from "react";
import { ART_FOLDER } from "../game/artUrl";
import type { RecipeDef } from "@scrab/shared/data";
import { autoPicks, craftBlock, materialNeeds, recipeFee, recipeSlots, slotOptions, type SlotOption } from "@scrab/shared/crafting";
import { traitsKey, type PartPiece } from "@scrab/shared/traits";
import { EventBus, GameEvents } from "../game/EventBus";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { ItemSprite } from "./ItemSprite";
import { ModalFrame } from "./ModalFrame";
import { canCompose, partsImage, piecesKey, type PartsImage } from "./partsImage";
import { traitLabel } from "./traitLabel";
import { UiIcon } from "./UiIcon";
import { usePalettes } from "./usePalettes";
import { useT } from "./useT";

const PREVIEW = { w: 250, h: 150 };
const MANY_SLOTS = 8;

const pieceOf = (o: SlotOption): PartPiece => (o.traits ? { itemId: o.itemId, traits: o.traits } : { itemId: o.itemId });
const samePiece = (a: PartPiece | null, b: PartPiece) => !!a && a.itemId === b.itemId && traitsKey(a.traits) === traitsKey(b.traits);

function Preview({ itemId, picks, sel, onSlot }: { itemId: string; picks: (PartPiece | null)[]; sel: number; onSlot: (i: number) => void }) {
  const t = useT();
  const style = ART_FOLDER;
  const compose = canCompose(style, itemId);
  const key = compose ? piecesKey(picks) : "";
  const [built, setBuilt] = useState<{ key: string; img: PartsImage } | null>(null);
  useEffect(() => {
    if (!compose) return;
    let alive = true;
    void partsImage(style, itemId, picks, true).then((img) => alive && img && setBuilt({ key, img }));
    return () => {
      alive = false;
    };
  }, [style, itemId, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const img = built?.img;
  if (!compose || !img) {
    const chosen = picks.filter((p): p is PartPiece => !!p);
    return (
      <div className="pick-preview" style={{ height: PREVIEW.h }}>
        <ItemSprite itemId={itemId} size={PREVIEW.w} height={PREVIEW.h} traits={chosen.length ? { parts: chosen } : undefined} />
      </div>
    );
  }
  const k = Math.min(PREVIEW.w / img.width, PREVIEW.h / img.height);
  return (
    <div className="pick-preview" style={{ width: img.width * k, height: img.height * k }}>
      <img src={img.url} width={img.width * k} height={img.height * k} alt="" draggable={false} />
      {img.slots.map((r, i) => {
        const d = Math.max(r.w, r.h) * k;
        const pos: CSSProperties = { left: (r.x + r.w / 2) * k - d / 2, top: (r.y + r.h / 2) * k - d / 2, width: d, height: d };
        const cls = `pick-ring${picks[i] ? "" : " empty"}${i === sel ? " sel" : ""}`;
        return <button key={i} type="button" className={cls} style={pos} aria-label={t(picks[i] ? "workshop.pick_slot" : "workshop.pick_slot_empty", { n: i + 1 })} onClick={() => onSlot(i)} />;
      })}
    </div>
  );
}

interface Props {
  recipe: RecipeDef;
  onClose: () => void;
  onMake: (picks: PartPiece[]) => void;
}

export function CraftPicker({ recipe, onClose, onMake }: Props) {
  const t = useT();
  usePalettes();
  useBack(true, onClose);
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  const slots = recipeSlots(recipe);
  const [picks, setPicks] = useState<(PartPiece | null)[]>(() => slots.map(() => null));
  const [sel, setSel] = useState(0);
  if (!save) return null;

  const options = slotOptions(save, recipe);
  const left = (o: SlotOption) => o.count - picks.filter((p) => samePiece(p, pieceOf(o))).length;
  const nextEmpty = (next: (PartPiece | null)[], from: number, itemId?: string) => {
    for (let k = 1; k <= slots.length; k++) {
      const i = (from + k) % slots.length;
      if (!next[i] && (!itemId || slots[i]!.includes(itemId))) return i;
    }
    return -1;
  };

  const put = (o: SlotOption) => {
    if (left(o) <= 0) return;
    const target = slots[sel]!.includes(o.itemId) ? sel : nextEmpty(picks, sel, o.itemId);
    if (target < 0) return EventBus.emit(GameEvents.Toast, t("workshop.pick_wrong_slot"));
    const next = picks.slice();
    next[target] = pieceOf(o);
    setPicks(next);
    const after = nextEmpty(next, target);
    setSel(after < 0 ? target : after);
  };
  const tapSlot = (i: number) => {
    if (picks[i]) {
      const next = picks.slice();
      next[i] = null;
      setPicks(next);
    }
    setSel(i);
  };
  const fill = () => {
    const next = autoPicks(save, recipe, picks);
    setPicks(next);
    const empty = next.findIndex((p) => !p);
    if (empty >= 0) setSel(empty);
  };
  const clear = () => {
    setPicks(slots.map(() => null));
    setSel(0);
  };

  const filled = picks.filter(Boolean).length;
  const done = filled === slots.length;
  const block = done ? craftBlock(save, recipe, 1, picks as PartPiece[]) : null;
  const needs = materialNeeds(save, recipe);
  const fee = recipeFee(recipe, save);
  const accepted = [...new Set(slots.flat())];

  return (
    <div className="modal-backdrop craft-picker-backdrop" onClick={onClose}>
      <ModalFrame onClose={onClose} className={slots.length > MANY_SLOTS ? "craft-picker many" : "craft-picker"} label={t("workshop.pick_title")}>
        <h2>{t("workshop.pick_title")}</h2>
        <p className="pick-subtitle">{t(ck.item(recipe.result, "name"))}</p>
        <Preview itemId={recipe.result} picks={picks} sel={sel} onSlot={tapSlot} />

        <p className="pick-count">{t("workshop.pick_slots", { filled, total: slots.length })}</p>
        <div className="pick-slots">
          {picks.map((p, i) => (
            <button
              key={i}
              type="button"
              className={`pick-slot${p ? "" : " empty"}${i === sel ? " sel" : ""}`}
              aria-label={p ? `${t("workshop.pick_slot", { n: i + 1 })}: ${t(ck.item(p.itemId, "name"))} ${traitLabel(t, p.itemId, p.traits)}` : t("workshop.pick_slot_empty", { n: i + 1 })}
              onClick={() => tapSlot(i)}
            >
              {p ? <ItemSprite itemId={p.itemId} traits={p.traits} size={slots.length > MANY_SLOTS ? 30 : 40} /> : <span aria-hidden>+</span>}
            </button>
          ))}
        </div>

        {options.length === 0 ? (
          <p className="pick-none">{t("workshop.pick_none", { items: accepted.map((id) => t(ck.item(id, "name"))).join(", ") })}</p>
        ) : (
          <>
            <div className="pick-options">
              {options.map((o) => {
                const n = left(o);
                const label = traitLabel(t, o.itemId, o.traits);
                return (
                  <button
                    key={`${o.itemId}#${traitsKey(o.traits)}`}
                    type="button"
                    className="pick-option"
                    disabled={n <= 0}
                    title={`${t(ck.item(o.itemId, "name"))}${label ? ` · ${label}` : ""}`}
                    onClick={() => put(o)}
                  >
                    <ItemSprite itemId={o.itemId} traits={o.traits} size={40} />
                    <b>{t("workshop.yield", { count: n })}</b>
                    {}
                    <small>{label.split(" · ")[0] || t(ck.item(o.itemId, "name"))}</small>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {needs.length > 0 && (
          <div className="pick-also">
            <span>{t("workshop.pick_also")}</span>
            <span className="craft-mats">
              {needs.map((m) => (
                <span key={m.itemId} className={m.have < m.need ? "craft-mat short" : "craft-mat"} title={t(ck.item(m.itemId, "name"))}>
                  <ItemSprite itemId={m.itemId} size={22} />
                  {t("workshop.have_need", { have: m.have, need: m.need })}
                </span>
              ))}
            </span>
          </div>
        )}

        <div className="pick-actions">
          <button type="button" className="pack-btn" disabled={done || options.length === 0} onClick={fill}>
            {t("workshop.pick_fill")}
          </button>
          <button type="button" className="pack-btn" disabled={filled === 0} onClick={clear}>
            {t("workshop.pick_clear")}
          </button>
          <button type="button" className="btn-primary pick-make" disabled={busy || !done || block !== null} onClick={() => onMake(picks as PartPiece[])}>
            <span>{t("workshop.make")}</span>
            {fee > 0 ? (
              <span className="trade-price">
                <UiIcon name="shell" size={16} />
                {fee}
              </span>
            ) : (
              <small>{t("workshop.free")}</small>
            )}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}
