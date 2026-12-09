import { useMemo } from "react";
import { getItem, itemsData } from "@scrab/shared/data";
import { isEntryOpen } from "@scrab/shared/journal";
import { foundPieces, siteLayout, type Sortie } from "@scrab/shared/sortie";
import type { StoredItem } from "@scrab/shared/save";
import { traitsKey } from "@scrab/shared/traits";
import { ck } from "../i18n";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { paperStroke } from "./PaperSheet";
import { useGame } from "../state/store";
import { UiIcon } from "./UiIcon";
import { ItemSprite } from "./ItemSprite";
import { useT } from "./useT";

const JOURNAL_BADGE = 24;

export function useFound(): { sortie: Sortie; items: StoredItem[]; count: number } | null {
  const sortie = useGame((s) => s.sortie);
  const save = useGame((s) => s.save);
  return useMemo(() => {
    const site = sortie && save?.sites[sortie.siteId];
    if (!sortie || !site) return null;
    const items = foundPieces(siteLayout(site), site, sortie.found);
    return { sortie, items, count: items.reduce((n, p) => n + p.count, 0) };
  }, [sortie, save]);
}

export function FoundPanel() {
  const t = useT();
  const info = useFound();
  const save = useGame((s) => s.save);
  const close = () => useGame.getState().setFoundOpen(false);
  useBack(true, close);
  if (!info || !save) return null;

  return (
    <div className="modal-backdrop" onClick={close}>
      <ModalFrame onClose={close} className="found-panel">
        <h2>{t("found.title")}</h2>
        {info.items.length === 0 ? (
          <p className="found-empty">{t("found.empty")}</p>
        ) : (
          <ul className="found-grid">
            {info.items.map((p, i) => {
              const def = getItem(p.itemId);
              const known = isEntryOpen(save, "items", p.itemId);
              return (
                <li key={`${p.itemId}|${traitsKey(p.traits)}`}>
                  <button
                    className="found-card"
                    style={paperStroke(itemsData.rarities[def.rarity].color, i)}
                    disabled={!known}
                    title={known ? t("found.journal") : undefined}
                    onClick={() => useGame.getState().openJournalEntry("items", p.itemId)}
                  >
                    <span className="found-art">
                      {/* на вылазке находка ещё грязная: чистой она станет дома */}
                      <ItemSprite itemId={p.itemId} traits={p.traits} size={52} dirty />
                      {p.count > 1 && <b className="found-count">x{p.count}</b>}
                      {/* запись уже в дневнике: игровая картинка дневника наклейкой в углу (как в окне перед вылазкой) */}
                      {known && (
                        <span className="found-book" aria-hidden="true">
                          <UiIcon name="journal" size={JOURNAL_BADGE} />
                        </span>
                      )}
                    </span>
                    <span className="found-name">{t(ck.item(def.id, "name"))}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </ModalFrame>
    </div>
  );
}
