import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from "react";
import {
  eventsData, getItem, itemsData, merchantsData, type ItemTag, type JournalSectionId, type RewardDef,
} from "@scrab/shared/data";
import { parseShape } from "@scrab/shared/grid-pack";
import {
  claimableRewards, groundCleared, groundFill, isEntryOpen, journalEntries, regionFinds, regionFound, regionGrounds, sectionProgress, sectionRewards, JOURNAL_SECTIONS,
} from "@scrab/shared/journal";
import { getHubRegion } from "@scrab/shared/hub";
import { donateBlock, hasDonatable, setComplete, setOfItem, setProgress } from "@scrab/shared/collections";
import { achievementProgress, achievements, claimableTiers, hasClaimableAchievement } from "@scrab/shared/achievements";
import type { ItemSetDef } from "@scrab/shared/data";
import { EventBus, GameEvents } from "../game/EventBus";
import manifest from "../game/artManifest.json";
import { bookClose, reward } from "../game/uiSfx";
import { ck, list, num } from "../i18n";
import { useGame } from "../state/store";
import { toastOutcome } from "./outcome";
import { useBack } from "./backStack";
import { useT } from "./useT";
import { GroundChip } from "./GroundChip";
import { hasItemSprite, ItemSprite } from "./ItemSprite";
import { MerchantPortrait } from "./TradeScreen";
import { regionPostcard } from "./HubPanel";
import { UiIcon } from "./UiIcon";
import { paperStroke } from "./PaperSheet";
import { artUrl, artFile, ART_FOLDER } from "../game/artUrl";
import { cssUrl } from "./assetUrl";

const MANIFEST = manifest as Record<string, string[]>;

const CLOSE_MS = 260;
type JournalTab = JournalSectionId | "sets" | "achievements" | "rewards";
const TABS: JournalTab[] = [...JOURNAL_SECTIONS, "sets", "achievements", "rewards"];


const STROKE_COLOR = { ground: "#c9a46a", npc: "#e39a7e", region: "#8fc49a" };

const TAB_ART = { item: "scallop_shell", ground: "limestone", npc: "turtle", set: "nautilus_shell", achievement: "decor_trophy_shell" };

function TabIcon({ section }: { section: JournalTab }) {
  if (section === "rewards") return <UiIcon name="pearl" size={30} />;
  if (section === "items") return <ItemSprite itemId={TAB_ART.item} size={30} />;
  if (section === "ground") return <GroundChip id={TAB_ART.ground} size={26} />;
  if (section === "region") return <UiIcon name="map" size={30} />;
  if (section === "sets") return <ItemSprite itemId={TAB_ART.set} size={30} />;
  if (section === "achievements") return <ItemSprite itemId={TAB_ART.achievement} size={30} />;
  return <MerchantPortrait id={TAB_ART.npc} size={32} />;
}

export function JournalIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3 H18 a1 1 0 0 1 1 1 V20 a1 1 0 0 1 -1 1 H5 Z" />
      <path d="M8 3 V21" />
      <path d="M11 8 H16 M11 11 H15" strokeLinecap="round" />
    </svg>
  );
}


function rarityColor(itemId: string): string {
  return itemsData.rarities[getItem(itemId).rarity].color;
}

function ShapeArt({ itemId, size }: { itemId: string; size: number }) {
  const cells = parseShape(getItem(itemId).shape);
  const w = Math.max(...cells.map((c) => c.x)) + 1;
  const h = Math.max(...cells.map((c) => c.y)) + 1;
  const unit = size / Math.max(w, h, 2);
  const color = rarityColor(itemId);
  return (
    <svg viewBox={`0 0 ${w * unit} ${h * unit}`} width={w * unit} height={h * unit} aria-hidden="true">
      {cells.map((c) => (
        <rect key={`${c.x},${c.y}`} x={c.x * unit + 2} y={c.y * unit + 2} width={unit - 4} height={unit - 4} rx={unit * 0.18} fill="#fffaf0" stroke={color} strokeWidth={Math.max(2, unit * 0.1)} />
      ))}
    </svg>
  );
}

function RegionArt({ id, size }: { id: string; size: number }) {
  const art = regionPostcard(id);
  return <img className="j-region-art" src={art.src} style={{ width: Math.round(size * 1.5), height: size, objectPosition: art.objectPosition }} alt="" draggable={false} />;
}

function GroundArt({ id, size }: { id: string; size: number }) {
  return <GroundChip id={id} size={size} />;
}

function NpcArt({ id, size }: { id: string; size: number }) {
  const t = useT();
  const style = ART_FOLDER;
  if ((MANIFEST.ui ?? []).includes(`portrait_${id}`)) return <img className="j-npc-portrait" src={artUrl("ui", `portrait_${id}`)} width={size} height={size} alt="" draggable={false} />;
  const isMerchant = merchantsData.merchants.some((m) => m.id === id);
  if (isMerchant && (MANIFEST[style] ?? []).includes(`merchant_${id}`)) return <MerchantPortrait id={id} size={size} />;
  return <span className="j-npc-face" style={{ width: size, height: size, fontSize: size * 0.45 }}>{npcName(t, id).slice(0, 1)}</span>;
}

type T = ReturnType<typeof useT>;

function npcName(t: T, id: string): string {
  return merchantsData.merchants.some((m) => m.id === id) ? t(ck.merchant(id, "name")) : t(ck.npc(id, "name"));
}

function entryName(t: T, section: JournalSectionId, id: string): string {
  if (section === "items") return t(ck.item(id, "name"));
  if (section === "ground") return t(ck.ground(id, "name"));
  if (section === "region") return t(ck.region(id, "name"));
  return npcName(t, id);
}

function EntryArt({ section, id, size }: { section: JournalSectionId; id: string; size: number }) {
  const style = ART_FOLDER;
  if (section === "items") return hasItemSprite(style, id) ? <ItemSprite itemId={id} size={size} /> : <ShapeArt itemId={id} size={size} />;
  if (section === "ground") return <GroundArt id={id} size={size} />;
  if (section === "region") return <RegionArt id={id} size={size} />;
  return <NpcArt id={id} size={size} />;
}


export function rewardText(t: T, r: RewardDef): string {
  const parts: string[] = [];
  if (r.shells) parts.push(`${t(ck.resource("shells"))} ×${num(r.shells)}`);
  if (r.pearls) parts.push(`${t(ck.resource("pearls"))} ×${num(r.pearls)}`);
  for (const id of r.items ?? []) parts.push(t(ck.item(id, "name")));
  for (const id of r.profile ?? []) parts.push(t("journal.ach_title", { name: t(ck.profile(id)) }));
  return list(parts);
}

function Rewards({ section }: { section: JournalSectionId }) {
  const t = useT();
  const save = useGame((s) => s.save);
  if (!save) return null;
  const ready = claimableRewards(save, section);
  const next = sectionRewards(section).find((r) => !save.journal.claimed.includes(`${section}@${r.at}`) && !ready.includes(r));

  const claim = async (at: number) => {
    const r = await useGame.getState().claimJournalReward(section, at);
    if (r === "ok") {
      reward();
      EventBus.emit(GameEvents.Toast, t("journal.reward_claimed"));
    } else toastOutcome(r);
  };

  return (
    <div className="j-rewards">
      {ready.map((r) => (
        <button key={r.at} className="j-claim" onClick={() => void claim(r.at)}>
          {t("journal.reward_claim")}: {rewardText(t, r)}
        </button>
      ))}
      {next && (
        <p className="j-next-reward">
          {t("journal.reward_next", { percent: Math.round(next.at * 100) })}: {rewardText(t, next)}
        </p>
      )}
    </div>
  );
}


function SectionPage({ section, onOpen, focus }: { section: JournalSectionId; onOpen: (id: string) => void; focus?: string | null }) {
  const t = useT();
  const save = useGame((s) => s.save);
  const focusRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "center" });
  }, [focus]);
  if (!save) return null;
  const { open, total } = sectionProgress(save, section);
  return (
    <div className="j-section">
      <h2 className="j-hand j-title">{t(`journal.tab.${section}`)}</h2>
      <p className="j-hand j-progress">
        {section === "ground" ? t("journal.progress_percent", { percent: Math.round((open / total) * 100) }) : t("journal.progress", { open, total })}
      </p>
      <div className="j-grid">
        {journalEntries(section).map((id, i) => {
          const known = isEntryOpen(save, section, id);
          const stroke = section === "items" ? rarityColor(id) : STROKE_COLOR[section];
          const lockedHint = section === "region" ? t("journal.region_locked_hint") : t("journal.locked_hint");
          return (
            <button
              key={id}
              ref={id === focus ? focusRef : undefined}
              className={["j-card", !known && "locked", id === focus && "focus", section === "region" && "region"].filter(Boolean).join(" ")}
              disabled={!known}
              onClick={() => onOpen(id)}
              title={known ? entryName(t, section, id) : lockedHint}
              style={known ? paperStroke(stroke, i) : undefined}
            >
              <span className="j-card-art">{known ? <EntryArt section={section} id={id} size={48} /> : <span className="j-unknown j-hand">?</span>}</span>
              <span className="j-card-name j-hand">{known ? entryName(t, section, id) : t("journal.locked")}</span>
              {!known && id === focus && <span className="j-card-hint j-hand">{lockedHint}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Fact({ label, children, tilt = 0 }: { label: string; children: ReactNode; tilt?: number }) {
  return (
    <p className="j-fact j-hand" style={{ transform: `rotate(${tilt}deg)` }}>
      <span className="j-fact-label">{label}:</span> {children}
    </p>
  );
}

function whereList(t: T, eventIds: string[]): string {
  return eventIds.length === 0 ? t("journal.nowhere") : list(eventIds.map((id) => t(ck.event(id, "name"))));
}

function ItemFacts({ id }: { id: string }) {
  const t = useT();
  const it = getItem(id);
  const events = eventsData.events.filter((e) => !e.dev && !e.scripted && (e.loot.some((l) => l.item === id) || e.guaranteed?.includes(id))).map((e) => e.id);
  const set = itemsData.sets.find((s) => s.items.includes(id));
  return (
    <>
      <Fact label={t("journal.f.rarity")} tilt={-1}>
        <span style={{ color: rarityColor(id) }}>{t(ck.rarity(it.rarity))}</span>
      </Fact>
      <Fact label={t("journal.f.category")} tilt={0.6}>{t(ck.category(it.category))}</Fact>
      <Fact label={t("journal.f.value")} tilt={-0.4}>{t(ck.resource("shells"))} ×{num(it.value)}</Fact>
      <Fact label={t("journal.f.where")} tilt={0.8}>{whereList(t, events)}</Fact>
      {set && <Fact label={t("journal.f.set")} tilt={-0.8}>{t(ck.set(set.id, "name"))}</Fact>}
      {set && <SetDonate itemId={id} />}
    </>
  );
}

function DonateButton({ itemId }: { itemId: string }) {
  const t = useT();
  const busy = useGame((s) => s.busy);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  const give = async () => {
    if (!armed) return setArmed(true);
    setArmed(false);
    const r = await useGame.getState().donateToCollection(itemId);
    if (typeof r === "string") return toastOutcome(r);
    reward();
    const set = setOfItem(itemId)!;
    EventBus.emit(
      GameEvents.Toast,
      r.completed ? t("journal.set_completed", { name: t(ck.set(set.id, "name")), text: t(ck.set(set.id, "bonus")) }) : t("journal.set_given", { xp: r.xp }),
    );
  };
  return (
    <button type="button" className={armed ? "j-claim j-donate armed" : "j-claim j-donate"} disabled={busy} onClick={() => void give()}>
      {armed ? t("journal.set_confirm") : t("journal.set_donate")}
    </button>
  );
}

function SetDonate({ itemId }: { itemId: string }) {
  const t = useT();
  const save = useGame((s) => s.save);
  if (!save) return null;
  const block = donateBlock(save, itemId);
  if (block === "already_donated") return <p className="j-hand j-set-state">{t("journal.set_donated")}</p>;
  if (block === null) return <DonateButton itemId={itemId} />;
  return null;
}

function SetCard({ set }: { set: ItemSetDef }) {
  const t = useT();
  const save = useGame((s) => s.save);
  if (!save) return null;
  const rows = setProgress(save, set);
  const done = setComplete(save, set);
  return (
    <section className={done ? "j-set done" : "j-set"}>
      <h3 className="j-hand">{t(ck.set(set.id, "name"))}</h3>
      <p className="j-hand j-progress">
        {done ? t("journal.set_done") : t("journal.set_progress", { done: rows.filter((r) => r.donated).length, total: rows.length })}
        {" · "}
        {t("journal.set_bonus", { text: t(ck.set(set.id, "bonus")) })}
      </p>
      <div className="j-grid">
        {rows.map((r, i) => {
          const known = isEntryOpen(save, "items", r.itemId) || r.have > 0;
          return (
            <div key={r.itemId} className={["j-card", !known && "locked", r.donated && "donated"].filter(Boolean).join(" ")} style={known ? paperStroke(rarityColor(r.itemId), i) : undefined}>
              <span className="j-card-art">{known ? <EntryArt section="items" id={r.itemId} size={48} /> : <span className="j-unknown j-hand">?</span>}</span>
              <span className="j-card-name j-hand">{known ? t(ck.item(r.itemId, "name")) : t("journal.locked")}</span>
              {r.donated ? (
                <small className="j-hand j-set-state">{t("journal.set_donated")}</small>
              ) : r.have > 0 ? (
                <DonateButton itemId={r.itemId} />
              ) : (
                known && <small className="j-hand j-set-state">{t("journal.set_missing")}</small>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AchievementRow({ id }: { id: string }) {
  const t = useT();
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  if (!save) return null;
  const def = achievements().find((a) => a.id === id)!;
  const p = achievementProgress(save, def);
  const ready = claimableTiers(save, def);
  const goal = p.next ?? def.tiers[def.tiers.length - 1]!.at;
  const prev = p.reached > 0 ? def.tiers[p.reached - 1]!.at : 0;
  const share = p.next === null ? 1 : Math.max(0, Math.min(1, (p.value - prev) / Math.max(1, goal - prev)));
  const tierName = (i: number) => (def.tiers.length === 1 ? t("journal.ach_tier_one") : t(`journal.ach_tier_${Math.min(i, 2)}` as "journal.ach_tier_0"));
  const claim = async () => {
    const r = await useGame.getState().claimAchievement(id);
    if (typeof r === "string") return toastOutcome(r);
    reward();
    EventBus.emit(GameEvents.Toast, t("journal.ach_claimed", { what: rewardText(t, r) }));
  };
  return (
    <li className={p.next === null && ready.length === 0 ? "j-ach done" : "j-ach"}>
      <div className="j-ach-head">
        <b className="j-hand">{t(ck.achievement(id, "name"))}</b>
        <span className="j-ach-medals">
          {def.tiers.map((_, i) => (
            <span key={i} className={["j-medal", `tier-${Math.min(i, 2)}`, i < p.reached && "got"].filter(Boolean).join(" ")} title={tierName(i)} />
          ))}
        </span>
      </div>
      <small className="j-hand">{t(ck.achievement(id, "desc"), { count: num(goal) })}</small>
      <span className="trade-bar">
        <span style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
      <div className="j-ach-foot">
        <small className="j-hand">
          {p.next === null ? t("journal.ach_done") : t("journal.ach_progress", { value: num(Math.min(p.value, goal)), next: num(goal) })}
          {p.next !== null && <> · {tierName(p.reached)}: {rewardText(t, def.tiers[p.reached]!.reward)}</>}
        </small>
        {ready.length > 0 && (
          <button type="button" className="j-claim j-donate" disabled={busy} onClick={() => void claim()}>
            {t("journal.ach_claim")}
          </button>
        )}
      </div>
    </li>
  );
}

function AchievementsPage() {
  const t = useT();
  const save = useGame((s) => s.save);
  if (!save) return null;
  const rank = (id: string) => {
    const def = achievements().find((a) => a.id === id)!;
    if (claimableTiers(save, def).length > 0) return 0;
    return achievementProgress(save, def).next === null ? 2 : 1;
  };
  const ids = achievements().map((a) => a.id).sort((a, b) => rank(a) - rank(b));
  return (
    <div className="j-section j-achievements">
      <h2 className="j-hand j-title">{t("journal.tab.achievements")}</h2>
      <p className="j-hand j-progress">{t("journal.ach_lead")}</p>
      <ul className="j-ach-list">{ids.map((id) => <AchievementRow key={id} id={id} />)}</ul>
    </div>
  );
}

function SetsPage() {
  const t = useT();
  return (
    <div className="j-section j-sets">
      <h2 className="j-hand j-title">{t("journal.tab.sets")}</h2>
      <p className="j-hand j-progress">{t("journal.sets_lead")}</p>
      {itemsData.sets.map((set) => <SetCard key={set.id} set={set} />)}
    </div>
  );
}

function GroundFacts({ id }: { id: string }) {
  const t = useT();
  const save = useGame((s) => s.save);
  const g = eventsData.ground[id]!;
  const events = eventsData.events.filter((e) => !e.dev && !e.scripted && e.ground[id]).map((e) => e.id);
  return (
    <>
      <Fact label={t("journal.f.hardness")} tilt={-1}>{t("journal.hits", { count: g.hardness })}</Fact>
      <Fact label={t("journal.f.where")} tilt={0.7}>{id === "sand" ? t("journal.everywhere") : whereList(t, events)}</Fact>
      {save && <Fact label={t("journal.f.cleared")} tilt={-0.5}>{num(groundCleared(save, id))}</Fact>}
      {save && <Fact label={t("journal.f.fill")} tilt={0.5}>{Math.round(groundFill(save, id) * 100)}%</Fact>}
    </>
  );
}

function NpcFacts({ id }: { id: string }) {
  const t = useT();
  const m = merchantsData.merchants.find((x) => x.id === id);
  if (!m) return <Fact label={t("journal.f.species")} tilt={-1}>{t(ck.npc(id, "species"))}</Fact>;
  const likes = (Object.entries(m.affinity) as [ItemTag, number][]).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([tag]) => t(ck.tag(tag)));
  return (
    <>
      <Fact label={t("journal.f.species")} tilt={-1}>{t(ck.merchant(id, "species"))}</Fact>
      <Fact label={t("journal.f.likes")} tilt={0.6}>{list(likes)}</Fact>
      <Fact label={t("journal.f.says")} tilt={-0.5}>{t("journal.quote", { text: t(ck.merchant(id, "greeting")) })}</Fact>
    </>
  );
}

function RegionFacts({ id }: { id: string }) {
  const t = useT();
  const save = useGame((s) => s.save);
  const region = getHubRegion(id);
  const grounds = regionGrounds(id);
  const finds = regionFinds(id);
  const found = save ? finds.filter((f) => save.discovered.includes(f)) : [];
  const count = save ? regionFound(save, id) : { found: 0, total: finds.length };
  return (
    <>
      <Fact label={t("journal.f.merchant")} tilt={-1}>
        {region.merchant ? (
          <span className="j-inline">
            <MerchantPortrait id={region.merchant} size={26} />
            {t(ck.merchant(region.merchant, "name"))}
          </span>
        ) : t("journal.nowhere")}
      </Fact>
      <Fact label={t("journal.f.grounds")} tilt={0.6}>
        {grounds.length === 0 ? t("journal.nowhere") : (
          <span className="j-inline">
            {grounds.map((g) => <GroundChip key={g} id={g} size={20} />)}
            {list(grounds.map((g) => t(ck.ground(g, "name"))))}
          </span>
        )}
      </Fact>
      <Fact label={t("journal.f.finds")} tilt={-0.4}>
        {finds.length === 0 ? t("journal.nowhere") : t("journal.found", { found: count.found, total: count.total })}
      </Fact>
      {found.length > 0 && (
        <div className="j-region-finds">
          {found.map((f) => (
            <span key={f} className="j-region-find" title={t(ck.item(f, "name"))}>
              {hasItemSprite(ART_FOLDER, f) ? <ItemSprite itemId={f} size={30} /> : <ShapeArt itemId={f} size={30} />}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function entryNote(t: T, section: JournalSectionId, id: string): string {
  if (section === "items") return getItem(id).journal ? t(ck.item(id, "journal")) : t(ck.item(id, "desc"));
  if (section === "ground") return t(ck.ground(id, "journal"));
  if (section === "region") return t(ck.region(id, "journal"));
  return merchantsData.merchants.some((m) => m.id === id) ? t(ck.merchant(id, "journal")) : t(ck.npc(id, "journal"));
}

function EntryPage({ section, id, onBack }: { section: JournalSectionId; id: string; onBack: () => void }) {
  const t = useT();
  return (
    <div className="j-entry">
      <button className="j-back j-hand" onClick={onBack}>
        ← {t("journal.back")}
      </button>
      <div className={section === "region" ? "j-entry-top region" : "j-entry-top"}>
        <div className={section === "region" ? "j-photo wide" : "j-photo"}>
          <span className="j-tape left" />
          <span className="j-tape right" />
          <EntryArt section={section} id={id} size={section === "region" ? 96 : 104} />
        </div>
        <svg className="j-arrow" viewBox="0 0 60 40" aria-hidden="true">
          <path d="M58 30 Q30 38 8 12" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M8 12 L10 24 M8 12 L19 15" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
        <h2 className="j-hand j-entry-name">{entryName(t, section, id)}</h2>
      </div>
      <div className="j-facts">
        {section === "items" && <ItemFacts id={id} />}
        {section === "ground" && <GroundFacts id={id} />}
        {section === "npc" && <NpcFacts id={id} />}
        {section === "region" && <RegionFacts id={id} />}
      </div>
      <div className="j-note j-hand">
        <span className="j-note-label">{t("journal.notes")}</span>
        <p>{entryNote(t, section, id)}</p>
      </div>
    </div>
  );
}


function RewardsPage() {
  const t = useT();
  const save = useGame((s) => s.save);
  if (!save) return null;
  return <div className="j-reward-page">
    <h2 className="j-hand j-title">{t("journal.rewards_title")}</h2>
    {!JOURNAL_SECTIONS.some((s) => claimableRewards(save, s).length) && <p>{t("journal.rewards_empty")}</p>}
    {JOURNAL_SECTIONS.map((section) => <section key={section} className="j-reward-section">
      <h3 className="j-hand">{t(`journal.tab.${section}`)}</h3>
      <Rewards section={section} />
    </section>)}
  </div>;
}

export function Journal() {
  const t = useT();
  const save = useGame((s) => s.save);
  const target = useGame.getState().journalTarget;
  const [section, setSection] = useState<JournalTab>(target?.section ?? "items");
  const targetOpen = !!target && !!save && isEntryOpen(save, target.section, target.id);
  const [entry, setEntry] = useState<string | null>(targetOpen ? target!.id : null);
  const focus = target && !targetOpen ? target.id : null;
  const [closing, setClosing] = useState(false);

  const close = () => {
    if (closing) return;
    bookClose();
    setClosing(true);
    setTimeout(() => useGame.getState().setJournalOpen(false), CLOSE_MS);
  };

  useBack(true, () => (entry ? setEntry(null) : close()));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!save) return null;

  return (
    <div className={closing ? "journal-backdrop closing" : "journal-backdrop"} onClick={close}>
      <div className="journal-book" style={{ "--bookmark": cssUrl(artFile("ui", "ui_bookmark")) } as CSSProperties} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t("journal.title")}>
        <div className="journal-cover" aria-hidden="true">
          <span className="journal-cover-title j-hand">{t("journal.title")}</span>
        </div>
        <div className="journal-page">
          <button className="journal-close" onClick={close} aria-label={t("journal.close")}>
            <UiIcon name="close" size={34} />
          </button>
          {section === "rewards" ? <RewardsPage /> : section === "sets" ? <SetsPage /> : section === "achievements" ? <AchievementsPage /> : entry ? (
            <EntryPage section={section} id={entry} onBack={() => setEntry(null)} />
          ) : (
            <SectionPage section={section} onOpen={setEntry} focus={section === target?.section ? focus : null} />
          )}
        </div>
        <nav className="journal-tabs">
          {TABS.map((s) => (
            <button
              key={s}
              className={s === section ? `journal-tab tab-${s} active` : `journal-tab tab-${s}`}
              onClick={() => {
                setSection(s);
                setEntry(null);
              }}
              aria-label={t(`journal.tab.${s}`)}
              title={t(`journal.tab.${s}`)}
            >
              <TabIcon section={s} />
              {s === "rewards" && JOURNAL_SECTIONS.some((id) => claimableRewards(save, id).length > 0) && <span className="journal-dot" />}
              {s === "sets" && hasDonatable(save) && <span className="journal-dot" />}
              {s === "achievements" && hasClaimableAchievement(save) && <span className="journal-dot" />}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
