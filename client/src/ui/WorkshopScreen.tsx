import { artUrl, artFile, ART_FOLDER } from "../game/artUrl";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getItem, itemsData } from "@scrab/shared/data";
import {
  craftBlock, craftMaster, hasSlots, materialNeeds, recipeFee, recipeLevel, recipes, recipeTab, recipeYield, slotNeeds, WORKSHOP_TABS, type WorkshopTab,
} from "@scrab/shared/crafting";
import type { RecipeDef } from "@scrab/shared/data";
import { storageCount } from "@scrab/shared/inventory";
import type { PartPiece } from "@scrab/shared/traits";
import manifest from "../game/artManifest.json";
import { EventBus, GameEvents } from "../game/EventBus";
import { crafted } from "../game/uiSfx";
import { react, speak } from "../game/voices";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { assetHref, cssUrl } from "./assetUrl";
import { useBack } from "./backStack";
import { emitFx, hasCraftFx, type FxKind, type FxName } from "./craftFx";
import { CraftPicker } from "./CraftPicker";
import { ItemSprite } from "./ItemSprite";
import { toastOutcome } from "./outcome";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const MANIFEST = manifest as Record<string, string[]>;
const VOICE_DELAY_MS = 420;
const PLACEHOLDER_ITEM = "upg_pickaxe";
type Pose = "idle" | "work" | "happy";
const HIT_AT_MS = [0, 120, 240];
const DONE_AT_MS = 440;
const HAPPY_MS = 1700;
const ANVIL_AT = { x: 0.44, y: 0.55 };
const SLOT_ICONS = 2;

function NpcPortrait({ id, pose }: { id: string; pose: Pose }) {
  const style = ART_FOLDER;
  const has = (name: string) => (MANIFEST[style] ?? []).includes(name);
  if (!has(`npc_${id}`)) {
    return (
      <span className="workshop-badge" aria-hidden>
        <ItemSprite itemId={PLACEHOLDER_ITEM} size={88} />
      </span>
    );
  }
  const file = pose !== "idle" && has(`npc_${id}_${pose}`) ? `npc_${id}_${pose}` : `npc_${id}`;
  return <img className="merchant-portrait trade-figure" src={artUrl(style, file)} alt="" draggable={false} />;
}

function TabIcon({ id }: { id: WorkshopTab }) {
  const style = ART_FOLDER;
  if (!(MANIFEST[style] ?? []).includes(`ui_craft_${id}`)) return null;
  return <img className="craft-tab-icon" src={artUrl(style, `ui_craft_${id}`)} alt="" draggable={false} />;
}

const TAB_KEY = {
  upgrade: "workshop.tab_upgrade",
  decor: "workshop.tab_decor",
  cosmetic: "workshop.tab_cosmetic",
  consumable: "workshop.tab_consumable",
} as const satisfies Record<WorkshopTab, string>;

export function WorkshopScreen() {
  const t = useT();
  const close = () => useGame.getState().setWorkshopOpen(false);
  useBack(true, close);
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  const [tab, setTab] = useState<WorkshopTab>(WORKSHOP_TABS[0]);
  const [pose, setPose] = useState<Pose>("idle");
  const [picking, setPicking] = useState<RecipeDef | null>(null);
  const style = ART_FOLDER;
  const stageRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const master = craftMaster();

  const fx = (kind: FxKind) => {
    const layer = fxRef.current;
    const stage = stageRef.current;
    const figure = stage?.querySelector<HTMLElement>(".trade-figure, .workshop-badge");
    if (!layer || !stage || !figure || !hasCraftFx(style)) return;
    const a = figure.getBoundingClientRect();
    const b = stage.getBoundingClientRect();
    emitFx(layer, { x: a.left - b.left + a.width * ANVIL_AT.x, y: a.top - b.top + a.height * ANVIL_AT.y }, kind, (name: FxName) => assetHref(artFile(style, `fx_craft_${name}`)));
  };
  const later = (ms: number, run: () => void) => {
    timers.current.push(window.setTimeout(run, ms));
  };
  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);

  const rows = useMemo(() => {
    if (!save) return [];
    return recipes()
      .filter((r) => recipeTab(r) === tab)
      .map((r) => ({
        recipe: r,
        needs: materialNeeds(save, r),
        slots: slotNeeds(save, r),
        block: craftBlock(save, r),
        owned: storageCount(save.storage, r.result),
      }));
  }, [save, tab]);

  const met = save?.journal.npc.includes(master.id) ?? true;
  useEffect(() => {
    if (!met) void useGame.getState().meetNpc(master.id);
  }, [met, master.id]);

  const greeting = t(ck.npc(master.id, "greeting"));
  useEffect(() => {
    const timer = window.setTimeout(() => speak(master.id, greeting), VOICE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [master.id, greeting]);

  if (!save) return null;
  const name = t(ck.npc(master.id, "name"));
  const rarity = (itemId: string) => itemsData.rarities[getItem(itemId).rarity].color;

  const make = async (recipeId: string, picks?: PartPiece[]) => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
    setPose("work");
    const r = await useGame.getState().craft(picks ? { recipeId, count: 1, picks } : { recipeId, count: 1 });
    if (typeof r === "string") {
      setPose("idle");
      return toastOutcome(r);
    }
    setPicking(null);
    crafted();
    HIT_AT_MS.forEach((ms) => later(ms, () => fx("hit")));
    later(DONE_AT_MS, () => {
      setPose("happy");
      fx("done");
      react(master.id, "happy");
    });
    later(DONE_AT_MS + HAPPY_MS, () => setPose("idle"));
    const item = t(ck.item(r.itemId, "name"));
    EventBus.emit(GameEvents.Toast, r.count > 1 ? t("workshop.done_many", { item, count: r.count }) : t("workshop.done", { item }));
  };

  const workshopStyle = {
    "--workshop-wall": cssUrl(artFile("ui", "workshop_wall")),
    "--craft-shelf": cssUrl(artFile("ui", "craft_shelf")),
    "--craft-paper": cssUrl("art/ui/paper_letter_square.webp"),
    "--craft-note": cssUrl("art/ui/paper_letter_wide.webp"),
    "--craft-round": cssUrl("art/ui/paper_stroke_round.webp"),
    "--craft-nail": cssUrl(artFile("ui", "ui_craft_nail")),
  } as CSSProperties;

  return (
    <div className="trade-screen workshop-screen" style={workshopStyle} role="dialog" aria-label={t(ck.hub("workshop"))}>
      <div className="trade-stage" ref={stageRef}>
        <NpcPortrait id={master.id} pose={pose} />
        <div className="craft-fx" ref={fxRef} aria-hidden />
        <div className="trade-top">
          <div className="trade-wallet">
            <span>{t("trade.wallet")}</span>
            <b>
              {save.currencies.shells}
              <UiIcon name="shell" size={22} />
            </b>
          </div>
          <button type="button" className="px-btn trade-close" aria-label={t("common.close")} title={t("common.close")} onClick={close}>
            <UiIcon name="close" size={30} />
          </button>
        </div>
        <p className="trade-bubble">{t("journal.quote", { text: greeting })}</p>
        <div className="trade-counter">
          <b>{name}</b>
          <small>{t(ck.npc(master.id, "species"))}</small>
        </div>
      </div>

      <div className="trade-body">
        <div className="trade-tabs" role="tablist">
          {WORKSHOP_TABS.map((id) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "toggle-btn on" : "toggle-btn"} onClick={() => setTab(id)}>
              <TabIcon id={id} />
              {t(TAB_KEY[id])}
            </button>
          ))}
        </div>

        <div className="trade-scroll" key={tab}>
          {rows.length === 0 ? (
            <p className="trade-empty">{t("workshop.empty")}</p>
          ) : (
            <ul className="trade-list">
              {rows.map(({ recipe, needs, slots, block, owned }) => {
                const locked = block === "recipe_locked";
                const fee = recipeFee(recipe, save);
                const out = recipeYield(recipe);
                return (
                  <li key={recipe.id} className={locked ? "craft-row locked" : "craft-row"} style={{ "--rarity": rarity(recipe.result) } as CSSProperties}>
                    <div className="craft-display">
                      <span className="craft-sample">
                        <span className="craft-sample-paint" aria-hidden="true" />
                        <ItemSprite itemId={recipe.result} size={56} />
                      </span>
                      <span className="craft-label">
                        <b>{t(ck.item(recipe.result, "name"))}{out > 1 && <> {t("workshop.yield", { count: out })}</>}</b>
                        {owned > 0 && <small>{t("workshop.you_have", { count: owned })}</small>}
                      </span>
                      <button type="button" className="trade-btn craft-btn" data-tut={`recipe-${recipe.id}`}
                        disabled={busy || block !== null} onClick={() => hasSlots(recipe) ? setPicking(recipe) : void make(recipe.id)}>
                        <span>{t("workshop.make")}</span>
                        {fee > 0 ? <span className="trade-price"><UiIcon name="shell" size={16} />{fee}</span> : <small>{t("workshop.free")}</small>}
                      </button>
                    </div>
                    <div className="craft-note">
                      {locked && <small className="craft-lock">{t("workshop.locked", { level: recipeLevel(recipe) })}</small>}
                      <span className="craft-mats" aria-label={block === "not_enough" ? t("workshop.missing") : undefined}>
                        {needs.map((m) => <span key={m.itemId} className={m.have < m.need ? "craft-mat short" : "craft-mat"} title={t(ck.item(m.itemId, "name"))}>
                          <ItemSprite itemId={m.itemId} size={22} />{t("workshop.have_need", { have: m.have, need: m.need })}
                        </span>)}
                        {slots.map((g) => <span key={g.accepts.join()} className={g.have < g.need ? "craft-mat choose short" : "craft-mat choose"} title={g.accepts.map((id) => t(ck.item(id, "name"))).join(", ")}>
                          {g.accepts.slice(0, SLOT_ICONS).map((id) => <ItemSprite key={id} itemId={id} size={22} />)}
                          {t("workshop.choose", { have: g.have, need: g.need })}
                        </span>)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      {picking && <CraftPicker recipe={picking} onClose={() => setPicking(null)} onMake={(picks) => void make(picking.id, picks)} />}
    </div>
  );
}
