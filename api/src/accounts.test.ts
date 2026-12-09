import { defaultAppearance } from "@scrab/shared/appearance";
import { describe, expect, it } from "vitest";
import { ApiPaths, type AuthConflictResponse, type AuthOkResponse, type GoogleAuthResponse, type StateResponse } from "@scrab/shared/api";
import { HOUR } from "@scrab/shared/clock";
import { normalizeFriendCode } from "@scrab/shared/friend-code";
import { createNewSave, type SaveData } from "@scrab/shared/save";
import { createApp } from "./app";
import { signToken } from "./auth";
import { MemoryRepo } from "./repo";
import { SECRET, T0, testServer, withProgress } from "./testing";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const google = (d: ReturnType<ReturnType<typeof testServer>["device"]>, who: string) =>
  d.call<GoogleAuthResponse>(ApiPaths.authGoogle, { idToken: `dev:${who}`, timezone: "UTC" });

describe("публичный UUID и дружеский код", () => {
  it("гость сразу получает UUID v4 и код; UUID не совпадает с id в токене и не меняется", async () => {
    const s = testServer();
    const a = s.device();
    const { save } = await a.guest();
    expect(save.player.uuid).toMatch(UUID_V4);
    expect(save.player.uuid).not.toBe(a.id());
    expect(a.token).not.toContain(save.player.uuid);
    expect(normalizeFriendCode(save.player.friendCode)).toBe(save.player.friendCode);
    expect(save.player.linked.google).toBeNull();
    const again = (await a.call<StateResponse>(ApiPaths.state)).json.save;
    expect(again.player).toEqual(save.player);
    expect(await s.repo.lookup(`uuid:${save.player.uuid}`)).toBe(a.id());
    expect(await s.repo.lookup(`code:${save.player.friendCode}`)).toBe(a.id());
  });

  it("сохранение до v13 получает UUID и код при первом запросе, прогресс на месте, повторный запрос их не меняет", async () => {
    const repo = new MemoryRepo();
    const app = createApp({ repo, clock: { now: () => T0 }, secret: SECRET });
    const id = "11111111-2222-4333-8444-555555555555";
    const { player: _p, ...rest } = createNewSave(T0 - HOUR, "UTC");
    const v12 = { ...rest, version: 12, crab: { name: "Старичок", level: 5, xp: 3 }, storage: [{ itemId: "cork", count: 4 }] };
    await repo.put(id, v12 as unknown as SaveData);
    const call = async () => (await (await app.request(ApiPaths.state, { headers: { authorization: `Bearer ${signToken(id, SECRET)}` } })).json()) as StateResponse;
    const first = (await call()).save;
    expect(first.player.uuid).toMatch(UUID_V4);
    expect(first.player.friendCode).toHaveLength(8);
    expect(first.crab).toEqual({ ...v12.crab, appearance: defaultAppearance() });
    expect(first.storage).toEqual(v12.storage);
    expect((await call()).save.player).toEqual(first.player);
    expect(await repo.lookup(`uuid:${first.player.uuid}`)).toBe(id);
  });

  it("совпавший код выдаётся заново, а не перетирает чужой", async () => {
    const codes = ["AAAAAAAA", "AAAAAAAA", "BBBBBBBB"];
    const s = testServer({ newFriendCode: () => codes.shift() ?? "CCCCCCCC" });
    const a = (await s.device().guest()).save;
    const b = (await s.device().guest()).save;
    expect(a.player.friendCode).toBe("AAAAAAAA");
    expect(b.player.friendCode).toBe("BBBBBBBB");
  });

  it("«Начать заново» сохраняет UUID, код и привязку аккаунта", async () => {
    const s = testServer();
    const a = s.device();
    await a.guest();
    await google(a, "alice");
    const before = (await a.call<StateResponse>(ApiPaths.state)).json.save.player;
    const after = (await a.call<StateResponse>(ApiPaths.reset, {})).json.save;
    expect(after.player).toEqual(before);
    expect(after.player.linked.google).toBe(T0);
  });
});

describe("вход через Google", () => {
  it("вход не настроен: понятный отказ, никакого пропуска", async () => {
    const app = createApp({ repo: new MemoryRepo(), clock: { now: () => T0 }, secret: SECRET });
    const res = await app.request(ApiPaths.authGoogle, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken: "dev:alice", timezone: "UTC" }) });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "auth_unavailable" });
  });

  it("неверный токен Google — 401, чужая подпись токена устройства — 401 (нового игрока молча не создаём)", async () => {
    const s = testServer();
    const a = s.device();
    expect((await a.call(ApiPaths.authGoogle, { idToken: "eyJhbGciOi.fake.token", timezone: "UTC" })).status).toBe(401);
    a.setToken(signToken("00000000-0000-4000-8000-000000000000", "other-secret"));
    expect((await google(a, "alice")).status).toBe(401);
  });

  it("гость привязывает аккаунт: тот же прогресс, тот же UUID, токен устройства не меняется", async () => {
    const s = testServer();
    const a = s.device();
    const { save } = await a.guest();
    await a.patch(withProgress("Клешня", 4));
    const r = await google(a, "alice");
    expect(r.status).toBe(200);
    const ok = r.json as AuthOkResponse;
    expect(ok).toMatchObject({ status: "ok", switched: false });
    expect(ok.token).toBe(a.token);
    expect(ok.save.crab).toMatchObject({ name: "Клешня", level: 4 });
    expect(ok.save.player.uuid).toBe(save.player.uuid);
    expect(ok.save.player.linked.google).toBe(T0);
    expect((await google(a, "alice")).json).toMatchObject({ status: "ok", switched: false, token: a.token });
  });

  it("с другого устройства: свежий гость переходит на прогресс аккаунта без вопросов, дальше оба играют одним прогрессом", async () => {
    const s = testServer();
    const a = s.device();
    await a.guest();
    await a.patch(withProgress("Клешня"));
    await google(a, "alice");

    const b = s.device();
    await b.guest();
    const r = (await google(b, "alice")).json as AuthOkResponse;
    expect(r).toMatchObject({ status: "ok", switched: true });
    b.setToken(r.token);
    expect(b.id()).toBe(a.id());
    expect(r.save.crab.name).toBe("Клешня");
    const siteId = Object.keys(r.save.sites)[0]!;
    const started = (await b.call<StateResponse>(ApiPaths.sortieStart, { siteId })).json.save;
    const seen = (await a.call<StateResponse>(ApiPaths.state)).json.save;
    expect(seen.sortie?.id).toBe(started.sortie!.id);
    expect(seen.player).toEqual(r.save.player);
  });

  it("устройство без токена входит прямо в прогресс аккаунта, а новый аккаунт без прогресса получает новый прогресс", async () => {
    const s = testServer();
    const a = s.device();
    await a.guest();
    await a.patch(withProgress("Клешня"));
    await google(a, "alice");
    const fresh = s.device();
    const r = (await google(fresh, "alice")).json as AuthOkResponse;
    expect(r.switched).toBe(true);
    expect(r.save.crab.name).toBe("Клешня");

    const nobody = s.device();
    const created = (await google(nobody, "bob")).json as AuthOkResponse;
    expect(created).toMatchObject({ status: "ok", switched: true });
    expect(created.save.player.linked.google).toBe(T0);
    expect(created.save.player.uuid).not.toBe(r.save.player.uuid);
  });

  describe("конфликт: у гостя свой прогресс, у аккаунта свой", () => {
    async function conflict() {
      const s = testServer();
      const a = s.device();
      await a.guest();
      await a.patch(withProgress("Старый", 7));
      await google(a, "alice");
      const b = s.device();
      await b.guest();
      await b.patch(withProgress("Новый", 2));
      const r = await google(b, "alice");
      return { s, a, b, r: r.json as AuthConflictResponse, status: r.status };
    }

    it("сервер ничего не меняет и показывает обе стороны", async () => {
      const { a, b, r, status } = await conflict();
      expect(status).toBe(200);
      expect(r.status).toBe("conflict");
      expect(r.device).toMatchObject({ name: "Новый", level: 2 });
      expect(r.account).toMatchObject({ name: "Старый", level: 7 });
      expect((await b.save()).player.linked.google).toBeNull();
      expect((await a.save()).player.linked.google).toBe(T0);
    });

    it("выбор «аккаунт»: устройство переходит на прогресс аккаунта, гостевой прогресс остаётся на сервере нетронутым", async () => {
      const { s, a, b, r } = await conflict();
      const guestId = b.id();
      const res = await b.call<AuthOkResponse>(ApiPaths.authGoogleResolve, { ticket: r.ticket, choice: "account" });
      expect(res.json).toMatchObject({ status: "ok", switched: true });
      expect(res.json.save.crab.name).toBe("Старый");
      const left = (await s.repo.get(guestId))!;
      expect(left.crab.name).toBe("Новый");
      expect(left.player.linked.google).toBeNull();
      b.setToken(res.json.token);
      expect(b.id()).toBe(a.id());
    });

    it("выбор «устройство»: аккаунт переезжает на прогресс устройства, прежний отвязывается, но не удаляется", async () => {
      const { s, a, b, r } = await conflict();
      const res = await b.call<AuthOkResponse>(ApiPaths.authGoogleResolve, { ticket: r.ticket, choice: "device" });
      expect(res.json).toMatchObject({ status: "ok", switched: false });
      expect(res.json.token).toBe(b.token);
      expect(res.json.save.player.linked.google).toBe(T0);
      expect(await s.repo.lookup("google:dev-alice")).toBe(b.id());
      const old = (await a.call<StateResponse>(ApiPaths.state)).json.save;
      expect(old.crab.name).toBe("Старый");
      expect(old.player.linked.google).toBeNull();
      const c = s.device();
      expect(((await google(c, "alice")).json as AuthOkResponse).save.crab.name).toBe("Новый");
    });

    it("билет: только своему устройству, не просроченный, не поддельный и только пока положение не изменилось", async () => {
      const { s, b, r } = await conflict();
      const stranger = s.device();
      await stranger.guest();
      expect((await stranger.call(ApiPaths.authGoogleResolve, { ticket: r.ticket, choice: "device" })).json).toEqual({ error: "ticket_invalid" });

      const [body, mac] = r.ticket.split(".") as [string, string];
      const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), guest: stranger.id() })).toString("base64url");
      expect((await stranger.call(ApiPaths.authGoogleResolve, { ticket: `${forged}.${mac}`, choice: "device" })).json).toEqual({ error: "ticket_invalid" });

      stranger.setToken(r.ticket);
      expect((await stranger.call(ApiPaths.state)).status).toBe(401);

      s.clock.advance(11 * 60 * 1000);
      expect((await b.call(ApiPaths.authGoogleResolve, { ticket: r.ticket, choice: "device" })).json).toEqual({ error: "ticket_invalid" });
    });

    it("билет не срабатывает дважды: после выбора «устройство» положение уже другое", async () => {
      const { b, r } = await conflict();
      expect((await b.call(ApiPaths.authGoogleResolve, { ticket: r.ticket, choice: "device" })).status).toBe(200);
      expect((await b.call(ApiPaths.authGoogleResolve, { ticket: r.ticket, choice: "account" })).json).toEqual({ error: "ticket_invalid" });
    });

    it("посреди вылазки уйти с прогресса устройства нельзя: накопанное живёт журналом на телефоне", async () => {
      const { b, r } = await conflict();
      const siteId = Object.keys((await b.save()).sites)[0]!;
      expect((await b.call(ApiPaths.sortieStart, { siteId })).status).toBe(200);
      expect((await b.call(ApiPaths.authGoogleResolve, { ticket: r.ticket, choice: "account" })).json).toEqual({ error: "sortie_active" });
    });
  });

  it("прогресс, привязанный к одному аккаунту, нельзя привязать ко второму", async () => {
    const s = testServer();
    const a = s.device();
    await a.guest();
    await google(a, "alice");
    expect((await google(a, "bob")).json).toEqual({ error: "account_other" });
  });

  it("устройство с прогрессом другого аккаунта переходит без вопросов: тот прогресс доступен через свой аккаунт", async () => {
    const s = testServer();
    const bobDevice = s.device();
    await bobDevice.guest();
    await bobDevice.patch(withProgress("Боб"));
    await google(bobDevice, "bob");

    const a = s.device();
    await a.guest();
    await a.patch(withProgress("Алиса"));
    await google(a, "alice");
    const r = (await google(a, "bob")).json as AuthOkResponse;
    expect(r).toMatchObject({ status: "ok", switched: true });
    expect(r.save.crab.name).toBe("Боб");
  });
});
