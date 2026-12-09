import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createFixedClock } from "@scrab/shared/clock";
import { createGoogleVerifier, googleFromEnv, unavailableVerifier, withDevLogins } from "./google";

const T0 = Date.UTC(2026, 6, 1, 12);
const CLIENT = "web-client.apps.googleusercontent.com";

function keypair(kid: string) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { kid, privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, alg: "RS256", use: "sig" } };
}

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

function jwt(privateKey: KeyObject, header: Record<string, unknown>, claims: Record<string, unknown>) {
  const data = `${b64(header)}.${b64(claims)}`;
  return `${data}.${sign("sha256", Buffer.from(data), privateKey).toString("base64url")}`;
}

function setup() {
  const clock = createFixedClock(T0);
  const key = keypair("k1");
  let fetches = 0;
  let served = [key.jwk];
  const fetch = async () => {
    fetches++;
    return { ok: true, headers: { get: () => "public, max-age=3600" }, json: async () => ({ keys: served }) };
  };
  const verifier = createGoogleVerifier({ clientIds: [CLIENT], clock, fetch });
  const claims = (over: Record<string, unknown> = {}) => ({
    iss: "https://accounts.google.com",
    aud: CLIENT,
    sub: "1234567890",
    iat: Math.floor(T0 / 1000) - 10,
    exp: Math.floor(T0 / 1000) + 3600,
    ...over,
  });
  const token = (over: Record<string, unknown> = {}, k = key) => jwt(k.privateKey, { alg: "RS256", kid: k.kid, typ: "JWT" }, claims(over));
  return { clock, key, verifier, token, claims, fetches: () => fetches, serve: (keys: typeof served) => (served = keys) };
}

describe("проверка ID-токена Google", () => {
  it("настоящий токен проходит, ключи кешируются", async () => {
    const s = setup();
    expect(await s.verifier.verify(s.token())).toEqual({ ok: true, sub: "1234567890" });
    expect(await s.verifier.verify(s.token())).toEqual({ ok: true, sub: "1234567890" });
    expect(s.fetches()).toBe(1);
  });

  it("чужой aud, чужой издатель, истёкший и выданный в будущем токен отклоняются", async () => {
    const s = setup();
    expect(await s.verifier.verify(s.token({ aud: "someone-else" }))).toEqual({ ok: false, error: "auth_invalid" });
    expect(await s.verifier.verify(s.token({ iss: "https://evil.example" }))).toEqual({ ok: false, error: "auth_invalid" });
    expect(await s.verifier.verify(s.token({ exp: Math.floor(T0 / 1000) - 3600 }))).toEqual({ ok: false, error: "auth_invalid" });
    expect(await s.verifier.verify(s.token({ iat: Math.floor(T0 / 1000) + 3600 }))).toEqual({ ok: false, error: "auth_invalid" });
    expect(await s.verifier.verify(s.token({ sub: "" }))).toEqual({ ok: false, error: "auth_invalid" });
  });

  it("подпись чужим ключом, подменённые данные и alg=none не проходят", async () => {
    const s = setup();
    const stranger = keypair("k1");
    expect(await s.verifier.verify(s.token({}, stranger))).toEqual({ ok: false, error: "auth_invalid" });
    const [h, , sig] = s.token().split(".");
    expect(await s.verifier.verify(`${h}.${b64(s.claims({ sub: "999" }))}.${sig}`)).toEqual({ ok: false, error: "auth_invalid" });
    const none = `${b64({ alg: "none", kid: "k1" })}.${b64(s.claims())}.`;
    expect(await s.verifier.verify(none)).toEqual({ ok: false, error: "auth_invalid" });
    expect(await s.verifier.verify("not-a-jwt")).toEqual({ ok: false, error: "auth_invalid" });
  });

  it("новый ключ Google подхватывается, но неизвестный kid не дёргает сеть чаще раза в минуту", async () => {
    const s = setup();
    await s.verifier.verify(s.token());
    const fresh = keypair("k2");
    s.serve([s.key.jwk, fresh.jwk]);
    expect(await s.verifier.verify(s.token({}, fresh))).toEqual({ ok: false, error: "auth_invalid" });
    s.clock.advance(61_000);
    expect(await s.verifier.verify(s.token({}, fresh))).toEqual({ ok: true, sub: "1234567890" });
    expect(s.fetches()).toBe(2);
  });

  it("ключи Google недоступны: вход временно недоступен, а не «неверный токен»", async () => {
    const clock = createFixedClock(T0);
    const verifier = createGoogleVerifier({ clientIds: [CLIENT], clock, fetch: async () => { throw new Error("offline"); } });
    const k = keypair("k1");
    expect(await verifier.verify(jwt(k.privateKey, { alg: "RS256", kid: "k1" }, { aud: CLIENT }))).toEqual({ ok: false, error: "auth_unavailable" });
  });

  it("без client ID вход не настроен: ничего не пропускает", async () => {
    const s = setup();
    const off = createGoogleVerifier({ clientIds: [], clock: s.clock });
    expect(await off.verify(s.token())).toEqual({ ok: false, error: "auth_unavailable" });
    expect(await unavailableVerifier.verify("dev:alice")).toEqual({ ok: false, error: "auth_unavailable" });
  });
});

describe("настройка из окружения и dev-вход", () => {
  const clock = createFixedClock(T0);

  it("по умолчанию dev-вход выключен, вход Google не настроен", async () => {
    const g = googleFromEnv({}, clock);
    expect(g).toMatchObject({ google: false, dev: false });
    expect(await g.verifier.verify("dev:alice")).toEqual({ ok: false, error: "auth_unavailable" });
  });

  it("с настоящим client ID строка dev: — просто неверный токен", async () => {
    const g = googleFromEnv({ GOOGLE_OAUTH_CLIENT_ID: CLIENT }, clock, async () => ({ ok: true, headers: { get: () => null }, json: async () => ({ keys: [] }) }));
    expect(g.google).toBe(true);
    expect(await g.verifier.verify("dev:alice")).toEqual({ ok: false, error: "auth_invalid" });
  });

  it("SCRAB_DEV_AUTH=1 включает dev-вход, в production сервер с ним не стартует", async () => {
    const g = googleFromEnv({ SCRAB_DEV_AUTH: "1" }, clock);
    expect(g.dev).toBe(true);
    expect(await g.verifier.verify("dev:Alice")).toEqual({ ok: true, sub: "dev-alice" });
    expect(await g.verifier.verify("dev:../../x")).toEqual({ ok: false, error: "auth_invalid" });
    expect(() => googleFromEnv({ SCRAB_DEV_AUTH: "1", NODE_ENV: "production" }, clock)).toThrow();
  });

  it("dev-вход не мешает настоящим токенам", async () => {
    const inner = { verify: async (t: string) => ({ ok: true as const, sub: `real:${t}` }) };
    expect(await withDevLogins(inner).verify("eyJ")).toEqual({ ok: true, sub: "real:eyJ" });
  });
});
