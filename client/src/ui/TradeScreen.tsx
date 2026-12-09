import { artUrl, artFile, ART_FOLDER } from "../game/artUrl";
import { cssUrl } from "./assetUrl";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { getItem, itemsData, merchantsData } from "@scrab/shared/data";
import {
  canSellToMerchant, friendshipLevel, friendshipOf, friendshipRewards, friendshipRewardsDue, giftLevel, giftOfDay, ledgerOf, openOrders, ordersOfDay,
  quoteBuy, quoteSale, schedulePreview, stockLeft, stockOfDay, visitEndsAt, visitorNow, type FriendshipReward,
} from "@scrab/shared/merchants";
import { wornCount } from "@scrab/shared/gear";
import { storageCount } from "@scrab/shared/inventory";
import manifest from "../game/artManifest.json";
import { EventBus, GameEvents } from "../game/EventBus";
import { bought, sold } from "../game/uiSfx";
import { react, speak } from "../game/voices";
import { ck } from "../i18n";
import { formatTimeLeft } from "../state/hub";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { ItemSprite } from "./ItemSprite";
import { toastOutcome } from "./outcome";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const MANIFEST = manifest as Record<string, string[]>;
const VOICE_DELAY_MS = 380;
const REACT_DELAY_MS = 320;
const rules = merchantsData.rules;

function itemStyle(rarityColor: string): CSSProperties {
  return { "--rarity": rarityColor } as CSSProperties;
}

export function MerchantPortrait({ id, size, className }: { id: string; size?: number; className?: string }) {
  const style = ART_FOLDER;
  if (!(MANIFEST[style] ?? []).includes(`merchant_${id}`)) return <MerchantStandIn size={size} className={className} />;
  return (
    <img
      className={className ? `merchant-portrait ${className}` : "merchant-portrait"}
      src={artUrl(style, `merchant_${id}`)}
      width={size}
      height={size}
      alt=""
      draggable={false}
    />
  );
}

function MerchantStandIn({ size, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className ? `merchant-portrait ${className}` : "merchant-portrait"}
      viewBox="0 0 160 200"
      width={size}
      height={size}
      aria-hidden="true"
    >
      <ellipse cx="80" cy="114" rx="76" ry="82" fill="#3b2418" />
      <ellipse cx="80" cy="114" rx="72" ry="78" fill="#8fa3b0" />
      <ellipse cx="80" cy="144" rx="44" ry="45" fill="#c9d5dc" />
      <circle cx="61" cy="84" r="9" fill="#3b2418" />
      <circle cx="99" cy="84" r="9" fill="#3b2418" />
      <circle cx="58" cy="80" r="3" fill="#fff" />
      <circle cx="96" cy="80" r="3" fill="#fff" />
      <ellipse cx="80" cy="104" rx="9" ry="6" fill="#3b2418" />
      <g stroke="#3b2418" strokeWidth="3" strokeLinecap="round">
        <path d="M66 106 L36 102 M66 114 L36 118 M94 106 L124 102 M94 114 L124 118" />
      </g>
    </svg>
  );
}

function Price({ shells }: { shells: number }) {
  return (
    <span className="trade-price">
      <UiIcon name="shell" size={18} />
      {shells}
    </span>
  );
}

type Tab = "sell" | "buy" | "friends";

export function TradeScreen() {
  const t = useT();
  const close = () => useGame.getState().setTradeOpen(false);
  useBack(true, close);
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const busy = useGame((s) => s.busy);
  const [tab, setTab] = useState<Tab>("sell");

  const merchant = save ? visitorNow(save, now) : null;
  const view = useMemo(() => {
    if (!save || !merchant) return null;
    const id = merchant.id;
    const points = friendshipOf(save, id);
    const level = friendshipLevel(points);
    const thresholds = rules.friendship_levels;
    const orders = ordersOfDay(save, id, now);
    const open = openOrders(save, id, now);
    const ledger = ledgerOf(save, id);
    const stock = stockOfDay(save, id, now).map((e) => ({
      itemId: e.itemId,
      left: stockLeft(save, id, e.itemId, now),
      price: quoteBuy(save, id, e.itemId),
      exclusive: Object.values(merchant.friendship_exclusives ?? {}).includes(e.itemId) && !merchant.stock_pool.some((p) => p.item === e.itemId),
    }));
    const worn = (itemId: string) => wornCount(save.gear, itemId);
    const ids = [...new Set(save.storage.map((r) => r.itemId))];
    const sell = ids
      .filter((itemId) => canSellToMerchant(itemId) && !((ledger.bought[itemId] ?? 0) > 0))
      .map((itemId) => {
        const count = Math.max(0, storageCount(save.storage, itemId) - worn(itemId));
        const one = quoteSale(save, id, itemId, 1, now);
        return { itemId, count, one: one.total, order: one.order, all: quoteSale(save, id, itemId, count, now).total };
      })
      .filter((r) => r.count > 0)
      // сначала заказы дня, потом дороже за штуку
      .sort((a, b) => Number(b.order) - Number(a.order) || b.one - a.one);
    const rewards = friendshipRewards();
    const levels = thresholds.map((from, i) => ({
      level: i + 1,
      from,
      exclusive: merchant.friendship_exclusives?.[String(i + 1)] ?? null,
      reward: rewards.find((r) => r.level === i + 1) ?? null,
    }));
    return {
      id, level, points, maxLevel: thresholds.length, next: thresholds[level] ?? null, levels,
      gift: giftOfDay(save, id, now),
      giftFrom: giftLevel(),
      due: friendshipRewardsDue(save, id),
      orders: orders.map((itemId) => ({ itemId, done: !open.includes(itemId) })),
      stock, sell,
      leaves: formatTimeLeft(visitEndsAt(save, now) - now),
      radio: schedulePreview(save, now),
    };
  }, [save, merchant, now]);

  const voiceId = view?.id ?? null;
  const greeting = voiceId ? t(ck.merchant(voiceId, "greeting")) : "";
  useEffect(() => {
    if (!voiceId) return;
    const timer = window.setTimeout(() => speak(voiceId, greeting), VOICE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [voiceId, greeting]);

  if (!save || !merchant || !view) return null;
  const shells = save.currencies.shells;

  const deal = async (kind: "sell" | "buy", itemId: string, count: number) => {
    const r = await useGame.getState().trade(kind, { merchantId: view.id, itemId, count });
    if (typeof r === "string") return toastOutcome(r);
    if (kind === "buy") bought();
    else sold(r.order);
    window.setTimeout(() => react(view.id, kind === "sell" && r.order ? "thanks" : "happy"), REACT_DELAY_MS);
    const text = kind === "buy" ? t("trade.bought", { shells: r.shells }) : r.order ? t("trade.order_closed", { shells: r.shells }) : t("trade.sold", { shells: r.shells });
    EventBus.emit(GameEvents.Toast, text);
  };

  const name = t(ck.merchant(view.id, "name"));
  const bag = (MANIFEST.ui ?? []).includes(`trade_bag_${view.id}_roll`) ? view.id : rules.first_visitor;
  const rarity = (itemId: string) => itemsData.rarities[getItem(itemId).rarity].color;
  const tabs: [Tab, string][] = [["sell", t("trade.tab_sell")], ["buy", t("trade.tab_buy")], ["friends", t("trade.tab_friends")]];
  const friendsDot = !!view.gift || view.due.length > 0;

  const takeGift = async () => {
    const r = await useGame.getState().merchantGift(view.id);
    if (typeof r === "string") return toastOutcome(r);
    bought();
    window.setTimeout(() => react(view.id, "thanks"), REACT_DELAY_MS);
    EventBus.emit(GameEvents.Toast, t("trade.gift_got", { item: t(ck.item(r.itemId, "name")) }));
  };

  const takeReward = async () => {
    const r = await useGame.getState().friendshipReward(view.id);
    if (typeof r === "string") return toastOutcome(r);
    sold(true);
    window.setTimeout(() => react(view.id, "happy"), REACT_DELAY_MS);
    EventBus.emit(GameEvents.Toast, t("trade.reward_got", { what: rewardText(t, r) }));
  };

  return (
    <div className="trade-screen bag-trade" role="dialog" aria-label={name} style={{
      "--bag-roll": cssUrl(artFile("ui", `trade_bag_${bag}_roll`)),
      "--bag-body": cssUrl(artFile("ui", `trade_bag_${bag}_body`)),
      "--bag-paper": cssUrl("art/ui/paper_letter_wide.webp"),
    } as CSSProperties}>
      <div className="trade-stage">
        <MerchantPortrait id={view.id} className="trade-figure" />
        <div className="trade-top">
          <div className="trade-wallet">
            <span>{t("trade.wallet")}</span>
            <b>
              {shells}
              <UiIcon name="shell" size={22} />
            </b>
            <b>
              {save.currencies.pearls}
              <UiIcon name="pearl" size={22} />
            </b>
          </div>
          <button type="button" className="px-btn trade-close" aria-label={t("common.close")} title={t("common.close")} onClick={close}>
            <UiIcon name="close" size={30} />
          </button>
        </div>
        <p className="trade-bubble">{t("journal.quote", { text: t(ck.merchant(view.id, "greeting")) })}</p>
        <div className="trade-counter" >
          <b>{name}</b>
          <small>
            {t(ck.merchant(view.id, "species"))} · {t("trade.leaves", { time: view.leaves })}
          </small>
        </div>
      </div>

      <div className="trade-body trade-bag">
        <div className="trade-bag-roll">
        {view.orders.length > 0 && (
          <section className="trade-orders" aria-label={t("trade.orders")}>
            <b>{t("trade.orders")}</b>
            <small>{t("trade.order_hint", { mult: rules.wanted_multiplier })}</small>
            <ul>
              {view.orders.map((o) => (
                <li key={o.itemId} className={o.done ? "done" : undefined}>
                  <ItemSprite itemId={o.itemId} size={22} />
                  <span>{t(ck.item(o.itemId, "name"))}</span>
                  {o.done && <small>{t("trade.order_done")}</small>}
                </li>
              ))}
            </ul>
          </section>
        )}

        </div>
        <div className="trade-bag-body">
        <div className="trade-tabs" role="tablist">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "toggle-btn on" : "toggle-btn"} onClick={() => setTab(id)}>
              {label}
              {id === "friends" && friendsDot && <span className="trade-tab-dot" aria-hidden="true" />}
            </button>
          ))}
        </div>

        <div className="trade-scroll">
          {tab === "buy" ? (
            view.stock.every((s) => s.left === 0) ? (
              <p className="trade-empty">{t("trade.stock_empty")}</p>
            ) : (
              <ul className="trade-list">
                {view.stock.map((s) => (
                  <li key={s.itemId} className="trade-row" style={itemStyle(rarity(s.itemId))}>
                    <span className="trade-item">
                      <ItemSprite itemId={s.itemId} size={38} />
                    </span>
                    <span className="trade-name">
                      {t(ck.item(s.itemId, "name"))}
                      <small>
                        {s.left > 0 ? t("trade.left", { count: s.left }) : t("trade.sold_out")}
                        {s.exclusive && <> · {t("trade.exclusive")}</>}
                      </small>
                    </span>
                    <button type="button" className="trade-btn" disabled={busy || s.left === 0 || shells < s.price} onClick={() => void deal("buy", s.itemId, 1)}>
                      <Price shells={s.price} />
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : tab === "sell" ? (
            view.sell.length === 0 ? (
              <p className="trade-empty">{t("trade.nothing_to_sell")}</p>
            ) : (
              <ul className="trade-list">
                {view.sell.map((s) => (
                  <li key={s.itemId} className={s.order ? "trade-row wanted" : "trade-row"} style={itemStyle(rarity(s.itemId))}>
                    <span className="trade-item">
                      <ItemSprite itemId={s.itemId} size={38} />
                    </span>
                    <span className="trade-name">
                      {t(ck.item(s.itemId, "name"))}
                      <small>
                        {t("trade.you_have", { count: s.count })}
                        {s.order && <b className="trade-wanted">{t("trade.in_order")}</b>}
                      </small>
                    </span>
                    <span className="trade-actions">
                      <button type="button" className="trade-btn" disabled={busy} onClick={() => void deal("sell", s.itemId, 1)}>
                        <Price shells={s.one} />
                      </button>
                      {s.count > 1 && (
                        <button type="button" className="trade-btn all" disabled={busy} onClick={() => void deal("sell", s.itemId, s.count)}>
                          {t("trade.sell_all", { count: s.count })}
                          <Price shells={s.all} />
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <FriendshipTab view={view} busy={busy} onGift={() => void takeGift()} onReward={() => void takeReward()} />
          )}
        </div>

        <footer className="trade-radio">
          <span>{t("trade.radio")}:</span>
          <ul>
            {view.radio.map((r) => (
              <li key={r.inDays}>
                <MerchantPortrait id={r.merchantId} size={26} />
                <span>
                  {t(ck.merchant(r.merchantId, "name"))} · {r.inDays === 1 ? t("trade.radio_tomorrow") : t("trade.radio_day", { count: r.inDays })}
                </span>
              </li>
            ))}
          </ul>
        </footer>
        </div>
      </div>
    </div>
  );
}

function rewardText(t: ReturnType<typeof useT>, r: { shells?: number; pearls?: number; items?: string[] }): string {
  const parts: string[] = [];
  if (r.shells) parts.push(t("trade.reward_shells", { count: r.shells }));
  if (r.pearls) parts.push(t("trade.reward_pearls", { count: r.pearls }));
  for (const id of r.items ?? []) parts.push(t(ck.item(id, "name")));
  return parts.join(", ");
}

interface FriendshipView {
  level: number;
  points: number;
  maxLevel: number;
  next: number | null;
  levels: { level: number; from: number; exclusive: string | null; reward: FriendshipReward | null }[];
  gift: string | null;
  giftFrom: number | null;
  due: FriendshipReward[];
}

function FriendshipTab({ view, busy, onGift, onReward }: { view: FriendshipView; busy: boolean; onGift: () => void; onReward: () => void }) {
  const t = useT();
  const prev = view.levels[view.level - 1]?.from ?? 0;
  const progress = view.next === null ? 1 : (view.points - prev) / Math.max(1, view.next - prev);
  const due = view.due.reduce((sum, r) => ({ shells: sum.shells + (r.shells ?? 0), pearls: sum.pearls + (r.pearls ?? 0), items: [...sum.items, ...(r.items ?? [])] }), { shells: 0, pearls: 0, items: [] as string[] });
  return (
    <div className="trade-friends">
      {view.gift && (
        <div className="trade-claim">
          <ItemSprite itemId={view.gift} size={44} />
          <span className="trade-name">
            <b>{t("trade.gift_title")}</b>
            <small>{t("trade.gift_text", { item: t(ck.item(view.gift, "name")) })}</small>
          </span>
          <button type="button" className="trade-btn" disabled={busy} onClick={onGift}>
            {t("trade.gift_take")}
          </button>
        </div>
      )}
      {view.due.length > 0 && (
        <div className="trade-claim">
          <UiIcon name={due.pearls > 0 ? "pearl" : "shell"} size={40} />
          <span className="trade-name">
            <b>{t("trade.reward_title")}</b>
            <small>{t("trade.reward_text", { what: rewardText(t, due) })}</small>
          </span>
          <button type="button" className="trade-btn" disabled={busy} onClick={onReward}>
            {t("trade.reward_take")}
          </button>
        </div>
      )}
      <div className="trade-friends-head">
        <b>{view.level >= view.maxLevel ? t("trade.friendship_max") : t("trade.friendship", { level: view.level, max: view.maxLevel })}</b>
        <span className="trade-bar">
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
        <small>{view.next === null ? t("trade.friend_points_max", { points: view.points }) : t("trade.friend_points", { points: view.points, next: view.next })}</small>
        <small>{t("trade.friend_how", { shells: rules.friendship_per_shells.per, points: rules.friendship_per_shells.points, order: rules.friendship_per_order })}</small>
        {view.giftFrom !== null && view.level < view.giftFrom && <small>{t("trade.gift_locked", { level: view.giftFrom })}</small>}
      </div>
      <ul className="trade-list">
        {view.levels.map((l) => {
          const state = l.level <= view.level ? "got" : l.level === view.level + 1 ? "next" : "locked";
          return (
            <li key={l.level} className={`trade-row friend-level ${state}`}>
              <span className="friend-badge">{l.level}</span>
              <span className="trade-name">
                {t(ck.friendship(l.level))}
                {l.exclusive && (
                  <small className="friend-exclusive">
                    <ItemSprite itemId={l.exclusive} size={22} />
                    {t("trade.friend_exclusive", { item: t(ck.item(l.exclusive, "name")) })}
                  </small>
                )}
                {l.reward && <small className="friend-reward">{t("trade.reward_level", { what: rewardText(t, l.reward) })}</small>}
              </span>
              <small className="friend-state">{state === "got" ? t("trade.friend_got") : t("trade.friend_from", { points: l.from })}</small>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
