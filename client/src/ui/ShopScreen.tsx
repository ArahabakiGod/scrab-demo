import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { adDailyList, dailyLeft } from "@scrab/shared/ads";
import type { AdDailyDef, ShopGrant, ShopOfferDef, ShopProductDef } from "@scrab/shared/data";
import { travelEnergyParams } from "@scrab/shared/energy";
import { tutorialStep } from "@scrab/shared/tutorial";
import { offerLeft, offerVisible, productAvailable, productBonus, shopOffers, shopProducts, shopSections } from "@scrab/shared/shop";
import { pastSeasonItems } from "@scrab/shared/daily";
import { buySeasonItem } from "../state/daily";
import { seasonName } from "./Mailbox";
import { EventBus, GameEvents } from "../game/EventBus";
import { bought } from "../game/uiSfx";
import { ck, compact, currentLanguage } from "../i18n";
import { storePrices } from "../platform/billing";
import { selectTravelEnergy, useGame } from "../state/store";
import { AdMark } from "./AdMark";
import { watchForReward } from "./adReward";
import { cssUrl } from "./assetUrl";
import { useBack } from "./backStack";
import { ItemSprite } from "./ItemSprite";
import { toastOutcome } from "./outcome";
import { UiIcon, type UiIconName } from "./UiIcon";
import { useT } from "./useT";

const ARM_MS = 2600;
const ART = 46;
const ART_WIDE = 38;
const ART_PILE = 40;
const PILE_MAX = 4;

export const SEASONS_SECTION = "seasons";

const ICON: Record<"pearls" | "shells" | "travel_energy", UiIconName> = { pearls: "pearl", shells: "shell", travel_energy: "travel" };

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function grantParts(grant: ShopGrant): { key: string; icon?: UiIconName; itemId?: string; amount: number }[] {
  const parts: { key: string; icon?: UiIconName; itemId?: string; amount: number }[] = [];
  for (const k of ["pearls", "travel_energy", "shells"] as const) if (grant[k]) parts.push({ key: k, icon: ICON[k], amount: grant[k]! });
  for (const [itemId, amount] of Object.entries(grant.items ?? {})) parts.push({ key: itemId, itemId, amount });
  return parts;
}

export function amountText(part: { key: string; itemId?: string; amount: number }): string {
  if (part.itemId) return `×${part.amount}`;
  if (part.key === "travel_energy") return `+${part.amount}`;
  return part.amount.toLocaleString(currentLanguage());
}

export function PartArt({ part, size, pile = 1 }: { part: { icon?: UiIconName; itemId?: string }; size: number; pile?: number }) {
  if (part.itemId) return <ItemSprite itemId={part.itemId} size={size} />;
  return (
    <span className="shop-pile" style={{ ["--pile" as string]: pile } as CSSProperties}>
      {Array.from({ length: pile }, (_, i) => (
        <UiIcon key={i} name={part.icon!} size={size} />
      ))}
    </span>
  );
}

export function GrantView({ grant, wide, pile, bonus = 0 }: { grant: ShopGrant; wide: boolean; pile: number; bonus?: number }) {
  const parts = grantParts(grant);
  if (wide || parts.length > 1) {
    return (
      <span className="shop-grant row">
        {parts.map((p) => (
          <span key={p.key} className="shop-part">
            <PartArt part={p} size={ART_WIDE} />
            <b>{amountText(p)}</b>
          </span>
        ))}
      </span>
    );
  }
  const p = parts[0]!;
  return (
    <span className="shop-grant">
      <PartArt part={p} size={pile > 2 ? ART_PILE : ART} pile={pile} />
      <b className="shop-amount">
        {amountText(p)}
        {bonus > 0 && <span className="shop-bonus">+{bonus}%</span>}
      </b>
    </span>
  );
}

function pileOf<T extends { section: string; grant: ShopGrant }>(list: T[], item: T): number {
  const kind = grantParts(item.grant).map((p) => p.key).join();
  const same = list.filter((o) => o.section === item.section && grantParts(o.grant).length === 1 && grantParts(o.grant).map((p) => p.key).join() === kind);
  return Math.min(PILE_MAX, Math.max(1, same.indexOf(item) + 1));
}

export function ShopScreen() {
  const t = useT();
  const section = useGame((s) => s.shopSection);
  const close = () => useGame.getState().openShop(null);
  useBack(true, close);
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const busy = useGame((s) => s.busy);
  const energy = useGame(selectTravelEnergy);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [armed, setArmed] = useState<string | null>(null);
  const armTimer = useRef(0);
  const scroll = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    void storePrices(shopProducts().map((p) => p.sku)).then((r) => alive && setPrices(r));
    return () => {
      alive = false;
      window.clearTimeout(armTimer.current);
    };
  }, []);
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 });
    setArmed(null);
  }, [section]);

  const tiles = useMemo(() => {
    if (!save || !section) return [];
    if (section === SEASONS_SECTION) return pastSeasonItems(save, now).map((x) => ({ kind: "season" as const, def: x }));
    const products = shopProducts().filter((p) => p.section === section);
    const offers = shopOffers().filter((o) => o.section === section && offerVisible(save, o));
    const free = tutorialStep(save) === "gift" ? [] : adDailyList().filter((d) => d.section === section);
    return [
      ...free.map((d) => ({ kind: "ad" as const, def: d, left: dailyLeft(save, d, now) })),
      ...[...products].sort((a, b) => Number(!!b.once) - Number(!!a.once)).map((p) => ({ kind: "product" as const, def: p, pile: pileOf(products, p) })),
      ...offers.map((o) => ({ kind: "offer" as const, def: o, pile: pileOf(offers, o), left: offerLeft(save, o, now) })),
    ];
  }, [save, section, now]);

  if (!save || !section) return null;
  const pearls = save.currencies.pearls;
  const style = {
    ["--marble" as string]: cssUrl("art/ui/shop_marble.webp"),
    ["--pearl" as string]: cssUrl("art/ui/shop_pearl.webp"),
    ["--slate" as string]: cssUrl("art/ui/shop_wall.webp"),
    ["--gold-trim" as string]: cssUrl("art/ui/shop_gold_trim.webp"),
    ["--coral-art" as string]: cssUrl("art/ui/shop_coral_corner.webp"),
  } as CSSProperties;

  const done = (name: string) => {
    bought();
    EventBus.emit(GameEvents.Toast, t("shop_ui.bought", { name }));
  };

  const buyOffer = async (offer: ShopOfferDef) => {
    if (armed !== offer.id) {
      setArmed(offer.id);
      window.clearTimeout(armTimer.current);
      armTimer.current = window.setTimeout(() => setArmed(null), ARM_MS);
      return;
    }
    setArmed(null);
    const r = await useGame.getState().shopBuy(offer.id);
    if (typeof r === "string") return toastOutcome(r);
    done(t(ck.shop(offer.id, "name")));
  };

  const takeGift = async (offer: ShopOfferDef) => {
    const r = await useGame.getState().shopBuy(offer.id);
    if (typeof r === "string") return toastOutcome(r);
    bought();
    EventBus.emit(GameEvents.Toast, t("shop_ui.received", { name: t(ck.shop(offer.id, "name")) }));
  };

  const watch = async (def: AdDailyDef) => {
    await watchForReward(def.id);
  };

  const buySeason = async (itemId: string) => {
    const key = `season_${itemId}`;
    if (armed !== key) {
      setArmed(key);
      window.clearTimeout(armTimer.current);
      armTimer.current = window.setTimeout(() => setArmed(null), ARM_MS);
      return;
    }
    setArmed(null);
    const r = await buySeasonItem(itemId);
    if (typeof r === "string") return toastOutcome(r);
    done(t(ck.item(itemId, "name")));
  };
  const hasSeasons = pastSeasonItems(save, now).length > 0;

  const buyProduct = async (product: ShopProductDef) => {
    const r = await useGame.getState().shopPurchase(product.id);
    if (r === "cancelled") return;
    if (typeof r === "string") return toastOutcome(r);
    done(t(ck.shop(product.id, "name")));
  };

  return (
    <div className="shop-screen" role="dialog" aria-label={t("shop_ui.title")} style={style}>
      {/* коралл по углам: нижние лежат под плитками, верхний левый на перемычке; правый верхний занят крестиком */}
      <span className="shop-coral tl" aria-hidden />
      <span className="shop-coral bl" aria-hidden />
      <span className="shop-coral br" aria-hidden />
      <header className="shop-head">
        <span className="shop-trim" aria-hidden />
        <button type="button" className="px-btn shop-close" aria-label={t("common.close")} title={t("common.close")} onClick={close}>
          <UiIcon name="close" size={30} />
        </button>
        <h2 className="shop-title">{t("shop_ui.title")}</h2>
        <div className="shop-wallet" aria-label={t("trade.wallet")}>
          <b>
            <UiIcon name="pearl" size={22} />
            {compact(pearls)}
          </b>
          <b>
            <UiIcon name="shell" size={22} />
            {compact(save.currencies.shells)}
          </b>
          <b>
            <UiIcon name="travel" size={22} />
            {energy}/{travelEnergyParams(save).max}
          </b>
        </div>
      </header>

      <nav className="shop-tabs" role="tablist">
        {shopSections().map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={section === s.id}
            className={section === s.id ? "toggle-btn on" : "toggle-btn"}
            onClick={() => useGame.getState().openShop(s.id)}
          >
            {t(ck.shopSection(s.id))}
          </button>
        ))}
        {hasSeasons && (
          <button
            type="button"
            role="tab"
            aria-selected={section === SEASONS_SECTION}
            className={section === SEASONS_SECTION ? "toggle-btn shop-tab-seasons on" : "toggle-btn shop-tab-seasons"}
            onClick={() => useGame.getState().openShop(SEASONS_SECTION)}
          >
            {t("shop_ui.section_seasons")}
          </button>
        )}
      </nav>

      <div className="shop-scroll" ref={scroll}>
        <ul className="shop-grid">
          {tiles.map((tile) => {
            if (tile.kind === "season") {
              const x = tile.def;
              const key = `season_${x.itemId}`;
              return (
                <li key={key} className="shop-tile season">
                  <span className="shop-grant">
                    <ItemSprite itemId={x.itemId} size={ART} />
                  </span>
                  <span className="shop-name">{t(ck.item(x.itemId, "name"))}</span>
                  <small className="shop-left">{seasonName(t, x.season)}</small>
                  <button
                    type="button"
                    className={armed === key ? "shop-price pearls armed" : "shop-price pearls"}
                    disabled={busy || pearls < x.price}
                    onClick={() => void buySeason(x.itemId)}
                  >
                    {armed === key ? (
                      t("shop_ui.confirm")
                    ) : (
                      <>
                        <UiIcon name="pearl" size={20} />
                        {x.price}
                      </>
                    )}
                  </button>
                </li>
              );
            }
            if (tile.kind === "ad") {
              const d = tile.def;
              const out = tile.left === 0;
              return (
                <li key={`ad_${d.id}`} className={`shop-tile ad${out ? " gone" : ""}`}>
                  <GrantView grant={d.grant} wide={false} pile={1} />
                  <span className="shop-name">{t("ads_ui.free")}</span>
                  <small className="shop-left">{out ? t("shop_ui.left_none") : t("shop_ui.left_today", { count: tile.left })}</small>
                  <button type="button" className="shop-price free" disabled={busy || out} onClick={() => void watch(d)}>
                    <AdMark size={18} />
                    {t("ads_ui.watch")}
                  </button>
                </li>
              );
            }
            const def = tile.def;
            const name = t(ck.shop(def.id, "name"));
            const desc = def.desc ? t(ck.shop(def.id, "desc")) : null;
            if (tile.kind === "product") {
              const p = tile.def;
              const wide = !!p.once;
              const gone = !productAvailable(save, p);
              const bonus = productBonus(p);
              const badge = p.once ? t("shop_ui.badge_once") : p.badge ? t(`shop_ui.badge_${p.badge}`) : null;
              return (
                <li key={p.id} className={`shop-tile${wide ? " wide" : ""}${p.once || p.badge === "best" ? " pearl" : ""}${gone ? " gone" : ""}${badge ? " badged" : ""}`}>
                  {badge && <span className={`shop-badge ${p.once ? "once" : p.badge}`}>{badge}</span>}
                  <GrantView grant={p.grant} wide={wide} pile={tile.pile} bonus={bonus} />
                  <span className="shop-name">{name}</span>
                  {wide && desc && <small className="shop-desc">{desc}</small>}
                  <button type="button" className="shop-price money" disabled={busy || gone} onClick={() => void buyProduct(p)}>
                    {gone ? t("shop_ui.owned") : (prices[p.sku] ?? usd.format(p.price_hint))}
                  </button>
                </li>
              );
            }
            const o = tile.def;
            const left = tile.left;
            const out = left === 0;
            const poor = pearls < o.cost;
            const gift = !!o.tutorial;
            return (
              <li key={o.id} className={`shop-tile${out ? " gone" : ""}${gift ? " gift" : ""}`}>
                <GrantView grant={o.grant} wide={false} pile={tile.pile} />
                <span className="shop-name">{name}</span>
                <small className="shop-left">
                  {o.once ? t("shop_ui.once") : left === null ? " " : out ? t("shop_ui.left_none") : t("shop_ui.left_today", { count: left })}
                </small>
                <button
                  type="button"
                  className={gift ? "shop-price free" : armed === o.id ? "shop-price pearls armed" : "shop-price pearls"}
                  disabled={busy || out || poor}
                  title={desc ?? undefined}
                  data-tut={gift ? "gift" : undefined}
                  onClick={() => void (gift ? takeGift(o) : buyOffer(o))}
                >
                  {gift ? (
                    t("shop_ui.take")
                  ) : armed === o.id ? (
                    t("shop_ui.confirm")
                  ) : (
                    <>
                      <UiIcon name="pearl" size={20} />
                      {o.cost}
                    </>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
