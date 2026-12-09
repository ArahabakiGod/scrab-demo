import { describe, expect, it } from "vitest";
import { createFixedClock } from "@scrab/shared/clock";
import { googleFromEnv } from "./google";
import { createPlayGamesVerifier, PGS_PLAYER_URL, PGS_TOKEN_URL, type PlayGamesFetch } from "./playGames";

const CLIENT = "web-client.apps.googleusercontent.com";
const SECRET = "web-client-secret";

type Reply = { status?: number; body?: unknown };
interface Call { url: string; init?: Parameters<PlayGamesFetch>[1] }

function setup(token: Reply = { body: { access_token: "at-1" } }, player: Reply = { body: { playerId: "g123456" } }, crash = false) {
  const calls: Call[] = [];
  const fetch: PlayGamesFetch = async (url, init) => {
    calls.push({ url, init });
    if (crash) throw new Error("offline");
    const r = url === PGS_TOKEN_URL ? token : player;
    const status = r.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => r.body };
  };
  return { calls, verifier: createPlayGamesVerifier({ clientId: CLIENT, clientSecret: SECRET, fetch }) };
}

describe("вход через Google Play Games", () => {
  it("код меняется на токен, токен на playerId; sub получает префикс pgs-", async () => {
    const s = setup();
    expect(await s.verifier.verify("pgs:4/0AbCdEf")).toEqual({ ok: true, sub: "pgs-g123456" });
    expect(s.calls.map((c) => c.url)).toEqual([PGS_TOKEN_URL, PGS_PLAYER_URL]);
    const form = new URLSearchParams(s.calls[0]!.init!.body);
    expect(Object.fromEntries(form)).toEqual({ code: "4/0AbCdEf", client_id: CLIENT, client_secret: SECRET, grant_type: "authorization_code" });
    expect(s.calls[1]!.init!.headers).toEqual({ authorization: "Bearer at-1" });
  });

  it("строка без префикса или с мусором вместо кода не доходит до сети", async () => {
    const s = setup();
    expect(await s.verifier.verify("4/0AbCdEf")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await s.verifier.verify("pgs:")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await s.verifier.verify("pgs:a b")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await s.verifier.verify(`pgs:${"x".repeat(2049)}`)).toEqual({ ok: false, error: "auth_invalid" });
    expect(s.calls).toHaveLength(0);
  });

  it("Google отверг код (400, 401): неверный вход; сбой Google (500, 429) и обрыв сети: временно недоступно", async () => {
    expect(await setup({ status: 400, body: { error: "invalid_grant" } }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await setup({ status: 401 }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await setup({ status: 500 }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_unavailable" });
    expect(await setup({ status: 429 }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_unavailable" });
    expect(await setup(undefined, undefined, true).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_unavailable" });
  });

  it("ответ Games API: 401 неверный вход, 403 (API не включён у проекта) и 5xx недоступно, плохой playerId отклоняется", async () => {
    const ok = { body: { access_token: "at" } };
    expect(await setup(ok, { status: 401 }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await setup(ok, { status: 403 }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_unavailable" });
    expect(await setup(ok, { status: 503 }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_unavailable" });
    expect(await setup(ok, { body: {} }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await setup(ok, { body: { playerId: 42 } }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await setup(ok, { body: { playerId: "a/b" } }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_invalid" });
    expect(await setup({ body: {} }).verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_unavailable" });
  });
});

describe("googleFromEnv и Play Games", () => {
  const clock = createFixedClock(Date.UTC(2026, 6, 1, 12));

  it("с client ID и секретом строки pgs: идут в Play Games, остальное в прежние верификаторы", async () => {
    const fakeGoogle: PlayGamesFetch = async (url) => ({ ok: true, status: 200, json: async () => (url === PGS_TOKEN_URL ? { access_token: "at-1" } : { playerId: "g123456" }) });
    const g = googleFromEnv({ GOOGLE_OAUTH_CLIENT_ID: `${CLIENT},other`, GOOGLE_OAUTH_CLIENT_SECRET: SECRET, SCRAB_DEV_AUTH: "1" }, clock, undefined, fakeGoogle);
    expect(g.playGames).toBe(true);
    expect(await g.verifier.verify("pgs:code")).toEqual({ ok: true, sub: "pgs-g123456" });
    expect(await g.verifier.verify("dev:anna")).toEqual({ ok: true, sub: "dev-anna" });
    expect(await g.verifier.verify("not-a-jwt")).toEqual({ ok: false, error: "auth_invalid" });
  });

  it("без секрета Play Games выключен: pgs: отвечает auth_unavailable, вход по ID-токену не затронут", async () => {
    const g = googleFromEnv({ GOOGLE_OAUTH_CLIENT_ID: CLIENT }, clock);
    expect(g.google).toBe(true);
    expect(g.playGames).toBe(false);
    expect(await g.verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_unavailable" });
    expect(await g.verifier.verify("not-a-jwt")).toEqual({ ok: false, error: "auth_invalid" });
  });

  it("секрет без client ID ничего не включает", async () => {
    const g = googleFromEnv({ GOOGLE_OAUTH_CLIENT_SECRET: SECRET }, clock);
    expect(g.playGames).toBe(false);
    expect(await g.verifier.verify("pgs:code")).toEqual({ ok: false, error: "auth_unavailable" });
  });
});
