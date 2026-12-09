import { describe, expect, it } from "vitest";
import { ApiPaths, type DeleteAccountResponse, type FriendsResponse, type GoogleAuthResponse } from "@scrab/shared/api";
import { socialData } from "@scrab/shared/data";
import { MemoryPhotoRepo, MemorySocialRepo } from "./repo";
import { testServer, withProgress } from "./testing";

const UNLOCK = socialData.friends.unlock_level;
const bytes = new Uint8Array([1, 2, 3]);

type Server = ReturnType<typeof testServer>;
type Caller = { call: <T>(p: string, b?: unknown) => Promise<{ status: number; json: T }> };

async function player(s: Server, name: string) {
  const d = s.device();
  const { save } = await d.guest();
  await d.patch(withProgress(name, UNLOCK));
  return Object.assign(d, { uuid: save.player.uuid, code: save.player.friendCode });
}

const view = (d: Caller) => d.call<FriendsResponse>(ApiPaths.friends).then((r) => r.json);
const remove = (d: Caller) => d.call<DeleteAccountResponse>(ApiPaths.deleteAccount, { confirm: true });

describe("удаление аккаунта", () => {
  it("без confirm: true ничего не удаляется", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    expect((await a.call(ApiPaths.deleteAccount, {})).status).toBe(400);
    expect((await a.call(ApiPaths.deleteAccount, { confirm: false })).status).toBe(400);
    expect((await a.call(ApiPaths.deleteAccount, { confirm: true, extra: 1 })).status).toBe(400);
    expect(await s.repo.get(a.id())).not.toBeNull();
    expect((await a.call(ApiPaths.state)).status).toBe(200);
  });

  it("токен после удаления мёртв, сохранение, ключи и документ дружбы стёрты, повтор отвечает 401", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const id = a.id();
    const r = await remove(a);
    expect(r).toMatchObject({ status: 200, json: { deleted: true } });
    expect(await s.repo.get(id)).toBeNull();
    expect(await s.repo.lookup(`uuid:${a.uuid}`)).toBeNull();
    expect(await s.repo.lookup(`code:${a.code}`)).toBeNull();
    expect((await a.call(ApiPaths.state)).status).toBe(401);
    expect((await remove(a)).status).toBe(401);
  });

  it("связи вычищаются у других: друзья, входящие и исходящие заявки; чужие игроки не затронуты", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const friend = await player(s, "Друг");
    const asked = await player(s, "Позвала");
    const invited = await player(s, "Позванный");
    const bystander = await player(s, "Сторонний");
    await a.call(ApiPaths.friendRequest, { code: friend.code });
    await friend.call(ApiPaths.friendAccept, { uuid: a.uuid });
    await asked.call(ApiPaths.friendRequest, { code: a.code });
    await a.call(ApiPaths.friendRequest, { code: invited.code });
    await bystander.call(ApiPaths.friendRequest, { code: friend.code });

    expect((await remove(a)).status).toBe(200);

    expect((await view(friend)).friends).toEqual([]);
    expect((await view(asked)).outgoing).toEqual([]);
    expect((await view(invited)).incoming).toEqual([]);
    expect((await view(friend)).incoming.map((f) => f.uuid)).toEqual([bystander.uuid]);
    expect(await s.social.get(a.uuid)).toEqual({ friends: [], incoming: [], outgoing: [], likes: { total: 0, day: "", today: [] } });
    const lookup = await friend.call(ApiPaths.friendRequest, { code: a.code });
    expect(lookup).toMatchObject({ status: 404, json: { error: "friend_not_found" } });
  });

  it("снимки удаляются, а сегодняшний лайк стёртого игрока пропадает из списка хозяина дома", async () => {
    const photos = new MemoryPhotoRepo();
    const social = new MemorySocialRepo();
    const s = testServer({ photos, social });
    const a = await player(s, "Анна");
    const host = await player(s, "Хозяин");
    await a.patch((save) => ({ ...save, photos: ["p1", "p2"] }));
    await photos.put(a.uuid, "p1", bytes);
    await photos.put(a.uuid, "p2", bytes);
    await social.put(host.uuid, { friends: [], incoming: [], outgoing: [], likes: { total: 5, day: "2026-07-01", today: [a.uuid, host.uuid] } });
    await a.call(ApiPaths.friendRequest, { code: host.code });
    await host.call(ApiPaths.friendAccept, { uuid: a.uuid });

    await remove(a);

    expect(await photos.get(a.uuid, "p1")).toBeNull();
    expect(await photos.get(a.uuid, "p2")).toBeNull();
    const doc = await social.get(host.uuid);
    expect(doc.likes).toEqual({ total: 5, day: "2026-07-01", today: [host.uuid] });
    expect(doc.friends).toEqual([]);
  });

  it("привязанный аккаунт Google освобождается: тот же вход после удаления создаёт новый прогресс, а не возвращает стёртый", async () => {
    const s = testServer();
    const a = s.device();
    await a.guest();
    const first = await a.call<GoogleAuthResponse>(ApiPaths.authGoogle, { idToken: "dev:anna", timezone: "UTC" });
    expect(first.json).toMatchObject({ status: "ok", switched: false });
    const oldId = a.id();
    expect(await s.repo.lookup("google:dev-anna")).toBe(oldId);

    await remove(a);
    expect(await s.repo.lookup("google:dev-anna")).toBeNull();

    const b = s.device();
    const again = await b.call<GoogleAuthResponse>(ApiPaths.authGoogle, { idToken: "dev:anna", timezone: "UTC" });
    expect(again.json).toMatchObject({ status: "ok", switched: true });
    if (again.json.status !== "ok") throw new Error("ждали вход");
    b.setToken(again.json.token);
    expect(b.id()).not.toBe(oldId);
    expect((await b.save()).player.linked.google).not.toBeNull();
  });

  it("чужой токен или без токена: 401, ничего не удаляется", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const stranger = s.device();
    expect((await remove(stranger)).status).toBe(401);
    expect(await s.repo.get(a.id())).not.toBeNull();
  });
});

describe("ограничение частоты запросов", () => {
  it("заявки в друзья: 11-я за минуту отвечает 429 с Retry-After, через минуту снова можно", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    for (let i = 0; i < 10; i++) expect((await a.call(ApiPaths.friendRequest, { code: "ZZZZZZZZ" })).status).toBe(404);
    const res = await s.app.request(ApiPaths.friendRequest, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${a.token}` },
      body: JSON.stringify({ code: "ZZZZZZZZ" }),
    });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
    expect(Number(res.headers.get("retry-after"))).toBe(60);
    const b = await player(s, "Боря");
    expect((await b.call(ApiPaths.friendRequest, { code: "ZZZZZZZZ" })).status).toBe(404);
    s.clock.advance(60_000);
    expect((await a.call(ApiPaths.friendRequest, { code: "ZZZZZZZZ" })).status).toBe(404);
  });

  it("гости и вход Google считаются по адресу: больше 30 новых гостей за минуту отвечают 429", async () => {
    const s = testServer();
    for (let i = 0; i < 30; i++) expect((await s.device().call(ApiPaths.guest, { timezone: "UTC" })).status).toBe(200);
    expect((await s.device().call(ApiPaths.guest, { timezone: "UTC" })).status).toBe(429);
    for (let i = 0; i < 20; i++) expect((await s.device().call(ApiPaths.authGoogle, { idToken: "dev:x", timezone: "UTC" })).status).toBe(200);
    expect((await s.device().call(ApiPaths.authGoogle, { idToken: "dev:x", timezone: "UTC" })).status).toBe(429);
  });

  it("удаление: четвёртая попытка за минуту отвечает 429", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    for (let i = 0; i < 3; i++) expect((await a.call(ApiPaths.deleteAccount, {})).status).toBe(400);
    expect((await a.call(ApiPaths.deleteAccount, { confirm: true })).status).toBe(429);
    expect(await s.repo.get(a.id())).not.toBeNull();
  });

  it("rateLimits: false выключает ограничение", async () => {
    const s = testServer({ rateLimits: false });
    for (let i = 0; i < 40; i++) expect((await s.device().call(ApiPaths.guest, { timezone: "UTC" })).status).toBe(200);
  });
});
