import { defaultAppearance } from "@scrab/shared/appearance";
import { DEFAULT_PROFILE } from "@scrab/shared/profile";
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { ApiPaths, type FriendsResponse, type StateResponse, type VisitEnterResponse, type VisitLikeResponse } from "@scrab/shared/api";
import { DAY } from "@scrab/shared/clock";
import { socialData } from "@scrab/shared/data";
import { START_HOME_ID } from "@scrab/shared/home";
import { VISIT, type VisitServerMsg } from "@scrab/shared/visit";
import { attachVisitSocket } from "./visit-socket";
import { testServer, withProgress } from "./testing";

const UNLOCK = socialData.home_visits.unlock_level;
const RUG = "decor_sail_rug";

async function player(s: ReturnType<typeof testServer>, name: string, level = UNLOCK) {
  const d = s.device();
  const { save } = await d.guest();
  await d.patch(withProgress(name, level));
  return Object.assign(d, { uuid: save.player.uuid, code: save.player.friendCode });
}
type P = Awaited<ReturnType<typeof player>>;

async function befriend(a: P, b: P) {
  await a.call(ApiPaths.friendRequest, { code: b.code });
  await b.call(ApiPaths.friendAccept, { uuid: a.uuid });
}

const enter = (guest: P, host: P) => guest.call<VisitEnterResponse>(ApiPaths.visitEnter, { uuid: host.uuid });

const withDecor = (s: { items: { uid: string; itemId: string; x: number; y: number; traits?: object }[] }) => (save: import("@scrab/shared/save").SaveData) => ({
  ...save,
  home: {
    seq: s.items.length,
    layouts: {
      [START_HOME_ID]: {
        items: s.items.map((i) => ({ mode: "lay" as const, on: { kind: "floor" as const }, angle: 0, flip: false, z: i.y, ...i })),
      },
    },
  },
});

describe("приватность дома", () => {
  it("по умолчанию «друзья»: друг заходит, чужой нет, и в ответе только расстановка и профиль хозяина", async () => {
    const s = testServer();
    const host = await player(s, "Боря", 7);
    const friend = await player(s, "Анна");
    const stranger = await player(s, "Вера");
    await befriend(friend, host);
    await host.patch(withDecor({ items: [{ uid: "d1", itemId: RUG, x: 20, y: 30 }] }));

    const ok = await enter(friend, host);
    expect(ok.status).toBe(200);
    expect(ok.json.host).toEqual({ uuid: host.uuid, name: "Боря", level: 7, profile: DEFAULT_PROFILE, appearance: defaultAppearance() });
    expect(ok.json.homeId).toBe(START_HOME_ID);
    expect(ok.json.layout.items.map((i) => i.itemId)).toEqual([RUG]);
    expect(ok.json.state).toBe("offline");
    expect(ok.json.likes).toBe(0);
    expect(ok.json.liked).toBe(false);
    expect(Object.keys(ok.json).sort()).toEqual(["colors", "homeId", "host", "layout", "liked", "likes", "serverNow", "socialPoints", "state"]);

    expect((await enter(stranger, host)).json).toEqual({ error: "visit_closed" });
  });

  it("«все» пускает и чужого, «никто» не пускает даже друга; смену приватности применяет сервер", async () => {
    const s = testServer();
    const host = await player(s, "Боря");
    const friend = await player(s, "Анна");
    const stranger = await player(s, "Вера");
    await befriend(friend, host);

    const open = await host.call<StateResponse>(ApiPaths.homePrivacy, { privacy: "everyone" });
    expect(open.json.save.player.homePrivacy).toBe("everyone");
    expect((await enter(stranger, host)).status).toBe(200);

    await host.call(ApiPaths.homePrivacy, { privacy: "nobody" });
    expect((await enter(friend, host)).json).toEqual({ error: "visit_closed" });
    expect((await enter(stranger, host)).json).toEqual({ error: "visit_closed" });

    expect((await host.call(ApiPaths.homePrivacy, { privacy: "everybody" })).status).toBe(400);
    expect((await host.call(ApiPaths.homePrivacy, {})).status).toBe(400);
  });

  it("приватность переживает «Начать заново»", async () => {
    const s = testServer();
    const host = await player(s, "Боря");
    await host.call(ApiPaths.homePrivacy, { privacy: "nobody" });
    const reset = await host.call<StateResponse>(ApiPaths.reset, {});
    expect(reset.json.save.player.homePrivacy).toBe("nobody");
  });

  it("визиты открываются по уровню: у гостя, у хозяина; к себе по снимку не ходят; нет такого игрока", async () => {
    const s = testServer();
    const host = await player(s, "Боря");
    const rookie = await player(s, "Новичок", UNLOCK - 1);
    const rookieHost = await player(s, "Малыш", UNLOCK - 1);
    await host.call(ApiPaths.homePrivacy, { privacy: "everyone" });
    await rookieHost.call(ApiPaths.homePrivacy, { privacy: "everyone" });

    expect((await enter(rookie, host)).json).toEqual({ error: "visit_locked" });
    expect((await enter(host, rookieHost)).json).toEqual({ error: "visit_closed" });
    expect((await enter(host, host)).json).toEqual({ error: "visit_self" });
    const nobody = await host.call(ApiPaths.visitEnter, { uuid: "00000000-0000-4000-8000-000000000000" });
    expect(nobody.json).toEqual({ error: "visit_not_found" });
    expect((await host.call(ApiPaths.visitEnter, { uuid: "../../etc" })).status).toBe(400);
  });

  it("без токена в дом не зайти", async () => {
    const s = testServer();
    const host = await player(s, "Боря");
    const r = await s.app.request(ApiPaths.visitEnter, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uuid: host.uuid }) });
    expect(r.status).toBe(401);
  });
});

describe("лайки дому", () => {
  it("один в день от гостя на дом; на следующий игровой день можно снова; счёт общий", async () => {
    const s = testServer();
    const host = await player(s, "Боря");
    const anna = await player(s, "Анна");
    const vera = await player(s, "Вера");
    await befriend(anna, host);
    await befriend(vera, host);

    const first = (await anna.call<VisitLikeResponse>(ApiPaths.visitLike, { uuid: host.uuid })).json;
    expect(first.likes).toBe(1);
    expect(first.socialPoints).toBe(socialData.social_points.sources.home_like.points);
    expect((await anna.call(ApiPaths.visitLike, { uuid: host.uuid })).json).toEqual({ error: "visit_liked" });
    expect((await enter(anna, host)).json).toMatchObject({ likes: 1, liked: true });
    expect((await vera.call<VisitLikeResponse>(ApiPaths.visitLike, { uuid: host.uuid })).json.likes).toBe(2);
    expect((await enter(vera, host)).json).toMatchObject({ likes: 2, liked: true });

    s.clock.advance(DAY);
    expect((await enter(anna, host)).json).toMatchObject({ likes: 2, liked: false });
    expect((await anna.call<VisitLikeResponse>(ApiPaths.visitLike, { uuid: host.uuid })).json.likes).toBe(3);
  });

  it("лайк чужому закрытому дому не ставится; дружба и лайки не затирают друг друга", async () => {
    const s = testServer();
    const host = await player(s, "Боря");
    const anna = await player(s, "Анна");
    const vera = await player(s, "Вера");
    await befriend(anna, host);
    expect((await vera.call(ApiPaths.visitLike, { uuid: host.uuid })).json).toEqual({ error: "visit_closed" });
    await anna.call(ApiPaths.visitLike, { uuid: host.uuid });
    await befriend(vera, host);
    expect((await enter(vera, host)).json).toMatchObject({ likes: 1 });
  });
});

describe("друзья: «в сети» и «можно в гости»", () => {
  it("друг в сети, если подключён к серверу визитов; закрытый дом помечен", async () => {
    const s = testServer();
    const host = await player(s, "Боря");
    const anna = await player(s, "Анна");
    await befriend(anna, host);
    const list = async () => (await anna.call<FriendsResponse>(ApiPaths.friends)).json.friends[0]!;
    expect(await list()).toMatchObject({ online: false, visitable: true });

    const conn = { send: () => undefined, close: () => undefined };
    s.app.visits.attach(conn).message(JSON.stringify({ t: "hello", token: host.token, status: "home" }));
    await new Promise((r) => setTimeout(r, 0));
    expect(await list()).toMatchObject({ online: true, visitable: true });

    expect(await list()).toMatchObject({ homeItems: 0 });
    await host.patch(withDecor({ items: [{ uid: "d1", itemId: RUG, x: 20, y: 30 }, { uid: "d2", itemId: RUG, x: 60, y: 30 }] }));
    expect(await list()).toMatchObject({ homeItems: 2 });

    await host.call(ApiPaths.homePrivacy, { privacy: "nobody" });
    expect(await list()).toMatchObject({ visitable: false });
    const mine = (await host.call<FriendsResponse>(ApiPaths.friends)).json;
    expect(mine.incoming).toEqual([]);
  });
});


class Client {
  msgs: VisitServerMsg[] = [];
  private constructor(readonly ws: WebSocket) {
    ws.on("message", (d) => this.msgs.push(JSON.parse(String(d)) as VisitServerMsg));
  }
  static async open(url: string): Promise<Client> {
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      ws.once("open", () => resolve());
      ws.once("error", reject);
    });
    return new Client(ws);
  }
  send(msg: object) {
    this.ws.send(JSON.stringify(msg));
  }
  async next<T extends VisitServerMsg["t"]>(t: T, from = 0): Promise<Extract<VisitServerMsg, { t: T }>> {
    for (let i = 0; i < 200; i++) {
      const found = this.msgs.slice(from).find((m): m is Extract<VisitServerMsg, { t: T }> => m.t === t);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`не дождались ${t}; пришло: ${JSON.stringify(this.msgs)}`);
  }
}

describe("сквозной визит по WebSocket", () => {
  let stop: (() => void) | undefined;
  let close: (() => void) | undefined;
  afterEach(() => {
    stop?.();
    close?.();
  });

  it("стук, впустил, ходят и машут друг другу, провожает; левый путь и чужой токен не проходят", async () => {
    const s = testServer();
    const host = await player(s, "Боря");
    const anna = await player(s, "Анна");
    await befriend(anna, host);

    const server = serve({ fetch: s.app.fetch, port: 0, hostname: "127.0.0.1" });
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    close = () => server.close();
    stop = attachVisitSocket(server as import("node:http").Server, s.app.visits);
    const port = (server.address() as AddressInfo).port;
    const url = `ws://127.0.0.1:${port}${ApiPaths.visitSocket}`;

    await expect(Client.open(`ws://127.0.0.1:${port}/v1/other`)).rejects.toThrow();

    const intruder = await Client.open(url);
    intruder.send({ t: "hello", token: "подделка", status: "home" });
    await new Promise<void>((resolve) => intruder.ws.once("close", () => resolve()));

    const h = await Client.open(url);
    const a = await Client.open(url);
    h.send({ t: "hello", token: host.token, status: "home" });
    a.send({ t: "hello", token: anna.token, status: "away" });
    await h.next("ready");
    await a.next("ready");

    a.send({ t: "watch", host: host.uuid });
    expect(await a.next("host")).toEqual({ t: "host", host: host.uuid, state: "open" });

    a.send({ t: "knock", host: host.uuid });
    expect((await h.next("knock")).from).toMatchObject({ uuid: anna.uuid, name: "Анна" });
    h.send({ t: "answer", guest: anna.uuid, accept: true });
    expect(await a.next("knock_result")).toMatchObject({ result: "accepted" });
    expect(await a.next("session")).toMatchObject({ role: "guest", peer: { name: "Боря" } });
    expect(await h.next("session")).toMatchObject({ role: "host", peer: { name: "Анна" } });

    a.send({ t: "pos", x: 33, y: 22 });
    expect(await h.next("pos")).toEqual({ t: "pos", x: 33, y: 22 });
    h.send({ t: "emote", id: "dance" });
    expect(await a.next("emote")).toEqual({ t: "emote", id: "dance" });

    await host.patch((save) => ({ ...save, storage: [{ itemId: RUG, count: 1 }] }));
    const placed = await host.call(ApiPaths.homeDecor, { op: "place", itemId: RUG, target: { mode: "lay", on: { kind: "floor" }, x: 10, y: 10, angle: 0, flip: false } });
    expect(placed.status).toBe(200);
    await a.next("home");

    h.send({ t: "leave" });
    expect(await a.next("end")).toEqual({ t: "end", reason: "host_left" });
    expect(VISIT.sessionMaxMs).toBeGreaterThan(0);
    h.ws.close();
    a.ws.close();
  });
});
