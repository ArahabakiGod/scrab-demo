// Time of day and weather for the player right now: from the server time kept in the store and the player's time zone, weather from shared/src/weather.ts.

import { create } from "zustand";
import { localHour, phaseAtHour, season } from "@scrab/shared/clock";
import type { DayPhase } from "@scrab/shared/data";
import { weatherAt } from "@scrab/shared/weather";
import { computeLook, computeShadow, type ShadowLook } from "../game/look";
import { useGame } from "./store";

interface LookOverride {
  hour: number | null;
  weather: string | null;
  set(o: { hour?: number | null; weather?: string | null }): void;
}

export const useLookOverride = create<LookOverride>((set) => ({
  hour: null,
  weather: null,
  set: (o) => set(o),
}));

const FALLBACK_TZ = "UTC";

export function worldHour(now: number, tz: string): number {
  return useLookOverride.getState().hour ?? localHour(now, tz);
}

export function worldWeather(now: number, tz: string): string {
  return useLookOverride.getState().weather ?? weatherAt(now, tz).id;
}

export function useWorldNow(): { hour: number; weather: string } {
  const now = useGame((s) => s.now);
  const tz = useGame((s) => s.save?.timezone.id ?? FALLBACK_TZ);
  useLookOverride((s) => s.hour);
  useLookOverride((s) => s.weather);
  return { hour: worldHour(now, tz), weather: worldWeather(now, tz) };
}

export function useWorldPhase(): { phase: DayPhase; weather: string } {
  useLookOverride((s) => s.hour);
  useLookOverride((s) => s.weather);
  const phase = useGame((s) => phaseAtHour(worldHour(s.now, s.save?.timezone.id ?? FALLBACK_TZ)));
  const weather = useGame((s) => worldWeather(s.now, s.save?.timezone.id ?? FALLBACK_TZ));
  return { phase, weather };
}

export function hubSkyNow(): { night: number; weather: string } {
  const s = useGame.getState();
  const tz = s.save?.timezone.id ?? FALLBACK_TZ;
  const weather = worldWeather(s.now, tz);
  return { night: computeLook(worldHour(s.now, tz), weather, "hub").night, weather };
}

export function shadowNow(): ShadowLook {
  const s = useGame.getState();
  const tz = s.save?.timezone.id ?? FALLBACK_TZ;
  return computeShadow(worldHour(s.now, tz), worldWeather(s.now, tz), season(s.now, tz).id);
}
