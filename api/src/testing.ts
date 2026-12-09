// Test helpers for the API: one in-memory server and several "devices" with their own tokens.

import { ApiPaths, type GuestResponse } from "@scrab/shared/api";
import { createFixedClock } from "@scrab/shared/clock";
import type { SaveData } from "@scrab/shared/save";
import { createApp, type AppDeps } from "./app";
import { verifyToken } from "./auth";
import { withDevLogins } from "./google";
import { MemoryRepo, MemorySocialRepo } from "./repo";
import { catchUp } from "./world";

export const T0 = Date.UTC(2026, 6, 1, 12);
export const SECRET = "test";

export function testServer(over: Partial<AppDeps> = {}) {
  const clock = createFixedClock(T0);
  const repo = new MemoryRepo();
  const social = new MemorySocialRepo();
  const app = createApp({
    repo,
    social,
    clock,
    secret: SECRET,
    google: withDevLogins({ verify: async () => ({ ok: false, error: "auth_invalid" }) }),
    ...over,
  });

  const device = () => {
    let token = "";
    const call = async <T>(path: string, body?: unknown) => {
      const res = await app.request(path, {
        method: body === undefined ? "GET" : "POST",
        headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, json: (await res.json()) as T };
    };
    const d = {
      call,
      get token() {
        return token;
      },
      setToken: (t: string) => (token = t),
      id: () => verifyToken(token, SECRET)!,
      async guest() {
        const r = await call<GuestResponse>(ApiPaths.guest, { timezone: "UTC" });
        token = r.json.token;
        return r.json;
      },
      save: async () => (await repo.get(d.id()))!,
      async patch(fn: (s: SaveData) => SaveData) {
        await repo.put(d.id(), fn(await d.save()));
      },
    };
    return d;
  };

  return { app, clock, repo, social, device };
}

export const withProgress = (name: string, level = 3) => (s: SaveData): SaveData => ({ ...s, crab: { ...s.crab, name, level } });

export const graduate = (s: SaveData, now = T0): SaveData => {
  const { tutorial: _t, ...rest } = s;
  return catchUp({ ...rest, sites: {} }, now);
};
