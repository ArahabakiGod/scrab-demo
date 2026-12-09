import { useEffect, useRef, useState } from "react";
import { EventBus, GameEvents } from "../game/EventBus";
import { goHomeJingle } from "../game/sfx";
import { ck, list, t } from "../i18n";
import { findsLeft, remainingCount, uncoveredCells } from "@scrab/shared/digsite";
import { carriedItems, countFate, siteLayout } from "@scrab/shared/sortie";
import { useGame } from "../state/store";
import { useHomeEdit } from "../state/homeEdit";
import { PETROS_LAND_MS, usePetros } from "../state/petros";
import { HomeEditButton, HomeEditor } from "./HomeEditor";
import { IconButton } from "./IconButton";
import { StorageModal } from "./Modals";
import { useFound } from "./FoundPanel";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { useArmed } from "./useArmed";
import { useT } from "./useT";
import { MerchantPortrait } from "./TradeScreen";
import { visitorNow } from "@scrab/shared/merchants";
import { lessonOfEvent } from "@scrab/shared/tutorial";
import { useHub } from "../state/hub";

async function goHome() {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const haul = (useGame.getState().sortie?.found.length ?? 0) > 0 && !reduce;
  if (haul) {
    usePetros.getState().set("land");
    await new Promise((resolve) => window.setTimeout(resolve, PETROS_LAND_MS));
  }
  const r = await useGame.getState().endSortie();
  if (typeof r === "string") {
    usePetros.getState().set("off");
    if (r === "offline" || r === "internal") EventBus.emit(GameEvents.Toast, t("net.sortie_kept"));
    return;
  }
  goHomeJingle();
  usePetros.getState().set(haul || countFate(r, "carried") > 0 ? "carry" : "off");
  const carried = carriedItems(r);
  const total = countFate(r, "carried");
  const names = list(carried.slice(0, 3).map((c) => t(ck.item(c.itemId, "name")))) + (carried.length > 3 ? "…" : "");
  EventBus.emit(GameEvents.Toast, total === 0 ? t("sortie.empty") : t("sortie.carried", { count: total, names }));
  if (r.xp && r.xp.total > 0) EventBus.emit(GameEvents.Toast, t("sortie.xp", { xp: r.xp.total }));
  if (r.xp && r.xp.levelTo > r.xp.levelFrom) useGame.getState().setLevelUp({ from: r.xp.levelFrom, to: r.xp.levelTo });
}

const CONFIRM_DELAY_MS = 1000;

function EnergyAsk({ stamina, max, onGo, onClose }: { stamina: number; max: number; onGo: () => void; onClose: () => void }) {
  const t = useT();
  const ready = useArmed(CONFIRM_DELAY_MS);
  useBack(true, onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalFrame onClose={onClose}>
        <h2>{t("energy_ask.title")}</h2>
        <p>{t("energy_ask.text", { stamina, max })}</p>
        <div className="confirm-actions">
          <button className="btn-primary" onClick={onClose}>
            {t("energy_ask.stay")}
          </button>
          <button className={ready ? "btn-danger" : "btn-danger arming"} disabled={!ready} onClick={onGo}>
            {t("energy_ask.go")}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}

function DustyAsk({ count, onGo, onClose }: { count: number; onGo: () => void; onClose: () => void }) {
  const t = useT();
  const ready = useArmed(CONFIRM_DELAY_MS);
  useBack(true, onClose);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalFrame onClose={onClose}>
        <h2>{t("dusty_ask.title")}</h2>
        <p>{t("dusty_ask.text", { count })}</p>
        <div className="confirm-actions">
          <button className="btn-primary" onClick={onClose}>
            {t("dusty_ask.stay")}
          </button>
          <button className={ready ? "btn-danger" : "btn-danger arming"} disabled={!ready} onClick={onGo}>
            {t("dusty_ask.go")}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}

function AllClearedAsk({ found, onClose }: { found: number; onClose: () => void }) {
  const t = useT();
  useBack(true, onClose);
  const busy = useGame((s) => s.busy);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalFrame onClose={onClose}>
        <h2>{t("cleared.title")}</h2>
        <p>{found > 0 ? t("cleared.text", { count: found }) : t("cleared.text_empty")}</p>
        <div className="confirm-actions">
          <button className="btn-primary" onClick={onClose}>
            {t("cleared.stay")}
          </button>
          <button
            className="btn-primary"
            disabled={busy}
            onClick={() => {
              onClose();
              void goHome();
            }}
          >
            {t("nav.go_home")}
          </button>
        </div>
      </ModalFrame>
    </div>
  );
}

const CLEARED_DELAY_MS = 700;

export function useDigExit() {
  const busy = useGame((s) => s.busy);
  const info = useFound();
  const [energyAsk, setEnergyAsk] = useState(false);
  const [dustyAsk, setDustyAsk] = useState(false);
  const [clearedAsk, setClearedAsk] = useState(false);
  const allFound = useGame((s) => {
    const site = s.sortie && s.save?.sites[s.sortie.siteId];
    return !!site && !!s.sortie && findsLeft(siteLayout(site), site, s.sortie.found) === 0;
  });
  const unfinished = useGame((s) => {
    const site = s.sortie && s.save?.sites[s.sortie.siteId];
    if (!s.sortie || !site) return 0;
    const layout = siteLayout(site);
    const found = s.sortie.found;
    return layout.items.reduce((n, _, idx) => n + (!found.includes(idx) && remainingCount(site, layout, idx) > 0 && uncoveredCells(layout, site, idx).length > 0 ? 1 : 0), 0);
  });
  const cleaning = useGame((s) => s.cleaning);
  const sortieId = useGame((s) => s.sortie?.id ?? null);
  const clearedShownFor = useRef<string | null>(null);
  const stamina = useGame((s) => s.sortie?.stamina ?? 0);
  const maxStamina = useGame((s) => s.sortie?.maxStamina ?? 0);
  const foundCount = info?.count ?? 0;

  useEffect(() => {
    if (!allFound || unfinished > 0 || cleaning !== null || !sortieId || clearedShownFor.current === sortieId) return;
    const timer = window.setTimeout(() => {
      clearedShownFor.current = sortieId;
      setClearedAsk(true);
    }, CLEARED_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [allFound, unfinished, cleaning, sortieId]);

  const inLesson = useGame((s) => {
    const site = s.sortie && s.save?.sites[s.sortie.siteId];
    return !!site && lessonOfEvent(site.eventId) !== null;
  });
  const requestHome = () => (unfinished > 0 ? setDustyAsk(true) : allFound ? setClearedAsk(true) : stamina > 0 && !inLesson ? setEnergyAsk(true) : void goHome());

  const modals = (
    <>
      {energyAsk && (
        <EnergyAsk
          stamina={stamina}
          max={maxStamina}
          onClose={() => setEnergyAsk(false)}
          onGo={() => {
            setEnergyAsk(false);
            void goHome();
          }}
        />
      )}
      {dustyAsk && (
        <DustyAsk
          count={unfinished}
          onClose={() => setDustyAsk(false)}
          onGo={() => {
            setDustyAsk(false);
            void goHome();
          }}
        />
      )}
      {clearedAsk && <AllClearedAsk found={foundCount} onClose={() => setClearedAsk(false)} />}
    </>
  );

  return { busy, foundCount, requestHome, modals };
}

function MerchantButton() {
  const t = useT();
  const id = useGame((s) => (s.save ? visitorNow(s.save, s.now).id : null));
  if (!id) return null;
  return (
    <button className="px-btn merchant-btn" aria-label={t("trade.open", { name: t(ck.merchant(id, "name")) })} title={t("trade.open", { name: t(ck.merchant(id, "name")) })} onClick={() => useGame.getState().setTradeOpen(true)}>
      <MerchantPortrait id={id} size={46} />
    </button>
  );
}

function IslandButton() {
  const t = useT();
  const view = useHub((s) => s.view);
  const region = useHub((s) => s.region);
  if (view !== "island") return null;
  return <IconButton art="map" label={t("nav.map")} size={44} onClick={() => region && useHub.getState().openRegion(region)} />;
}

export function BottomBar() {
  const t = useT();
  const screen = useGame((s) => s.screen);
  const goTo = useGame((s) => s.goTo);
  const [storageOpen, setStorageOpen] = useState(false);
  const editing = useHomeEdit((s) => s.editing);
  useEffect(() => {
    if (screen !== "home") useHomeEdit.getState().setEditing(false);
  }, [screen]);
  if (screen === "dig") return null;
  if (screen === "home" && editing) return <HomeEditor />;

  return (
    <>
      <nav className="bottom-bar ui-panel">
        {}
        {screen === "hub" ? (
          <IconButton art="pack" label={t("gear.title")} size={42} tut="gear" onClick={() => useGame.getState().setGearOpen(true)} />
        ) : (
          <IconButton art="chest" label={t("nav.storage")} size={42} tut="storage" onClick={() => setStorageOpen(true)} />
        )}
        {screen === "home" && <HomeEditButton />}
        {screen === "home" && <MerchantButton />}
        {screen === "hub" && <IslandButton />}
        {screen === "home" ? (
          <IconButton art="map" label={t("nav.map")} size={48} tut="map" onClick={() => goTo("hub")} />
        ) : (
          <IconButton icon="home" label={t("nav.home")} size={44} onClick={() => goTo("home")} />
        )}
      </nav>
      {storageOpen && <StorageModal onClose={() => setStorageOpen(false)} />}
    </>
  );
}
