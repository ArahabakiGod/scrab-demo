import { describe, expect, it } from "vitest";
import type { ApiErrorCode } from "@scrab/shared/api";
import { createFixedClock } from "@scrab/shared/clock";
import { VISIT, type VisitPeer, type VisitServerMsg } from "@scrab/shared/visit";
import { VisitHub, type VisitConn } from "./visits";

const T0 = Date.UTC(2026, 6, 1, 12);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const peers: Record<string, VisitPeer> = {
  anna: { uuid: uuid(1), name: "Анна", level: 3 },
  boris: { uuid: uuid(2), name: "Боря", level: 4 },
  vera: { uuid: uuid(3), name: "Вера", level: 5 },
};
const byUuid = new Map(Object.values(peers).map((p) => [p.uuid, p]));

class FakeConn implements VisitConn {
  msgs: VisitServerMsg[] = [];
  closed = false;
  send(data: string) {
    this.msgs.push(JSON.parse(data) as VisitServerMsg);
  }
  close() {
    this.closed = true;
  }
  of<T extends VisitServerMsg["t"]>(t: T) {
    return this.msgs.filter((m): m is Extract<VisitServerMsg, { t: T }> => m.t === t);
  }
  last<T extends VisitServerMsg["t"]>(t: T) {
    return this.of(t).at(-1);
  }
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function setup() {
  const clock = createFixedClock(T0);
  const blocked = new Set<string>();
  const hub = new VisitHub({
    clock,
    identify: async (token) => peers[token] ?? null,
    profile: async (id) => byUuid.get(id) ?? null,
    access: async (guest, host): Promise<ApiErrorCode | null> => (blocked.has(`${guest}>${host}`) ? "visit_closed" : null),
    homeId: async () => "dune_burrow",
  });
  const join = async (who: string, status: "home" | "away" | "busy" = "home") => {
    const conn = new FakeConn();
    const handle = hub.attach(conn);
    handle.message(JSON.stringify({ t: "hello", token: who, status }));
    await flush();
    const say = async (msg: object) => {
      handle.message(JSON.stringify(msg));
      await flush();
    };
    return { conn, handle, say, uuid: peers[who]?.uuid ?? "" };
  };
  return { clock, hub, join, blocked };
}

async function visitStarted() {
  const s = setup();
  const host = await s.join("boris");
  const guest = await s.join("anna");
  await guest.say({ t: "knock", host: host.uuid });
  await host.say({ t: "answer", guest: guest.uuid, accept: true });
  return { ...s, host, guest };
}

describe("подключение", () => {
  it("hello с верным токеном: ready; с неверным или первым не hello — соединение закрывается", async () => {
    const s = setup();
    const ok = await s.join("anna");
    expect(ok.conn.last("ready")).toMatchObject({ t: "ready", uuid: peers.anna!.uuid });
    expect(s.hub.online(peers.anna!.uuid)).toBe(true);

    const bad = await s.join("nobody");
    expect(bad.conn.closed).toBe(true);
    expect(bad.conn.of("ready")).toHaveLength(0);

    const rude = new FakeConn();
    s.hub.attach(rude).message(JSON.stringify({ t: "knock", host: uuid(2) }));
    await flush();
    expect(rude.closed).toBe(true);
  });

  it("соединение, не назвавшееся за 10 с, закрывается по ходу часов", async () => {
    const s = setup();
    const quiet = new FakeConn();
    s.hub.attach(quiet);
    s.clock.advance(5_000);
    s.hub.tick();
    expect(quiet.closed).toBe(false);
    s.clock.advance(6_000);
    s.hub.tick();
    expect(quiet.closed).toBe(true);
  });

  it("мусор не ломает соединение, а слишком много мусора закрывает его", async () => {
    const s = setup();
    const a = await s.join("anna");
    await a.say({ t: "pos", x: "oops" });
    expect(a.conn.closed).toBe(false);
    for (let i = 0; i < 30; i++) a.handle.message("не json");
    await flush();
    expect(a.conn.closed).toBe(true);
  });

  it("тот же игрок с другого устройства вытесняет прежнее соединение", async () => {
    const s = setup();
    const first = await s.join("anna");
    const second = await s.join("anna");
    expect(first.conn.closed).toBe(true);
    expect(first.conn.last("end")).toEqual({ t: "end", reason: "replaced" });
    first.handle.close();
    await flush();
    expect(s.hub.online(peers.anna!.uuid)).toBe(true);
    expect(second.conn.closed).toBe(false);
  });
});

describe("стук", () => {
  it("гость стучится, хозяин впускает: оба получают визит с ролями и напарником", async () => {
    const { host, guest, hub } = await visitStarted();
    expect(host.conn.last("knock")).toMatchObject({ from: peers.anna, ttlMs: VISIT.knockTtlMs });
    expect(guest.conn.last("knock_result")).toEqual({ t: "knock_result", host: peers.boris!.uuid, result: "accepted" });
    expect(host.conn.last("session")).toMatchObject({ role: "host", peer: peers.anna, homeId: "dune_burrow", peerAway: false });
    expect(guest.conn.last("session")).toMatchObject({ role: "guest", peer: peers.boris, homeId: "dune_burrow", peerAway: false });
    expect(hub.hostState(peers.boris!.uuid)).toBe("busy");
  });

  it("не больше двух крабов: третий получает «занято»", async () => {
    const { host, join } = await visitStarted();
    const third = await join("vera");
    await third.say({ t: "knock", host: host.uuid });
    expect(third.conn.last("knock_result")).toMatchObject({ result: "busy" });
    expect(host.conn.of("knock")).toHaveLength(1);
  });

  it("хозяину нет в сети — offline; хозяин на вылазке — busy; закрытый дом — blocked; к себе нельзя", async () => {
    const s = setup();
    const guest = await s.join("anna");
    await guest.say({ t: "knock", host: peers.boris!.uuid });
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "offline" });

    const host = await s.join("boris", "busy");
    await guest.say({ t: "knock", host: host.uuid });
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "busy" });
    await host.say({ t: "status", status: "home" });

    s.blocked.add(`${guest.uuid}>${host.uuid}`);
    await guest.say({ t: "knock", host: host.uuid });
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "blocked" });
    expect(host.conn.of("knock")).toHaveLength(0);

    await guest.say({ t: "knock", host: guest.uuid });
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "blocked" });
  });

  it("хозяин отвечает одному: второму гостю «занято», пока ответ не дан", async () => {
    const s = setup();
    const host = await s.join("boris");
    const anna = await s.join("anna");
    const vera = await s.join("vera");
    await anna.say({ t: "knock", host: host.uuid });
    await vera.say({ t: "knock", host: host.uuid });
    expect(vera.conn.last("knock_result")).toMatchObject({ result: "busy" });
    await host.say({ t: "knock", host: vera.uuid });
    expect(host.conn.last("knock_result")).toMatchObject({ result: "busy" });
  });

  it("отказ: гость узнаёт, и тому же хозяину стучаться можно только после паузы", async () => {
    const s = setup();
    const host = await s.join("boris");
    const guest = await s.join("anna");
    await guest.say({ t: "knock", host: host.uuid });
    await host.say({ t: "answer", guest: guest.uuid, accept: false });
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "declined" });
    expect(s.hub.hostState(host.uuid)).toBe("open");

    await guest.say({ t: "knock", host: host.uuid });
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "wait" });
    s.clock.advance(VISIT.knockCooldownMs + 1);
    s.hub.tick();
    await guest.say({ t: "knock", host: host.uuid });
    expect(host.conn.of("knock")).toHaveLength(2);
  });

  it("хозяин молчит 60 секунд: гость получает timeout, у хозяина окно закрывается", async () => {
    const s = setup();
    const host = await s.join("boris");
    const guest = await s.join("anna");
    await guest.say({ t: "knock", host: host.uuid });
    s.clock.advance(VISIT.knockTtlMs - 1);
    s.hub.tick();
    expect(guest.conn.of("knock_result")).toHaveLength(0);
    s.clock.advance(2);
    s.hub.tick();
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "timeout" });
    expect(host.conn.last("knock_end")).toEqual({ t: "knock_end", from: guest.uuid });
    await host.say({ t: "answer", guest: guest.uuid, accept: true });
    expect(host.conn.of("session")).toHaveLength(0);
  });

  it("гость передумал или пропал: хозяину сообщают, что отвечать не на что", async () => {
    const s = setup();
    const host = await s.join("boris");
    const guest = await s.join("anna");
    await guest.say({ t: "knock", host: host.uuid });
    await guest.say({ t: "cancel" });
    expect(host.conn.last("knock_end")).toBeTruthy();
    expect(guest.conn.of("knock_result")).toHaveLength(0);

    await guest.say({ t: "knock", host: host.uuid });
    guest.handle.close();
    await flush();
    expect(host.conn.of("knock_end")).toHaveLength(2);
    expect(s.hub.hostState(host.uuid)).toBe("open");
  });

  it("чужой ответ на стук не принимается: отвечать может только тот, кому стучат", async () => {
    const s = setup();
    const host = await s.join("boris");
    const guest = await s.join("anna");
    const vera = await s.join("vera");
    await guest.say({ t: "knock", host: host.uuid });
    await vera.say({ t: "answer", guest: guest.uuid, accept: true });
    expect(guest.conn.of("session")).toHaveLength(0);
    await host.say({ t: "answer", guest: vera.uuid, accept: true });
    expect(guest.conn.of("session")).toHaveLength(0);
  });

  it("дом закрыли, пока хозяин думал: визит не начинается", async () => {
    const s = setup();
    const host = await s.join("boris");
    const guest = await s.join("anna");
    await guest.say({ t: "knock", host: host.uuid });
    s.blocked.add(`${guest.uuid}>${host.uuid}`);
    await host.say({ t: "answer", guest: guest.uuid, accept: true });
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "blocked" });
    expect(host.conn.of("session")).toHaveLength(0);
  });
});

describe("наблюдение за домом", () => {
  it("тот, кто смотрит снимок, узнаёт, можно ли постучаться, и следит за переменами", async () => {
    const s = setup();
    const guest = await s.join("anna");
    await guest.say({ t: "watch", host: peers.boris!.uuid });
    expect(guest.conn.last("host")).toEqual({ t: "host", host: peers.boris!.uuid, state: "offline" });

    const host = await s.join("boris");
    expect(guest.conn.last("host")).toMatchObject({ state: "open" });
    await host.say({ t: "status", status: "busy" });
    expect(guest.conn.last("host")).toMatchObject({ state: "busy" });
    await host.say({ t: "status", status: "home" });
    expect(guest.conn.last("host")).toMatchObject({ state: "open" });
    host.handle.close();
    await flush();
    expect(guest.conn.last("host")).toMatchObject({ state: "offline" });
  });
});

describe("совместный визит", () => {
  it("положение и эмоции доходят до напарника; положение прижато к полу", async () => {
    const { host, guest } = await visitStarted();
    await guest.say({ t: "pos", x: 30.04, y: 20 });
    expect(host.conn.last("pos")).toEqual({ t: "pos", x: 30, y: 20 });
    await guest.say({ t: "pos", x: 9999, y: -50 });
    const floor = host.conn.last("pos")!;
    expect(floor.x).toBeLessThan(500);
    expect(floor.y).toBe(0);
    await host.say({ t: "pos", x: 10, y: 10 });
    expect(guest.conn.last("pos")).toEqual({ t: "pos", x: 10, y: 10 });

    await guest.say({ t: "emote", id: "wave" });
    expect(host.conn.last("emote")).toEqual({ t: "emote", id: "wave" });
  });

  it("вне визита положение и эмоции никому не уходят", async () => {
    const s = setup();
    const a = await s.join("anna");
    const b = await s.join("boris");
    await a.say({ t: "pos", x: 5, y: 5 });
    await a.say({ t: "emote", id: "wave" });
    expect(b.conn.of("pos")).toHaveLength(0);
    expect(b.conn.of("emote")).toHaveLength(0);
  });

  it("частота положений ограничена, эмоции — паузой; чужая эмоция отбрасывается", async () => {
    const { host, guest, clock } = await visitStarted();
    for (let i = 0; i < VISIT.posMaxPerSec + 10; i++) guest.handle.message(JSON.stringify({ t: "pos", x: i % 50, y: 5 }));
    await flush();
    expect(host.conn.of("pos")).toHaveLength(VISIT.posMaxPerSec);
    clock.advance(1000);
    await guest.say({ t: "pos", x: 1, y: 1 });
    expect(host.conn.of("pos")).toHaveLength(VISIT.posMaxPerSec + 1);

    await guest.say({ t: "emote", id: "heart" });
    await guest.say({ t: "emote", id: "clap_claws" });
    expect(host.conn.of("emote")).toHaveLength(1);
    clock.advance(VISIT.emoteCooldownMs);
    await guest.say({ t: "emote", id: "clap_claws" });
    expect(host.conn.of("emote")).toHaveLength(2);
    await guest.say({ t: "emote", id: "rude" });
    expect(host.conn.of("emote")).toHaveLength(2);
  });

  it("гость уходит или хозяин провожает: визит кончается у обоих, дом снова открыт", async () => {
    const { host, guest, hub } = await visitStarted();
    await guest.say({ t: "leave" });
    expect(host.conn.last("end")).toEqual({ t: "end", reason: "guest_left" });
    expect(guest.conn.last("end")).toEqual({ t: "end", reason: "guest_left" });
    expect(hub.hostState(host.uuid)).toBe("open");

    await guest.say({ t: "knock", host: host.uuid });
    await host.say({ t: "answer", guest: guest.uuid, accept: true });
    await host.say({ t: "leave" });
    expect(guest.conn.last("end")).toEqual({ t: "end", reason: "host_left" });
  });

  it("визит не дольше 30 минут", async () => {
    const { host, guest, clock, hub } = await visitStarted();
    clock.advance(VISIT.sessionMaxMs - 1);
    hub.tick();
    expect(guest.conn.of("end")).toHaveLength(0);
    clock.advance(2);
    hub.tick();
    expect(guest.conn.last("end")).toEqual({ t: "end", reason: "timeout" });
    expect(host.conn.last("end")).toEqual({ t: "end", reason: "timeout" });
  });

  it("хозяин вышел на карту: гость видит, что его нет; вернулся за минуту — визит продолжается, нет — кончается", async () => {
    const { host, guest, clock, hub } = await visitStarted();
    await host.say({ t: "status", status: "away" });
    expect(guest.conn.last("peer")).toEqual({ t: "peer", away: true, lost: false });
    clock.advance(VISIT.hostAwayMs - 1000);
    hub.tick();
    await host.say({ t: "status", status: "home" });
    expect(guest.conn.last("peer")).toEqual({ t: "peer", away: false, lost: false });
    clock.advance(VISIT.hostAwayMs * 2);
    hub.tick();
    expect(guest.conn.of("end")).toHaveLength(0);

    await host.say({ t: "status", status: "away" });
    clock.advance(VISIT.hostAwayMs);
    hub.tick();
    expect(guest.conn.last("end")).toEqual({ t: "end", reason: "host_away" });
  });

  it("хозяин ушёл на вылазку: визит кончается сразу", async () => {
    const { host, guest } = await visitStarted();
    await host.say({ t: "status", status: "busy" });
    expect(guest.conn.last("end")).toEqual({ t: "end", reason: "host_away" });
    expect(host.conn.last("end")).toEqual({ t: "end", reason: "host_away" });
  });

  it("обрыв связи: напарник видит потерю, вернувшийся в срок продолжает визит с того места, где был", async () => {
    const { host, guest, join, clock, hub } = await visitStarted();
    await guest.say({ t: "pos", x: 40, y: 25 });
    guest.handle.close();
    await flush();
    expect(host.conn.last("peer")).toEqual({ t: "peer", away: false, lost: true });
    expect(hub.online(guest.uuid)).toBe(false);

    clock.advance(VISIT.graceMs - 1000);
    hub.tick();
    const back = await join("anna");
    expect(back.conn.last("session")).toMatchObject({ role: "guest", peer: peers.boris });
    expect(host.conn.last("peer")).toEqual({ t: "peer", away: false, lost: false });
    await host.say({ t: "pos", x: 11, y: 12 });
    expect(back.conn.last("pos")).toEqual({ t: "pos", x: 11, y: 12 });
    clock.advance(VISIT.graceMs * 2);
    hub.tick();
    expect(host.conn.of("end")).toHaveLength(0);
  });

  it("не вернулся за 12 секунд — визит кончается, пропавший забыт", async () => {
    const { host, guest, clock, hub } = await visitStarted();
    guest.handle.close();
    await flush();
    clock.advance(VISIT.graceMs);
    hub.tick();
    expect(host.conn.last("end")).toEqual({ t: "end", reason: "disconnect" });
    expect(hub.online(guest.uuid)).toBe(false);
    expect(hub.hostState(host.uuid)).toBe("open");
  });

  it("хозяин переставил вещи: гость получает сигнал перечитать снимок", async () => {
    const { host, guest, hub } = await visitStarted();
    hub.homeChanged(host.uuid);
    expect(guest.conn.last("home")).toEqual({ t: "home" });
    expect(host.conn.of("home")).toHaveLength(0);
  });

  it("дом закрыли или дружба кончилась посреди визита: revalidate прекращает визит", async () => {
    const { host, guest, hub, blocked } = await visitStarted();
    await hub.revalidate(host.uuid);
    expect(guest.conn.of("end")).toHaveLength(0);
    blocked.add(`${guest.uuid}>${host.uuid}`);
    await hub.revalidate(host.uuid);
    expect(guest.conn.last("end")).toEqual({ t: "end", reason: "blocked" });
    expect(host.conn.last("end")).toEqual({ t: "end", reason: "blocked" });
  });

  it("то же для ждущего ответа стука", async () => {
    const s = setup();
    const host = await s.join("boris");
    const guest = await s.join("anna");
    await guest.say({ t: "knock", host: host.uuid });
    s.blocked.add(`${guest.uuid}>${host.uuid}`);
    await s.hub.revalidate(guest.uuid);
    expect(guest.conn.last("knock_result")).toMatchObject({ result: "blocked" });
    expect(host.conn.last("knock_end")).toBeTruthy();
  });
});
