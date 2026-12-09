import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hasClaimable } from "@scrab/shared/journal";
import { getEvent, getItem, itemsData, statValue } from "@scrab/shared/data";
import { findsLeft } from "@scrab/shared/digsite";
import { foundTotals, siteLayout } from "@scrab/shared/sortie";
import { isHomeBlocked, lessonOfEvent } from "@scrab/shared/tutorial";
import { EventBus, GameEvents } from "../game/EventBus";
import { uiTap } from "../game/sfx";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useDigExit } from "./BottomBar";
import { useLayout } from "./layout";
import { IconButton } from "./IconButton";
import { useT } from "./useT";
import { paperStroke } from "./PaperSheet";
import { SupplyAds, SupplyButton } from "./SupplyAds";
import { PhotoButton } from "./PhotoMode";

function SortiePlate() {
  const t = useT();
  const sortie = useGame((s) => s.sortie);
  const site = useGame((s) => (s.sortie ? s.save?.sites[s.sortie.siteId] : undefined));
  if (!sortie || !site) return null;
  const pct = (sortie.stamina / sortie.maxStamina) * 100;
  const left = findsLeft(siteLayout(site), site, sortie.found);
  return (
    <div className="dig-plate">
      <div className="dig-name">{t(ck.event(getEvent(site.eventId).id, "name"))}</div>
      <div className="dig-finds">{left > 0 ? t("dig.finds_left", { count: left }) : t("dig.finds_none")}</div>
      <div className="stamina" title={t("dig.stamina", { value: sortie.stamina, max: sortie.maxStamina })}>
        <div className="stamina-fill" style={{ width: `${pct}%` }} />
        <span>
          {sortie.stamina}/{sortie.maxStamina}
        </span>
      </div>
    </div>
  );
}

function FoundStrip() {
  const t = useT();
  const sortie = useGame((s) => s.sortie);
  const site = useGame((s) => (s.sortie ? s.save?.sites[s.sortie.siteId] : undefined));
  if (!sortie || !site) return <div className="found" />;
  const found = foundTotals(siteLayout(site), site, sortie.found);
  return (
    <div className="found" title={t("dig.found", { count: found.reduce((n, p) => n + p.count, 0) })}>
      {found.map((p, i) => {
        const def = getItem(p.itemId);
        return (
          <span key={p.itemId} className="found-chip hud-scrap" style={paperStroke(itemsData.rarities[def.rarity].color, i)}>
            {t(ck.item(def.id, "name"))}
            {p.count > 1 && ` x${p.count}`}
          </span>
        );
      })}
    </div>
  );
}

const tailwindShown = new Set<string>();

export function DigScreen() {
  const t = useT();
  const foundOpen = useGame((s) => s.foundOpen);
  const sortie = useGame((s) => s.sortie);
  useEffect(() => {
    if (!sortie?.freeTrip || tailwindShown.has(sortie.id)) return;
    tailwindShown.add(sortie.id);
    EventBus.emit(GameEvents.Toast, t("progress.free_trip"));
  }, [sortie?.id, sortie?.freeTrip, t]);
  const hintsTotal = useGame((s) => (s.save ? statValue("dig_hints", s.save) : 0));
  const claimable = useGame((s) => (s.save ? hasClaimable(s.save) : false));
  const exit = useDigExit();
  const inLesson = useGame((s) => {
    const site = s.sortie && s.save?.sites[s.sortie.siteId];
    return !!site && lessonOfEvent(site.eventId) !== null;
  });
  const homeLocked = useGame((s) => {
    const site = s.sortie && s.save?.sites[s.sortie.siteId];
    const lesson = site && lessonOfEvent(site.eventId);
    return !!lesson && !!s.sortie && isHomeBlocked(lesson, siteLayout(site), site, s.sortie);
  });
  const [supplyOpen, setSupplyOpen] = useState(false);
  const fieldRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = fieldRef.current;
    const app = el?.closest<HTMLElement>(".app");
    if (!el || !app) return;
    const measure = () => {
      const a = app.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      useLayout.getState().setField({ rect: { x: r.left - a.left, y: r.top - a.top, w: r.width, h: r.height }, appW: a.width, appH: a.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(app);
    return () => {
      observer.disconnect();
      useLayout.getState().setField(null);
    };
  }, []);

  const onHint = () => {
    const r = useGame.getState().spendHint();
    if (r && !r.ok && r.reason === "nothing") EventBus.emit(GameEvents.Toast, t("dig.hint_nothing"));
  };

  const onSettings = () => {
    uiTap();
    useGame.getState().setSettingsOpen(true);
  };

  const onJournal = () => {
    uiTap();
    useGame.getState().setJournalOpen(true);
  };

  const onFound = () => {
    uiTap(!foundOpen);
    useGame.getState().setFoundOpen(!foundOpen);
  };

  const onHome = () => {
    uiTap();
    if (homeLocked) {
      EventBus.emit(GameEvents.Toast, t("tutorial_ui.home_locked"));
      return;
    }
    exit.requestHome();
  };

  return (
    <>
      <div className="dig-ui">
        <div className="dig-top">
          <SortiePlate />
          <FoundStrip />
          <div className="dig-tools">
            <span className="dig-journal">
              <IconButton art="journal" label={t("journal.open")} size={40} onClick={onJournal} />
              {claimable && <span className="journal-dot" />}
            </span>
            {/* камера фоторежима: всегда наверху рядом с настройками (дома так же в шапке, ui/Hud.tsx) */}
            <PhotoButton />
            <IconButton icon="gear" label={t("hud.settings")} onClick={onSettings} />
          </div>
        </div>
        <div className="dig-field" ref={fieldRef} />
        <div className="dig-bottom">
          <IconButton icon="pack" label={t("nav.found")} badge={exit.foundCount} active={foundOpen} onClick={onFound} />
          {(hintsTotal > 0 || (sortie?.hints ?? 0) > 0) && (
            <IconButton icon="eye" label={t("dig.hint")} badge={sortie?.hints ?? 0} disabled={(sortie?.hints ?? 0) <= 0} tut="hint" onClick={onHint} />
          )}
          {/* на обучающих вылазках расходников за рекламу нет: обучение без рекламы */}
          {!inLesson && (
            <SupplyButton
              onOpen={() => {
                uiTap();
                setSupplyOpen(true);
              }}
            />
          )}
          <IconButton icon="home" label={t("nav.go_home")} primary muted={homeLocked} tut="home" disabled={exit.busy} onClick={onHome} />
        </div>
      </div>
      {exit.modals}
      {supplyOpen && <SupplyAds onClose={() => setSupplyOpen(false)} />}
    </>
  );
}
