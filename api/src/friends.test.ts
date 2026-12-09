import { defaultAppearance } from "@scrab/shared/appearance";
import { describe, expect, it } from "vitest";
import { ApiPaths, type FriendRequestResponse, type FriendsResponse } from "@scrab/shared/api";
import { socialData } from "@scrab/shared/data";
import { DEFAULT_PROFILE } from "@scrab/shared/profile";
import {
  acceptFriendRequest, cancelFriendRequest, declineFriendRequest, emptySocial, removeFriend, sendFriendRequest, type SocialLink, type SocialParty,
} from "./commands";
import { T0, testServer, withProgress } from "./testing";

const { unlock_level: UNLOCK, max_friends: MAX_FRIENDS, max_pending_requests: MAX_PENDING } = socialData.friends;

async function player(s: ReturnType<typeof testServer>, name: string, level = UNLOCK) {
  const d = s.device();
  const { save } = await d.guest();
  await d.patch(withProgress(name, level));
  return Object.assign(d, { uuid: save.player.uuid, code: save.player.friendCode });
}

const view = (d: { call: <T>(p: string, b?: unknown) => Promise<{ status: number; json: T }> }) => d.call<FriendsResponse>(ApiPaths.friends).then((r) => r.json);

describe("друзья через API", () => {
  it("заявка по коду → входящие и исходящие → принять → друзья у обоих", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const b = await player(s, "Боря");
    const typed = `${b.code.slice(0, 4).toLowerCase()} -${b.code.slice(4)}`;
    const sent = await a.call<FriendRequestResponse>(ApiPaths.friendRequest, { code: typed });
    expect(sent.status).toBe(200);
    expect(sent.json.accepted).toBe(false);
    expect(sent.json.outgoing).toEqual([{ uuid: b.uuid, name: "Боря", level: UNLOCK, profile: DEFAULT_PROFILE, appearance: defaultAppearance(), at: T0 }]);
    expect((await view(b)).incoming).toEqual([{ uuid: a.uuid, name: "Анна", level: UNLOCK, profile: DEFAULT_PROFILE, appearance: defaultAppearance(), at: T0 }]);

    const accepted = await b.call<FriendsResponse>(ApiPaths.friendAccept, { uuid: a.uuid });
    expect(accepted.json.friends.map((f) => f.name)).toEqual(["Анна"]);
    expect(accepted.json.incoming).toEqual([]);
    const av = await view(a);
    expect(av.friends.map((f) => f.uuid)).toEqual([b.uuid]);
    expect(av.outgoing).toEqual([]);
    expect(av.friendCode).toBe(a.code);
    expect(av.unlocked).toBe(true);
  });

  it("отклонить, отменить и удалить убирают связь с обеих сторон", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const b = await player(s, "Боря");
    await a.call(ApiPaths.friendRequest, { code: b.code });
    await b.call(ApiPaths.friendDecline, { uuid: a.uuid });
    expect((await view(a)).outgoing).toEqual([]);
    expect((await view(b)).incoming).toEqual([]);

    await a.call(ApiPaths.friendRequest, { code: b.code });
    await a.call(ApiPaths.friendCancel, { uuid: b.uuid });
    expect((await view(b)).incoming).toEqual([]);

    await a.call(ApiPaths.friendRequest, { code: b.code });
    await b.call(ApiPaths.friendAccept, { uuid: a.uuid });
    expect((await b.call(ApiPaths.friendRemove, { uuid: a.uuid })).status).toBe(200);
    expect((await view(a)).friends).toEqual([]);
    expect((await view(b)).friends).toEqual([]);
  });

  it("встречная заявка сразу складывает дружбу", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const b = await player(s, "Боря");
    await a.call(ApiPaths.friendRequest, { code: b.code });
    const r = await b.call<FriendRequestResponse>(ApiPaths.friendRequest, { code: a.code });
    expect(r.json.accepted).toBe(true);
    expect(r.json.friends.map((f) => f.uuid)).toEqual([a.uuid]);
    expect(r.json.incoming).toEqual([]);
    expect((await view(a)).friends.map((f) => f.uuid)).toEqual([b.uuid]);
  });

  it("гонка: две встречные заявки одновременно дают одну дружбу, а не две висящие заявки", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const b = await player(s, "Боря");
    const [ra, rb] = await Promise.all([
      a.call<FriendRequestResponse>(ApiPaths.friendRequest, { code: b.code }),
      b.call<FriendRequestResponse>(ApiPaths.friendRequest, { code: a.code }),
    ]);
    expect([ra.status, rb.status]).toEqual([200, 200]);
    expect([ra.json.accepted, rb.json.accepted].sort()).toEqual([false, true]);
    const [av, bv] = [await view(a), await view(b)];
    expect(av.friends.map((f) => f.uuid)).toEqual([b.uuid]);
    expect(bv.friends.map((f) => f.uuid)).toEqual([a.uuid]);
    expect([...av.incoming, ...av.outgoing, ...bv.incoming, ...bv.outgoing]).toEqual([]);
  });

  it("двойное нажатие «Принять» не ломает дружбу: второй раз заявки уже нет", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const b = await player(s, "Боря");
    await a.call(ApiPaths.friendRequest, { code: b.code });
    const [r1, r2] = await Promise.all([b.call(ApiPaths.friendAccept, { uuid: a.uuid }), b.call(ApiPaths.friendAccept, { uuid: a.uuid })]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect((await view(a)).friends).toHaveLength(1);
    expect((await view(b)).friends).toHaveLength(1);
  });

  it("отказы: уровень, нет такого кода, себе, повтор, уже друзья", async () => {
    const s = testServer();
    const low = await player(s, "Малыш", UNLOCK - 1);
    const a = await player(s, "Анна");
    const b = await player(s, "Боря");
    expect((await low.call(ApiPaths.friendRequest, { code: a.code })).json).toEqual({ error: "friends_locked" });
    expect((await view(low)).unlocked).toBe(false);
    expect((await a.call(ApiPaths.friendRequest, { code: low.code })).json).toEqual({ error: "friend_unavailable" });
    expect((await a.call(ApiPaths.friendRequest, { code: "ZZZZZZZZ" })).json).toEqual({ error: "friend_not_found" });
    expect((await a.call(ApiPaths.friendRequest, { code: "не код" })).json).toEqual({ error: "friend_not_found" });
    expect((await a.call(ApiPaths.friendRequest, { code: a.code })).json).toEqual({ error: "friend_self" });
    await a.call(ApiPaths.friendRequest, { code: b.code });
    expect((await a.call(ApiPaths.friendRequest, { code: b.code })).json).toEqual({ error: "friend_duplicate" });
    await b.call(ApiPaths.friendAccept, { uuid: a.uuid });
    expect((await a.call(ApiPaths.friendRequest, { code: b.code })).json).toEqual({ error: "friend_already" });
  });

  it("чужой UUID ничего не даёт: принять можно только заявку себе, удалить только своего друга", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const b = await player(s, "Боря");
    const mallory = await player(s, "Мэл");
    await a.call(ApiPaths.friendRequest, { code: b.code });
    expect((await mallory.call(ApiPaths.friendAccept, { uuid: a.uuid })).json).toEqual({ error: "friend_no_request" });
    expect((await mallory.call(ApiPaths.friendDecline, { uuid: a.uuid })).json).toEqual({ error: "friend_no_request" });
    expect((await mallory.call(ApiPaths.friendCancel, { uuid: b.uuid })).json).toEqual({ error: "friend_no_request" });
    expect((await a.call(ApiPaths.friendAccept, { uuid: b.uuid })).json).toEqual({ error: "friend_no_request" });
    await b.call(ApiPaths.friendAccept, { uuid: a.uuid });
    expect((await mallory.call(ApiPaths.friendRemove, { uuid: a.uuid })).json).toEqual({ error: "friend_not_friend" });
    expect((await view(a)).friends).toHaveLength(1);
    expect((await a.call(ApiPaths.friendAccept, { uuid: "../etc/passwd" })).status).toBe(400);
    expect((await mallory.call(ApiPaths.friendRemove, { uuid: b.uuid, as: a.uuid })).json).toEqual({ error: "friend_not_friend" });
  });

  it("без токена и с чужой подписью — 401", async () => {
    const s = testServer();
    const d = s.device();
    expect((await d.call(ApiPaths.friends)).status).toBe(401);
    d.setToken("00000000-0000-4000-8000-000000000000.forged");
    expect((await d.call(ApiPaths.friendRequest, { code: "ABCDEFGH" })).status).toBe(401);
  });

  it("друзья переживают привязку аккаунта и «Начать заново»", async () => {
    const s = testServer();
    const a = await player(s, "Анна");
    const b = await player(s, "Боря");
    await a.call(ApiPaths.friendRequest, { code: b.code });
    await b.call(ApiPaths.friendAccept, { uuid: a.uuid });
    await a.call(ApiPaths.authGoogle, { idToken: "dev:anna", timezone: "UTC" });
    await a.call(ApiPaths.reset, {});
    const bv = await view(b);
    expect(bv.friends).toEqual([{ uuid: a.uuid, name: null, level: 1, profile: DEFAULT_PROFILE, appearance: defaultAppearance(), at: T0, online: false, visitable: false, homeItems: 0 }]);
    expect((await view(a)).friends.map((f) => f.uuid)).toEqual([b.uuid]);
  });

  it("лимит исходящих заявок из social.json", async () => {
    const s = testServer({ rateLimits: false });
    const a = await player(s, "Анна");
    for (let i = 0; i < MAX_PENDING; i++) {
      const other = await player(s, `К${i}`);
      expect((await a.call(ApiPaths.friendRequest, { code: other.code })).status).toBe(200);
    }
    const extra = await player(s, "Лишний");
    expect((await a.call(ApiPaths.friendRequest, { code: extra.code })).json).toEqual({ error: "requests_full" });
    expect((await view(a)).outgoing).toHaveLength(MAX_PENDING);
  });
});

describe("правила дружбы (чистые функции)", () => {
  const links = (n: number, prefix: string): SocialLink[] => Array.from({ length: n }, (_, i) => ({ uuid: `${prefix}-${i}`, at: 0 }));
  const party = (uuid: string, over: Partial<SocialParty["social"]> = {}, level = UNLOCK): SocialParty => ({ uuid, level, social: { ...emptySocial(), ...over } });

  it("полный список друзей: у себя — friends_full, у того — friend_unavailable (и при встречной заявке тоже)", () => {
    const full = { friends: links(MAX_FRIENDS, "f") };
    expect(sendFriendRequest(party("me", full), party("them"), 1)).toEqual({ ok: false, error: "friends_full" });
    expect(sendFriendRequest(party("me"), party("them", full), 1)).toEqual({ ok: false, error: "friend_unavailable" });
    const counter = { incoming: [{ uuid: "them", at: 0 }] };
    expect(sendFriendRequest(party("me", { ...full, ...counter }), party("them", { outgoing: [{ uuid: "me", at: 0 }] }), 1)).toEqual({ ok: false, error: "friends_full" });
    expect(acceptFriendRequest(party("me", counter), party("them", { ...full, outgoing: [{ uuid: "me", at: 0 }] }), 1)).toEqual({ ok: false, error: "friend_unavailable" });
  });

  it("переполненные входящие того игрока: friend_unavailable", () => {
    expect(sendFriendRequest(party("me"), party("them", { incoming: links(MAX_PENDING, "i") }), 1)).toEqual({ ok: false, error: "friend_unavailable" });
  });

  it("принять можно только с открытыми друзьями; отклонить, отменить, удалить — только существующее", () => {
    const req = { incoming: [{ uuid: "them", at: 0 }] };
    expect(acceptFriendRequest(party("me", req, UNLOCK - 1), party("them"), 1)).toEqual({ ok: false, error: "friends_locked" });
    expect(declineFriendRequest(party("me"), party("them"))).toEqual({ ok: false, error: "friend_no_request" });
    expect(cancelFriendRequest(party("me"), party("them"))).toEqual({ ok: false, error: "friend_no_request" });
    expect(removeFriend(party("me"), party("them"))).toEqual({ ok: false, error: "friend_not_friend" });
  });

  it("дружба складывается симметрично и убирает заявки в обе стороны", () => {
    const r = acceptFriendRequest(
      party("me", { incoming: [{ uuid: "them", at: 0 }], outgoing: [{ uuid: "them", at: 0 }] }),
      party("them", { outgoing: [{ uuid: "me", at: 0 }], incoming: [{ uuid: "me", at: 0 }] }),
      5,
    );
    expect(r).toEqual({
      ok: true,
      accepted: true,
      me: { ...emptySocial(), friends: [{ uuid: "them", at: 5 }] },
      them: { ...emptySocial(), friends: [{ uuid: "me", at: 5 }] },
    });
  });
});
