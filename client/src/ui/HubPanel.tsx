import { getHubNode, getHubRegion, homeRegion, hubNodeState, hubRegions, hubRegionState } from "@scrab/shared/hub";
import { ck } from "../i18n";
import { hubNodeName, useHub } from "../state/hub";
import { useGame } from "../state/store";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBack } from "./backStack";
import { MerchantPortrait } from "./TradeScreen";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";
import { useLayout } from "./layout";
import { toastOutcome } from "./outcome";
import { useVisit } from "../state/visit";

const POSTCARD_FOCUS_Y: Readonly<Record<string, number>> = { volcano: 10, lighthouse: 30, wreck: 10 };

export function regionPostcard(id: string): { src: string; objectPosition: string } {
  return { src: `${import.meta.env.BASE_URL}art/map/postcard_${id}.webp`, objectPosition: `50% ${POSTCARD_FOCUS_Y[id] ?? 50}%` };
}

function RegionCard({ id }: { id: string }) {
  const t = useT();
  const save = useGame((s) => s.save);
  const [postcard, setPostcard] = useState(true);
  const cardRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const measure = () => useLayout.getState().setIslandCard({ id, top: card.getBoundingClientRect().top });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      useLayout.getState().setIslandCard(null);
    };
  }, [id]);
  if (!save) return null;
  const region = getHubRegion(id);
  const state = hubRegionState(save, region);
  const art = regionPostcard(id);
  return (
    <aside ref={cardRef} className="hub-card region-card" onPointerDown={(e) => e.stopPropagation()}>
      {postcard && (
        <img className="region-postcard" src={art.src} style={{ objectPosition: art.objectPosition }} alt="" draggable={false} onError={() => setPostcard(false)} />
      )}
      <button className="region-journal" aria-label={t("map.region_journal")} title={t("map.region_journal")} onClick={() => useGame.getState().openJournalEntry("region", id)}>
        <UiIcon name="journal" size={30} />
      </button>
      <div className="hub-card-text">
        <h3>{t(ck.region(id, "name"))}</h3>
        <p>{t(ck.region(id, "desc"))}</p>
        {region.merchant && (
          <p className="region-merchant">
            <MerchantPortrait id={region.merchant} size={30} />
            {t("map.region_merchant", { name: t(ck.merchant(region.merchant, "name")) })}
          </p>
        )}
        {state.status === "locked" && <p className="region-lock">{t("map.locked", { level: state.unlockLevel })}</p>}
        {state.status === "soon" && <p className="region-lock">{t("map.region_soon")}</p>}
      </div>
      {state.status === "open" && (
        <button className="btn-primary" onClick={() => useHub.getState().openRegion(id)}>
          {t("map.region_go")}
        </button>
      )}
    </aside>
  );
}

function HubBackButton() {
  const t = useT();
  const covered = useGame((s) => s.workshopOpen || s.tradeOpen || s.shopSection !== null);
  const save = useGame((s) => s.save);
  const seen = useGame((s) => s.settings.seenRegions);
  const home = save ? homeRegion(save).id : null;
  const fresh = save !== null && hubRegions().some((r) => r.id !== home && !seen.includes(r.id) && hubRegionState(save, r).status === "open");
  if (covered) return null;
  return (
    <button className="hub-back" data-tut="hub-back" onPointerDown={(e) => e.stopPropagation()} onClick={() => useHub.getState().openIsland()}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span>{t("map.back_island")}</span>
      {fresh && <b className="hub-back-badge">!</b>}
    </button>
  );
}

export function HubPanel() {
  const view = useHub((s) => s.view);
  return (
    <>
      {view === "region" && <HubBackButton />}
      <HubCard />
    </>
  );
}

function HubCard() {
  const t = useT();
  const view = useHub((s) => s.view);
  const region = useHub((s) => s.region);
  const selected = useHub((s) => s.selected);
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  useBack(view === "island" && region !== null, () => useHub.getState().openRegion(region!));
  useBack(selected !== null, () => useHub.getState().select(null));
  useEffect(() => () => useHub.setState({ view: "region", selected: null, switched: false }), []);
  if (!save || !selected) return null;
  if (view === "island") return selected ? <RegionCard key={selected} id={selected} /> : null;

  let title = "";
  let lines: string[] = [];
  let action: { label: string; run: () => void } | null = null;
  let idle = "";

  const node = getHubNode(selected);
  const state = hubNodeState(save, node, now);
  title = hubNodeName(node);
  if (state.kind === "home") {
    if (state.locked) idle = t("map.locked", { level: state.unlockLevel });
    else {
      lines = [t(ck.home(state.home.id, "desc"))];
      action = { label: t("map.to_home"), run: () => useGame.getState().goTo("home") };
    }
  } else if (state.kind === "zone") {
    if (state.status === "locked") idle = t("map.locked", { level: state.unlockLevel });
  } else if (state.kind === "workshop") {
    if (state.locked) idle = t("map.locked", { level: state.unlockLevel });
  } else if (state.kind === "friend_home") {
    const host = t(ck.merchant(state.merchant, "name"));
    lines = [t("map.friend_home_text", { name: host })];
    if (!state.open) idle = t("map.friend_locked", { name: host, level: state.friendship });
    else action = { label: t("map.to_friend"), run: () => void toastOutcome(useVisit.getState().enterNpc(state.merchant)) };
  } else {
    idle = t("map.soon_text");
  }

  return (
    <aside className="hub-card" onPointerDown={(e) => e.stopPropagation()}>
      <div className="hub-card-text">
        <h3>{title}</h3>
        {(idle ? [idle] : lines).map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
      {action ? (
        <button className="btn-primary" onClick={action.run}>
          {action.label}
        </button>
      ) : (
        <span className="hub-card-idle">{idle && selected && getHubNode(selected).status === "soon" ? t("map.soon") : ""}</span>
      )}
    </aside>
  );
}
