// What lives only on the device: device settings and the journal of the current sortie. Progress is not stored here; the server is its source of truth.

import type { SortieAction } from "@scrab/shared/sortie";
import { storage } from "../platform/storage";

const SETTINGS_KEY = "scrab.settings";
const SORTIE_KEY = "scrab.sortie";

export type ControlScheme = "tap" | "joystick";

export interface DeviceSettings {
  controls: ControlScheme | null;
  language: string | null;
  sound: boolean;
  soundVolume: number;
  music: boolean;
  musicVolume: number;
  sideCollapsed: boolean;
  tutorialHints: boolean;
  mapRegion: string | null;
  seenRegions: string[];
  homeGrid: boolean;
  itemAnims: boolean | null;
  fpsMeter: boolean;
}

export const DEFAULT_SETTINGS: DeviceSettings = {
  controls: null,
  language: null,
  sound: true,
  soundVolume: 1,
  music: true,
  musicVolume: 0.7,
  sideCollapsed: false,
  tutorialHints: true,
  mapRegion: null,
  seenRegions: [],
  homeGrid: false,
  itemAnims: null,
  fpsMeter: false,
};

const volume = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback);

async function readJson<T>(key: string): Promise<Partial<T> | null> {
  try {
    const raw = await storage.get(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : null;
  } catch {
    return null;
  }
}

export async function loadSettings(): Promise<DeviceSettings> {
  const settings = { ...DEFAULT_SETTINGS, ...(await readJson<DeviceSettings>(SETTINGS_KEY)) };
  delete (settings as { artStyle?: unknown }).artStyle;
  settings.soundVolume = volume(settings.soundVolume, DEFAULT_SETTINGS.soundVolume);
  settings.musicVolume = volume(settings.musicVolume, DEFAULT_SETTINGS.musicVolume);
  settings.music = typeof settings.music === "boolean" ? settings.music : DEFAULT_SETTINGS.music;
  settings.sideCollapsed = settings.sideCollapsed === true;
  settings.tutorialHints = settings.tutorialHints !== false;
  settings.mapRegion = typeof settings.mapRegion === "string" ? settings.mapRegion : null;
  settings.homeGrid = settings.homeGrid === true;
  settings.itemAnims = typeof settings.itemAnims === "boolean" ? settings.itemAnims : null;
  settings.fpsMeter = settings.fpsMeter === true;
  settings.seenRegions = Array.isArray(settings.seenRegions) ? settings.seenRegions.filter((x): x is string => typeof x === "string") : [];
  return settings;
}

export async function saveSettings(settings: DeviceSettings): Promise<void> {
  await storage.set(SETTINGS_KEY, JSON.stringify(settings));
}

export interface SortieLog {
  id: string;
  actions: SortieAction[];
}

export async function loadSortieLog(): Promise<SortieLog | null> {
  const log = await readJson<SortieLog>(SORTIE_KEY);
  return log && typeof log.id === "string" && Array.isArray(log.actions) ? (log as SortieLog) : null;
}

export async function saveSortieLog(log: SortieLog | null): Promise<void> {
  if (log) await storage.set(SORTIE_KEY, JSON.stringify(log));
  else await storage.remove(SORTIE_KEY);
}

export async function clearLocal(): Promise<void> {
  await Promise.all([storage.remove(SETTINGS_KEY), storage.remove(SORTIE_KEY)]);
}
