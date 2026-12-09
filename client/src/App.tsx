import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { onBackButton } from "./platform/app";
import { setOrientationMode } from "./platform/orientation";
import { PhaserGame } from "./game/PhaserGame";
import { useGame } from "./state/store";
import { useWorldPhase } from "./state/world";
import { panelMaterial, panelVars } from "./ui/panel";
import { BottomBar } from "./ui/BottomBar";
import { Hud } from "./ui/Hud";
import { HubPanel } from "./ui/HubPanel";
import { CleanModal } from "./ui/CleanModal";
import { handleBack } from "./ui/handleBack";
import { DigScreen } from "./ui/DigScreen";
import { useLayout, useOrientationWatch } from "./ui/layout";
import { AccountConflict } from "./ui/Account";
import { ExitConfirm } from "./ui/ExitConfirm";
import { FriendsModal } from "./ui/Friends";
import { ExpeditionPreview } from "./ui/ExpeditionPreview";
import { GearScreen } from "./ui/GearScreen";
import { CrabScreen } from "./ui/CrabScreen";
import { ProgressScreen } from "./ui/ProgressScreen";
import { Journal } from "./ui/Journal";
import { LastSortieModal } from "./ui/LastSortie";
import { LevelUpModal } from "./ui/LevelUp";
import { FoundPanel } from "./ui/FoundPanel";
import { RevisitModal } from "./ui/RevisitModal";
import { ChooseControls, Settings } from "./ui/Modals";
import { NameCrab } from "./ui/NameCrab";
import { PetrosFlight } from "./ui/PetrosFlight";
import { TutorialGuide } from "./ui/TutorialGuide";
import { CloudCurtain, CloudTapBlock } from "./ui/CloudCurtain";
import { SkyLayer } from "./ui/SkyLayer";
import { FpsMeter } from "./ui/FpsMeter";
import { Toast } from "./ui/Toast";
import { TradeScreen } from "./ui/TradeScreen";
import { HostBanner, KnockAsk, VisitScreen } from "./ui/Visit";
import { useVisit } from "./state/visit";
import { useHomeEdit } from "./state/homeEdit";
import { HomeInteract } from "./ui/HomeInteract";
import { PhotoLayer } from "./ui/PhotoMode";
import { usePhotoMode } from "./state/photoMode";
import { ShopScreen } from "./ui/ShopScreen";
import { DailyAutoOpen, DailyCalendar } from "./ui/DailyCalendar";
import { Mailbox } from "./ui/Mailbox";
import { Roulette } from "./ui/Roulette";
import { useDaily } from "./state/daily";
import { WorkshopScreen } from "./ui/WorkshopScreen";
import { useArrival } from "./state/arrival";
import { useT } from "./ui/useT";

const PANEL = panelMaterial();
const PANEL_VARS = panelVars();

export function App() {
  const t = useT();
  const status = useGame((s) => s.status);
  const error = useGame((s) => s.error);
  const needsName = useGame((s) => s.save !== null && s.save.crab.name === null);
  const needsControls = useGame((s) => s.settings.controls === null);
  const settingsOpen = useGame((s) => s.settingsOpen);
  const fpsMeter = useGame((s) => s.settings.fpsMeter);
  const journalOpen = useGame((s) => s.journalOpen);
  const crabOpen = useGame((s) => s.crabOpen);
  const progressTab = useGame((s) => s.progressTab);
  const lastSortieOpen = useGame((s) => s.lastSortieOpen);
  const levelUp = useGame((s) => s.levelUp);
  const foundOpen = useGame((s) => s.foundOpen);
  const friendsOpen = useGame((s) => s.friendsOpen);
  const tradeOpen = useGame((s) => s.tradeOpen);
  const workshopOpen = useGame((s) => s.workshopOpen);
  const shopOpen = useGame((s) => s.shopSection !== null);
  const calendarOpen = useDaily((s) => s.calendar);
  const mailOpen = useDaily((s) => s.mail);
  const rouletteOpen = useDaily((s) => s.roulette);
  const arriving = useArrival((s) => s.playing);
  const hasSortie = useGame((s) => s.sortie !== null);
  const guesting = useVisit((s) => s.guest !== null);
  const screen = useGame((s) => s.screen);
  const homeEditing = useHomeEdit((s) => s.editing) && screen === "home";
  const shooting = usePhotoMode((s) => s.active);
  const load = useGame((s) => s.load);
  const tick = useGame((s) => s.tick);
  const exitAsk = useGame((s) => s.exitAsk);
  const orientation = useLayout((s) => s.orientation);
  const world = useWorldPhase();
  const appRef = useRef<HTMLDivElement>(null);
  useOrientationWatch();

  useLayoutEffect(() => {
    const el = appRef.current;
    if (!el) return;
    const measure = () => useLayout.getState().setApp(el.clientWidth, el.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [status]);

  useEffect(() => onBackButton(handleBack), []);

  useEffect(() => setOrientationMode(screen === "dig" ? "free" : "portrait"), [screen]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [tick]);

  if (status === "loading") return <div className="splash">Scrab</div>;
  if (status === "offline" || status === "error") {
    return (
      <div className="splash error">
        <p>{status === "offline" ? t("app.offline") : t("app.load_error", { error: error ?? "" })}</p>
        <button className="btn-primary" onClick={() => void load()}>
          {t("app.retry")}
        </button>
        {exitAsk && <ExitConfirm />}
      </div>
    );
  }

  const onboarding = needsName || needsControls;

  return (
    <div
      className="app"
      ref={appRef}
      data-orient={orientation}
      data-screen={screen}
      data-phase={world.phase}
      data-weather={world.weather}
      data-panel={PANEL}
      style={PANEL_VARS as CSSProperties}
    >
      <PhaserGame />
      <SkyLayer />
      <CloudCurtain />
      {fpsMeter && <FpsMeter />}
      {!onboarding && !shooting && screen === "dig" && <DigScreen />}
      {!onboarding && !shooting && screen === "home" && guesting && <VisitScreen />}
      {!onboarding && !shooting && screen !== "dig" && !(arriving && screen === "home") && !(guesting && screen === "home") && (
        <>
          {!homeEditing && (
            <div className="top-stack">
              <Hud />
            </div>
          )}
          {screen === "hub" && <HubPanel />}
          <BottomBar />
        </>
      )}
      {!onboarding && !shooting && screen === "home" && !guesting && !homeEditing && <HostBanner />}
      {!onboarding && !shooting && screen === "home" && !homeEditing && <HomeInteract />}
      {!onboarding && !shooting && <KnockAsk />}
      <CloudTapBlock />
      <Toast />
      {exitAsk && <ExitConfirm />}
      {needsName && <NameCrab />}
      {!needsName && needsControls && <ChooseControls />}
      {!onboarding && journalOpen && <Journal />}
      {!onboarding && crabOpen && !hasSortie && <CrabScreen />}
      {!onboarding && progressTab && !hasSortie && <ProgressScreen initial={progressTab} />}
      {!onboarding && friendsOpen && <FriendsModal />}
      {!onboarding && tradeOpen && !hasSortie && <TradeScreen />}
      {!onboarding && workshopOpen && !hasSortie && <WorkshopScreen />}
      {!onboarding && shopOpen && !hasSortie && <ShopScreen />}
      {!onboarding && !hasSortie && <DailyAutoOpen />}
      {!onboarding && calendarOpen && !hasSortie && <DailyCalendar />}
      {!onboarding && rouletteOpen && !hasSortie && <Roulette />}
      {!onboarding && mailOpen && !hasSortie && <Mailbox />}
      {settingsOpen && <Settings />}
      <AccountConflict />
      {!onboarding && lastSortieOpen && <LastSortieModal />}
      {!onboarding && levelUp && !hasSortie && !(arriving && screen === "home") && <LevelUpModal levelUp={levelUp} />}
      {!onboarding && <CleanModal />}
      {!onboarding && foundOpen && hasSortie && screen === "dig" && <FoundPanel />}
      {!onboarding && <ExpeditionPreview />}
      {!onboarding && !hasSortie && <GearScreen />}
      {!onboarding && <RevisitModal />}
      {!onboarding && !guesting && !homeEditing && !shooting && <TutorialGuide />}
      <PetrosFlight />
      {!onboarding && <PhotoLayer />}
    </div>
  );
}
