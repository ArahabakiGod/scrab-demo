import { useState } from "react";
import { ART_FOLDER } from "../game/artUrl";
import { formatLocalTime, phaseAtHour, season } from "@scrab/shared/clock";
import { worldData } from "@scrab/shared/data";
import { weatherForecast } from "@scrab/shared/weather";
import { ck } from "../i18n";
import { useGame } from "../state/store";
import { useLookOverride, useWorldNow } from "../state/world";
import { useBack } from "./backStack";
import type { GlyphIconName } from "./GlyphIcon";
import { hasUiArt, UiIcon, type UiIconName, type WeatherPhaseIcon } from "./UiIcon";
import { useT } from "./useT";

const ICONS: Record<string, GlyphIconName> = {
  clear: "w_sun",
  cloudy: "w_cloud",
  heat: "w_heat",
  rain: "w_rain",
  wind: "w_wind",
  fog: "w_fog",
  thunderstorm: "w_storm",
  frost: "w_frost",
};

export function weatherIcon(id: string, hour: number, style: string): UiIconName {
  const phase = phaseAtHour(hour);
  let base = ICONS[id] ?? "w_sun";
  if (phase === "day") return base;
  if (base === "w_heat") base = "w_sun";
  if (base === "w_sun" && phase === "night") return "w_moon";
  const variant = `${base}_${phase}` as WeatherPhaseIcon;
  return hasUiArt(style, variant) ? variant : base;
}

const WEATHER_ICON = 28;
const WIDE_ICONS: Partial<Record<UiIconName, number>> = { w_sun_dawn: 1.35, w_sun_dusk: 1.35 };

const iconSize = (name: UiIconName, size: number) => Math.round(size * (WIDE_ICONS[name] ?? 1));

export function WeatherChip() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const now = useGame((s) => s.now);
  const tz = useGame((s) => s.save?.timezone.id ?? "UTC");
  const style = ART_FOLDER;
  const { hour, weather } = useWorldNow();
  const overridden = useLookOverride((s) => s.weather !== null);
  useBack(open, () => setOpen(false));
  const icon = weatherIcon(weather, hour, style);

  const hours = worldData.weather.forecast_hours;
  const spans = open ? weatherForecast(now, tz, hours) : [];
  if (overridden && spans[0]) spans[0] = { ...spans[0], id: weather };

  return (
    <div className="weather">
      <button className="hud-world weather-chip" aria-label={t("forecast.open")} title={t(ck.weather(weather, "name"))} aria-expanded={open} onClick={() => setOpen(!open)}>
        <UiIcon name={icon} size={iconSize(icon, WEATHER_ICON)} />
      </button>
      {open && (
        <>
          <div className="weather-scrim" onClick={() => setOpen(false)} />
          <div className="weather-panel" role="dialog">
            <div className="weather-head">
              <b>{t("forecast.title", { hours })}</b>
              <span>
                {formatLocalTime(now, tz)} · {t(`phase.${phaseAtHour(hour)}`)} · {t(ck.season(season(now, tz).id))}
              </span>
            </div>
            <ul className="weather-list">
              {spans.map((s, i) => {
                const mid = Math.max(s.from, now) + 30 * 60_000;
                const midHour = Number(formatLocalTime(mid, tz).slice(0, 2));
                const name = weatherIcon(s.id, i === 0 ? hour : midHour, style);
                return (
                  <li key={s.from} className={i === 0 ? "now" : undefined}>
                    <span className="weather-time">{i === 0 ? t("forecast.now") : formatLocalTime(s.from, tz)}</span>
                    <UiIcon name={name} size={iconSize(name, 22)} />
                    <span className="weather-name">{t(ck.weather(s.id, "name"))}</span>
                    <span className="weather-until">{t("forecast.until", { time: formatLocalTime(s.to, tz) })}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
