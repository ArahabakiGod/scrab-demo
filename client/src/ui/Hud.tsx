import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { hasClaimable } from "@scrab/shared/journal";
import { hasClaimableAchievement } from "@scrab/shared/achievements";
import { canLearnAnyPerk } from "@scrab/shared/progress";
import { canClaimDaily, rouletteFreeLeft } from "@scrab/shared/daily";
import { hasMail } from "@scrab/shared/mail";
import { useDaily } from "../state/daily";
import { msToNextPoint, travelEnergyParams } from "@scrab/shared/energy";
import { ck, compact } from "../i18n";
import { selectTravelEnergy, useGame } from "../state/store";
import { LastSortieButton } from "./LastSortie";
import { PhotoStatusButton } from "./PhotoMode";
import { UiIcon, type UiIconName } from "./UiIcon";
import { useT } from "./useT";
import { WeatherChip } from "./WeatherChip";
import { useSocialDue } from "./Mail";

const STAT_ICON = 24;
const ENERGY_ICON = 28;
const SIDE_ICON = 36;
const PHOTO_ICON = 26;
const GEAR_ICON = 26;
const CRAB_ICON = 28;
const ENERGY_TIP_MS = 5000;

function formatMs(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function Stat({ icon, title, shop, onTap, large = false, children }: { icon: UiIconName; title: string; shop: string; onTap?: () => void; large?: boolean; children: React.ReactNode }) {
  const t = useT();
  return (
    <div className={[large ? "stat stat-lg" : "stat", onTap ? "stat-tap" : ""].filter(Boolean).join(" ")} title={title} onClick={onTap}>
      <UiIcon name={icon} size={large ? ENERGY_ICON : STAT_ICON} />
      <span className="stat-val">
        <b>{children}</b>
      </span>
      <button
        type="button"
        className="stat-add"
        aria-label={t("hud.add", { what: title })}
        data-tut={`${shop}-plus`}
        onClick={(e) => {
          e.stopPropagation();
          useGame.getState().openShop(shop);
        }}
      />
    </div>
  );
}

function useHeight(): [(el: HTMLElement | null) => void, number | null] {
  const [height, setHeight] = useState<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el) return;
    setHeight(el.offsetHeight);
    observer.current = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.current.observe(el);
  }, []);
  return [ref, height];
}

export function Hud() {
  const t = useT();
  const save = useGame((s) => s.save);
  const now = useGame((s) => s.now);
  const energy = useGame(selectTravelEnergy);
  const incoming = useGame((s) => s.friends?.incoming.length ?? 0);
  const socialDue = useSocialDue();
  const savedCollapsed = useGame((s) => s.settings.sideCollapsed);
  const screen = useGame((s) => s.screen);
  const [mapExpanded, setMapExpanded] = useState(false);
  useEffect(() => setMapExpanded(false), [screen]);
  const collapsed = screen === "hub" ? !mapExpanded : savedCollapsed;
  const [sideList, sideHeight] = useHeight();
  const toggleSide =() => screen === "hub" ? setMapExpanded((v) => !v) : useGame.getState().setSideCollapsed(!collapsed);
  const [tipOpen, setTipOpen] = useState(false);
  useEffect(() => {
    if (!tipOpen) return;
    const id = window.setTimeout(() => setTipOpen(false), ENERGY_TIP_MS);
    return () => window.clearTimeout(id);
  }, [tipOpen]);
  if (!save) return null;

  const params = travelEnergyParams(save);
  const next = msToNextPoint(save.travelEnergy, params, now);

  return (
    <header className="hud">
      {/* полоса статуса там, где раньше была шторка системы (вырез камеры посередине): имя слева на клочке бумаги, справа
          без подложки три значка: погода с временем суток, камера, настройки (часов нет: время в окне прогноза) */}
      <div className="hud-status">
        {/* плашка с именем: тап открывает экран краба (имя, опыт, награды за уровни) */}
        <button type="button" className="hud-crab hud-scrap" aria-label={t("crab_ui.open")} onClick={() => useGame.getState().setCrabOpen(true)}>
          <UiIcon name="crab" size={CRAB_ICON} />
          <span className="hud-level">{t("hud.level", { level: save.crab.level })}</span>
        </button>
        <div className="hud-status-right">
          <WeatherChip />
          {/* камера фоторежима рядом с настройками: всегда на виду, и дома, и на карте (на раскопках так же стоит в dig-tools) */}
          <PhotoStatusButton size={PHOTO_ICON} />
          <button className="hud-status-gear" aria-label={t("hud.settings")} onClick={() => useGame.getState().setSettingsOpen(true)}>
            <UiIcon name="gear" size={GEAR_ICON} />
          </button>
        </div>
      </div>
      {/* панель только для ресурсов, у каждого свой столбик: числа бывают большими (тысячи блёсток), им нужно место */}
      <div className="hud-panel ui-panel">
        <div className="stats">
          <Stat icon="travel" title={t(ck.resource("travel_energy"))} shop="energy" onTap={() => setTipOpen((v) => !v)} large>
            {energy}/{params.max}
          </Stat>
          <Stat icon="shell" title={t(ck.resource("shells"))} shop="shells">{compact(save.currencies.shells)}</Stat>
          <Stat icon="pearl" title={t(ck.resource("pearls"))} shop="pearls">{compact(save.currencies.pearls)}</Stat>
        </div>
        {/* таймер возврата энергии: по тапу на энергию, под панелью у её столбика; тап по самой подсказке прячет её */}
        {tipOpen && (
          <button type="button" className="energy-tip" role="status" onClick={() => setTipOpen(false)}>
            {next !== null ? t("hud.energy_next", { time: formatMs(next) }) : t("hud.energy_full")}
          </button>
        )}
      </div>
      {/* крупные кнопки столбиком справа под панелью: дневник, друзья, магазин, последняя вылазка. Столбик — бумажный свиток:
          свёрнутый это один рулон, тап разматывает его вниз (верхний валик стоит, нижний катится и открывает лист с кнопками),
          тап по любому валику сматывает обратно. Ширина одна в обоих видах (--side-w в styles.css) */}
      <nav className={collapsed ? "hud-side collapsed" : "hud-side"}>
        <div className="scroll-roll scroll-roll-top" aria-hidden="true" onClick={collapsed ? undefined : toggleSide} />
        <div className="hud-side-body" aria-hidden={collapsed} style={sideHeight === null ? undefined : ({ "--sheet-h": `${sideHeight}px` } as CSSProperties)}>
          <div className="hud-side-list" ref={sideList}>
            <button className="hud-gear hud-journal" aria-label={t("journal.open")} title={t("journal.open")} tabIndex={collapsed ? -1 : 0} onClick={() => useGame.getState().setJournalOpen(true)}>
              <UiIcon name="journal" size={SIDE_ICON} />
              {(hasClaimable(save) || hasClaimableAchievement(save)) && <span className="journal-dot" />}
            </button>
            {/* «Развитие»: прокачка за блёстки и перки; точка, когда есть очки на доступный перк */}
            <button className="hud-gear hud-progress" aria-label={t("progress.open")} title={t("progress.open")} tabIndex={collapsed ? -1 : 0} onClick={() => useGame.getState().setProgressOpen(canLearnAnyPerk(save) ? "perks" : "upgrades")}>
              <UiIcon name="progress" size={SIDE_ICON} />
              {canLearnAnyPerk(save) && <span className="journal-dot" />}
            </button>
            <button className="hud-gear hud-friends" aria-label={t("friends.open")} title={t("friends.open")} tabIndex={collapsed ? -1 : 0} onClick={() => useGame.getState().setFriendsOpen(true)}>
              <UiIcon name="friends" size={SIDE_ICON} />
              {(incoming > 0 || socialDue) && <span className="journal-dot" />}
            </button>
            <button className="hud-gear hud-shop" aria-label={t("hud.shop")} title={t("hud.shop")} tabIndex={collapsed ? -1 : 0} onClick={() => useGame.getState().openShop("pearls")}>
              <UiIcon name="shop" size={SIDE_ICON} />
            </button>
            {/* ежедневное (GDD 12, 11.5): календарь за вход, рулетка, почтовый ящик; точка — награда дня, бесплатное вращение, посылка */}
            <button className="hud-gear hud-daily" aria-label={t("daily_ui.open")} title={t("daily_ui.open")} tabIndex={collapsed ? -1 : 0} onClick={() => useDaily.getState().openCalendar()}>
              <UiIcon name="calendar" size={SIDE_ICON} />
              {canClaimDaily(save, now) && <span className="journal-dot" />}
            </button>
            <button className="hud-gear hud-roulette" aria-label={t("roulette_ui.open")} title={t("roulette_ui.open")} tabIndex={collapsed ? -1 : 0} onClick={() => useDaily.getState().setRoulette(true)}>
              <UiIcon name="roulette" size={SIDE_ICON} />
              {rouletteFreeLeft(save, now) && <span className="journal-dot" />}
            </button>
            <button className="hud-gear hud-mail" aria-label={t("mail_ui.open")} title={t("mail_ui.open")} tabIndex={collapsed ? -1 : 0} onClick={() => useDaily.getState().setMail(true)}>
              <UiIcon name="mail" size={SIDE_ICON} />
              {hasMail(save) && <span className="journal-dot" />}
            </button>
            <LastSortieButton size={SIDE_ICON} />
          </div>
        </div>
        {/* нижний валик и есть кнопка: у свёрнутого свитка он закрывает верхний, и вместе они выглядят одним рулоном */}
        <button
          className="hud-side-toggle scroll-roll scroll-roll-bottom"
          aria-label={t(collapsed ? "hud.side_expand" : "hud.side_collapse")}
          aria-expanded={!collapsed}
          onClick={toggleSide}
        >
          {/* точка на свёрнутом свитке: внутри осталось то, на что стоит посмотреть (награда дневника, заявка в друзья) */}
          {collapsed && (hasClaimable(save) || hasClaimableAchievement(save) || incoming > 0 || socialDue || canLearnAnyPerk(save) || canClaimDaily(save, now) || rouletteFreeLeft(save, now) || hasMail(save)) && <span className="journal-dot" />}
        </button>
      </nav>
    </header>
  );
}
