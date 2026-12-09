import { create } from "zustand";
import { progressionData } from "@scrab/shared/data";
import { storage } from "../platform/storage";
import { useGame } from "./store";

const KEY = "scrab.homeFun";
const HOUR_MS = 3_600_000;

interface HomeFunState {
  fedAt: Record<string, number>;
  loaded: boolean;
  fed: (uid: string, now?: number) => void;
  hungry: (uid: string, now?: number) => boolean;
  forget: (uid: string) => void;
}

const cooldownMs = () => progressionData.home_fun.feed_cooldown_h * HOUR_MS;
const serverNow = () => useGame.getState().now;

function persist(fedAt: Record<string, number>): void {
  void storage.set(KEY, JSON.stringify(fedAt)).catch(() => undefined);
}

export const useHomeFun = create<HomeFunState>((set, get) => ({
  fedAt: {},
  loaded: false,
  fed: (uid, now = serverNow()) => {
    const limit = cooldownMs();
    const fedAt: Record<string, number> = {};
    for (const [id, at] of Object.entries(get().fedAt)) if (id !== uid && now - at < limit) fedAt[id] = at;
    fedAt[uid] = now;
    set({ fedAt });
    persist(fedAt);
  },
  hungry: (uid, now = serverNow()) => {
    const at = get().fedAt[uid];
    return at === undefined || now - at >= cooldownMs();
  },
  forget: (uid) => {
    const { [uid]: _gone, ...fedAt } = get().fedAt;
    set({ fedAt });
    persist(fedAt);
  },
}));

export async function loadHomeFun(): Promise<void> {
  try {
    const raw = await storage.get(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const fedAt: Record<string, number> = {};
    if (parsed && typeof parsed === "object") {
      for (const [uid, at] of Object.entries(parsed as Record<string, unknown>)) if (typeof at === "number" && Number.isFinite(at)) fedAt[uid] = at;
    }
    useHomeFun.setState((s) => ({ fedAt: { ...fedAt, ...s.fedAt }, loaded: true }));
  } catch {
    useHomeFun.setState({ loaded: true });
  }
}

void loadHomeFun();
