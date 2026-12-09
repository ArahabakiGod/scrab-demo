import { getItem, itemsData } from "@scrab/shared/data";
import { countFate, type ItemFate, type SortieItem } from "@scrab/shared/sortie";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const GULL_BADGE = 26;

const FATE_ORDER: ItemFate[] = ["carried", "left", "gull"];

function ItemCard({ item }: { item: SortieItem }) {
  const t = useT();
  const def = getItem(item.itemId);
  return (
    <li className={`last-item fate-${item.fate}`} style={{ borderColor: itemsData.rarities[def.rarity].color }}>
      <span>{t(ck.item(def.id, "name"))}</span>
      <b>x{item.count}</b>
      {item.fate === "gull" && (
        <span className="gull-badge" title={t("last_sortie.gull_badge")}>
          <UiIcon name="gull" size={GULL_BADGE} />
        </span>
      )}
    </li>
  );
}

export function LastSortieButton({ size }: { size: number }) {
  const t = useT();
  const has = useGame((s) => s.save?.lastSortie != null && !s.sortie);
  if (!has) return null;
  return (
    <button className="hud-gear" aria-label={t("last_sortie.button")} title={t("last_sortie.button")} onClick={() => useGame.getState().setLastSortieOpen(true)}>
      <UiIcon name="last_sortie" size={size} />
    </button>
  );
}

export function LastSortieModal() {
  const t = useT();
  const last = useGame((s) => s.save?.lastSortie);
  const close = () => useGame.getState().setLastSortieOpen(false);
  useBack(true, close);
  if (!last) return null;

  const { summary } = last;
  const dug = countFate(summary, "carried") + countFate(summary, "left");
  const titles: Record<ItemFate, string> = {
    carried: t("last_sortie.carried_title"),
    left: t("last_sortie.left_title"),
    gull: t("last_sortie.gull_title"),
  };

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close}>
        <h2>{t("last_sortie.title")}</h2>
        {summary.xp && summary.xp.total > 0 && (
          <section className="last-xp">
            <h3>{t("last_sortie.xp_title", { xp: summary.xp.total })}</h3>
            {summary.xp.trip > 0 && <p>{t("last_sortie.xp_trip", { xp: summary.xp.trip })}</p>}
            {(summary.xp.cleanSite ?? 0) > 0 && <p>{t("last_sortie.xp_clean", { xp: summary.xp.cleanSite ?? 0 })}</p>}
            {summary.xp.finds > 0 && <p>{t("last_sortie.xp_finds", { xp: summary.xp.finds })}</p>}
            {summary.xp.firsts > 0 && <p>{t("last_sortie.xp_firsts", { count: summary.xp.firsts })}</p>}
            {(summary.xp.perk ?? 0) > 0 && <p>{t("last_sortie.xp_perk", { xp: summary.xp.perk ?? 0 })}</p>}
            {summary.xp.levelTo > summary.xp.levelFrom && <p>{t("last_sortie.level_up", { level: summary.xp.levelTo })}</p>}
          </section>
        )}
        {summary.items.length === 0 ? (
          <p>{t("last_sortie.empty")}</p>
        ) : (
          <>
            {dug > 0 && <p>{t("last_sortie.dug", { count: dug })}</p>}
            {FATE_ORDER.filter((fate) => countFate(summary, fate) > 0).map((fate) => (
              <section key={fate}>
                <h3>{titles[fate]}</h3>
                <ul className="storage-list">
                  {summary.items
                    .filter((i) => i.fate === fate)
                    .map((i, n) => (
                      <ItemCard key={`${i.itemId}-${n}`} item={i} />
                    ))}
                </ul>
              </section>
            ))}
          </>
        )}
      </ModalFrame>
    </div>
  );
}
