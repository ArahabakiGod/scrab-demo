import { useMemo, useState } from "react";
import { getItem, itemsData, type ItemCategory, type ItemTag, type Rarity } from "@scrab/shared/data";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { traitsKey } from "@scrab/shared/traits";
import { ItemSprite } from "./ItemSprite";
import { paperStroke } from "./PaperSheet";
import { traitDetails, traitLabel } from "./traitLabel";
import { useT } from "./useT";

const CATEGORIES: ItemCategory[] = ["junk", "material", "collectible", "decor", "cosmetic", "upgrade", "consumable"];
const normalize = (text: string) => text.toLocaleLowerCase().replaceAll("ё", "е").trim();

export function StorageItems() {
  const t = useT();
  const storage = useGame((s) => s.save?.storage ?? []);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ItemCategory | "all">("all");
  const [rarity, setRarity] = useState<Rarity | "all">("all");
  const [tag, setTag] = useState<ItemTag | "all">("all");
  const [opened, setOpened] = useState<string | null>(null);
  const categories = CATEGORIES.filter((c) => storage.some((s) => getItem(s.itemId).category === c));
  const tags = [...new Set(storage.filter((s) => category === "all" || getItem(s.itemId).category === category).flatMap((s) => getItem(s.itemId).tags))];
  const filtered = useMemo(() => storage.filter((s) => {
    const item = getItem(s.itemId);
    return (category === "all" || item.category === category)
      && (rarity === "all" || item.rarity === rarity)
      && (tag === "all" || item.tags.includes(tag))
      && (!query.trim() || normalize(`${t(ck.item(item.id, "name"))} ${traitLabel(t, item.id, s.traits)}`).includes(normalize(query)));
  }), [storage, category, rarity, tag, query, t]);

  if (!storage.length) return <p>{t("storage.empty")}</p>;
  return (
    <>
      <label className="storage-search">
        <span>{t("storage.search")}</span>
        <input type="search" value={query} placeholder={t("storage.search_placeholder")} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <nav className="storage-categories" aria-label={t("storage.categories")}>
        {(["all", ...categories] as const).map((id) => (
          <button key={id} type="button" className={category === id ? "pack-btn primary" : "pack-btn"} aria-pressed={category === id}
            onClick={() => { setCategory(id); setTag("all"); }}>
            {id === "all" ? t("storage.all") : t(ck.category(id))}
          </button>
        ))}
      </nav>
      <div className="storage-filters">
        <label><span>{t("journal.f.rarity")}</span>
          <select value={rarity} onChange={(e) => setRarity(e.target.value as Rarity | "all")}>
            <option value="all">{t("storage.all")}</option>
            {(Object.keys(itemsData.rarities) as Rarity[]).map((id) => <option key={id} value={id}>{t(ck.rarity(id))}</option>)}
          </select>
        </label>
        <label><span>{t("storage.subsection")}</span>
          <select value={tag} onChange={(e) => setTag(e.target.value as ItemTag | "all")}>
            <option value="all">{t("storage.all")}</option>
            {tags.map((id) => <option key={id} value={id}>{t(ck.tag(id))}</option>)}
          </select>
        </label>
      </div>
      <small className="storage-results" role="status">{t("storage.results", { count: filtered.length })}</small>
      {filtered.length === 0 && <p>{t("storage.no_results")}</p>}
      {CATEGORIES.filter((c) => filtered.some((s) => getItem(s.itemId).category === c)).map((c) => (
        <section key={c} className="storage-section">
          <h3>{t(ck.category(c))}</h3>
          <ul className="storage-list">
            {filtered.filter((s) => getItem(s.itemId).category === c).map((s, i) => {
              const item = getItem(s.itemId);
              const traits = traitLabel(t, item.id, s.traits);
              const details = traitDetails(t, s.traits);
              const key = `${item.id}#${traitsKey(s.traits)}`;
              return <li key={key} className="storage-row" style={paperStroke(itemsData.rarities[item.rarity].color, i)}>
                <ItemSprite itemId={item.id} traits={s.traits} size={36} />
                <span className="storage-name">
                  {t(ck.item(item.id, "name"))}
                  {(traits || details.length > 0) && <small className="storage-traits">{traits}
                    {details.length > 0 && <button type="button" className="storage-more" onClick={() => setOpened(opened === key ? null : key)}>{t(opened === key ? "storage.less" : "storage.more")}</button>}
                  </small>}
                  {opened === key && details.map((d) => <small key={d} className="storage-details">{d}</small>)}
                </span>
                <b>×{s.count}</b>
              </li>;
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
