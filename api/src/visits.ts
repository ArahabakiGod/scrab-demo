// Co-op home visits: a guest knocks, the host lets them in, both crabs share one home in real time. Only rules and in-memory state here; transport is in visit-socket.ts, so the hub is tested with stub connections.

import type { ApiErrorCode } from "@scrab/shared/api";
import type { Clock } from "@scrab/shared/clock";
import {
  clampToFloor, parseClientMsg, VISIT, type FloorPos, type HostState, type KnockResult, type VisitClientMsg, type VisitEndReason, type VisitPeer,
  type VisitServerMsg, type VisitStatus,
} from "@scrab/shared/visit";

export interface VisitConn {
  send(data: string): void;
  close(): void;
}

export interface VisitDeps {
  clock: Clock;
  identify(token: string): Promise<VisitPeer | null>;
  profile(uuid: string): Promise<VisitPeer | null>;
  access(guest: string, host: string): Promise<ApiErrorCode | null>;
  homeId(host: string): Promise<string>;
}

const HELLO_WAIT_MS = 10_000;
const MAX_BAD_MESSAGES = 20;

interface Client {
  uuid: string;
  conn: VisitConn | null;
  status: VisitStatus;
  watching: string | null;
  lostAt: number | null;
  pos: FloorPos | null;
  posWindow: { at: number; n: number };
  lastEmoteAt: number;
}

interface Session {
  host: string;
  guest: string;
  homeId: string;
  peers: { host: VisitPeer; guest: VisitPeer };
  until: number;
  hostAwaySince: number | null;
}

interface Knock {
  guest: string;
  from: VisitPeer;
  at: number;
  answering: boolean;
}

interface ConnState {
  client: Client | null;
  queue: Promise<void>;
  bad: number;
}

export interface VisitHandle {
  message(raw: string): void;
  close(): void;
}

export class VisitHub {
  private readonly clients = new Map<string, Client>();
  private readonly sessions = new Map<string, Session>();
  private readonly sessionOf = new Map<string, Session>();
  private readonly knocks = new Map<string, Knock>();
  private readonly knocking = new Map<string, string>();
  private readonly cooldowns = new Map<string, number>();
  private readonly unnamed = new Map<VisitConn, number>();

  constructor(private readonly deps: VisitDeps) {}


  attach(conn: VisitConn): VisitHandle {
    const state: ConnState = { client: null, queue: Promise.resolve(), bad: 0 };
    this.unnamed.set(conn, this.deps.clock.now());
    return {
      message: (raw) => {
        state.queue = state.queue.then(() => this.handle(conn, state, raw)).catch((e) => console.error("visit", e));
      },
      close: () => {
        state.queue = state.queue.then(() => this.dropped(conn, state)).catch((e) => console.error("visit", e));
      },
    };
  }

  tick(): void {
    const now = this.deps.clock.now();
    for (const [conn, at] of this.unnamed) {
      if (now - at > HELLO_WAIT_MS) {
        this.unnamed.delete(conn);
        conn.close();
      }
    }
    for (const [host, k] of [...this.knocks]) {
      if (now - k.at >= VISIT.knockTtlMs * (k.answering ? 2 : 1)) this.finishKnock(host, "timeout");
    }
    for (const s of [...this.sessions.values()]) {
      const guest = this.clients.get(s.guest);
      const host = this.clients.get(s.host);
      if (now >= s.until) this.endSession(s, "timeout");
      else if ((guest?.lostAt ?? null) !== null && now - guest!.lostAt! >= VISIT.graceMs) this.endSession(s, "disconnect");
      else if ((host?.lostAt ?? null) !== null && now - host!.lostAt! >= VISIT.graceMs) this.endSession(s, "disconnect");
      else if (s.hostAwaySince !== null && now - s.hostAwaySince >= VISIT.hostAwayMs) this.endSession(s, "host_away");
    }
    for (const [key, until] of this.cooldowns) if (until <= now) this.cooldowns.delete(key);
  }


  online(uuid: string): boolean {
    return !!this.clients.get(uuid)?.conn;
  }

  hostState(uuid: string): HostState {
    const c = this.clients.get(uuid);
    if (!c?.conn) return "offline";
    if (c.status === "busy" || this.sessionOf.has(uuid) || this.knocks.has(uuid) || this.knocking.has(uuid)) return "busy";
    return "open";
  }

  homeChanged(host: string): void {
    const s = this.sessions.get(host);
    if (s) this.sendTo(s.guest, { t: "home" });
  }

  async revalidate(uuid: string): Promise<void> {
    const sessions = [...this.sessions.values()].filter((s) => s.host === uuid || s.guest === uuid);
    for (const s of sessions) {
      if ((await this.deps.access(s.guest, s.host)) && this.sessions.get(s.host) === s) this.endSession(s, "blocked");
    }
    for (const [host, k] of [...this.knocks]) {
      if (host !== uuid && k.guest !== uuid) continue;
      if ((await this.deps.access(k.guest, host)) && this.knocks.get(host) === k) this.finishKnock(host, "blocked");
    }
  }


  private async handle(conn: VisitConn, state: ConnState, raw: string): Promise<void> {
    const msg = parseClientMsg(raw);
    if (!msg) {
      if (++state.bad > MAX_BAD_MESSAGES) conn.close();
      return;
    }
    if (!state.client) {
      if (msg.t !== "hello") {
        conn.close();
        return;
      }
      await this.hello(conn, state, msg);
      return;
    }
    const client = state.client;
    if (client.conn !== conn) return;
    switch (msg.t) {
      case "hello":
        return;
      case "status":
        return this.setStatus(client, msg.status);
      case "watch":
        client.watching = msg.host;
        if (msg.host) this.sendTo(client.uuid, { t: "host", host: msg.host, state: this.hostState(msg.host) });
        return;
      case "knock":
        return this.knock(client, msg.host);
      case "cancel":
        return this.cancelKnock(client);
      case "answer":
        return this.answer(client, msg.guest, msg.accept);
      case "pos":
        return this.position(client, msg.x, msg.y);
      case "emote":
        return this.emote(client, msg.id);
      case "leave":
        return this.leave(client);
    }
  }

  private async hello(conn: VisitConn, state: ConnState, msg: Extract<VisitClientMsg, { t: "hello" }>): Promise<void> {
    const who = await this.deps.identify(msg.token);
    if (!who) {
      this.unnamed.delete(conn);
      conn.close();
      return;
    }
    this.unnamed.delete(conn);
    let client = this.clients.get(who.uuid);
    const returning = !!client && this.sessionOf.has(who.uuid);
    if (client?.conn && client.conn !== conn) {
      const old = client.conn;
      client.conn = null;
      this.sendRaw(old, { t: "end", reason: "replaced" });
      old.close();
    }
    if (!client) {
      client = { uuid: who.uuid, conn, status: msg.status, watching: null, lostAt: null, pos: null, posWindow: { at: 0, n: 0 }, lastEmoteAt: 0 };
      this.clients.set(who.uuid, client);
    }
    client.conn = conn;
    client.status = msg.status;
    client.lostAt = null;
    state.client = client;
    this.sendTo(who.uuid, { t: "ready", uuid: who.uuid, now: this.deps.clock.now() });
    const s = this.sessionOf.get(who.uuid);
    if (returning && s) {
      this.sendSession(s, who.uuid);
      this.tellPeer(s, who.uuid);
      if (s.host === who.uuid) this.hostStatus(s, msg.status);
    }
    this.notifyWatchers(who.uuid);
  }

  private dropped(conn: VisitConn, state: ConnState): void {
    this.unnamed.delete(conn);
    const client = state.client;
    if (!client || client.conn !== conn) return;
    client.conn = null;
    client.watching = null;
    const s = this.sessionOf.get(client.uuid);
    if (s) {
      client.lostAt = this.deps.clock.now();
      this.tellPeer(s, client.uuid);
    } else {
      this.forget(client);
    }
    this.notifyWatchers(client.uuid);
  }

  private forget(client: Client): void {
    const host = this.knocking.get(client.uuid);
    if (host) this.finishKnock(host, "cancelled");
    if (this.knocks.has(client.uuid)) this.finishKnock(client.uuid, "offline");
    this.clients.delete(client.uuid);
  }


  private setStatus(client: Client, status: VisitStatus): void {
    const was = client.status;
    client.status = status;
    const s = this.sessions.get(client.uuid);
    if (s) this.hostStatus(s, status);
    if (was !== status && (was === "busy" || status === "busy")) this.notifyWatchers(client.uuid);
  }

  private hostStatus(s: Session, status: VisitStatus): void {
    if (status === "busy") {
      this.endSession(s, "host_away");
      return;
    }
    if (status !== "home" && s.hostAwaySince === null) {
      s.hostAwaySince = this.deps.clock.now();
      this.tellPeer(s, s.host);
    } else if (status === "home" && s.hostAwaySince !== null) {
      s.hostAwaySince = null;
      this.tellPeer(s, s.host);
    }
  }


  private knockBlock(client: Client, host: string): KnockResult | null {
    if (client.uuid === host) return "blocked";
    if (this.sessionOf.has(client.uuid) || this.knocking.has(client.uuid) || this.knocks.has(client.uuid)) return "busy";
    const state = this.hostState(host);
    if (state === "offline") return "offline";
    if (state === "busy") return "busy";
    if ((this.cooldowns.get(`${client.uuid}>${host}`) ?? 0) > this.deps.clock.now()) return "wait";
    return null;
  }

  private async knock(client: Client, host: string): Promise<void> {
    const refuse = (result: KnockResult) => this.sendTo(client.uuid, { t: "knock_result", host, result });
    const early = this.knockBlock(client, host);
    if (early) return refuse(early);
    const [code, from] = await Promise.all([this.deps.access(client.uuid, host), this.deps.profile(client.uuid)]);
    if (code || !from) return refuse("blocked");
    const late = this.knockBlock(client, host);
    if (late) return refuse(late);
    if (client.conn === null) return;
    this.knocks.set(host, { guest: client.uuid, from, at: this.deps.clock.now(), answering: false });
    this.knocking.set(client.uuid, host);
    this.sendTo(host, { t: "knock", from, ttlMs: VISIT.knockTtlMs });
    this.notifyWatchers(host);
  }

  private cancelKnock(client: Client): void {
    const host = this.knocking.get(client.uuid);
    if (host) this.finishKnock(host, "cancelled");
  }

  private finishKnock(host: string, result: KnockResult | "cancelled"): void {
    const k = this.knocks.get(host);
    if (!k) return;
    this.knocks.delete(host);
    this.knocking.delete(k.guest);
    if (result === "declined" || result === "timeout") this.cooldowns.set(`${k.guest}>${host}`, this.deps.clock.now() + VISIT.knockCooldownMs);
    if (result !== "cancelled") this.sendTo(k.guest, { t: "knock_result", host, result });
    if (result !== "declined") this.sendTo(host, { t: "knock_end", from: k.guest });
    this.notifyWatchers(host);
  }

  private async answer(client: Client, guest: string, accept: boolean): Promise<void> {
    const k = this.knocks.get(client.uuid);
    if (!k || k.guest !== guest || k.answering) return;
    if (!accept) {
      this.finishKnock(client.uuid, "declined");
      return;
    }
    k.answering = true;
    const [code, host, homeId] = await Promise.all([this.deps.access(guest, client.uuid), this.deps.profile(client.uuid), this.deps.homeId(client.uuid)]);
    const guestClient = this.clients.get(guest);
    if (this.knocks.get(client.uuid) !== k) return;
    if (code || !host || !guestClient?.conn || !client.conn || client.status === "busy" || this.sessionOf.has(guest) || this.sessionOf.has(client.uuid)) {
      this.finishKnock(client.uuid, code ? "blocked" : client.status === "busy" ? "busy" : "offline");
      return;
    }
    this.knocks.delete(client.uuid);
    this.knocking.delete(guest);
    const now = this.deps.clock.now();
    const s: Session = { host: client.uuid, guest, homeId, peers: { host, guest: k.from }, until: now + VISIT.sessionMaxMs, hostAwaySince: client.status === "home" ? null : now };
    this.sessions.set(s.host, s);
    this.sessionOf.set(s.host, s);
    this.sessionOf.set(s.guest, s);
    client.pos = null;
    guestClient.pos = null;
    this.sendTo(guest, { t: "knock_result", host: client.uuid, result: "accepted" });
    this.sendSession(s, s.host);
    this.sendSession(s, s.guest);
    this.notifyWatchers(client.uuid);
  }


  private peerOf(s: Session, uuid: string): string {
    return s.host === uuid ? s.guest : s.host;
  }

  private sendSession(s: Session, to: string): void {
    const role = s.host === to ? "host" : "guest";
    const peerUuid = this.peerOf(s, to);
    this.sendTo(to, {
      t: "session",
      role,
      peer: role === "host" ? s.peers.guest : s.peers.host,
      homeId: s.homeId,
      until: s.until,
      peerPos: this.clients.get(peerUuid)?.pos ?? null,
      peerAway: role === "guest" && s.hostAwaySince !== null,
    });
  }

  private tellPeer(s: Session, about: string): void {
    const c = this.clients.get(about);
    const to = this.peerOf(s, about);
    if (to === s.guest) this.sendTo(to, { t: "peer", away: s.hostAwaySince !== null, lost: !c?.conn });
    else this.sendTo(to, { t: "peer", away: false, lost: !c?.conn });
  }

  private position(client: Client, x: number, y: number): void {
    const s = this.sessionOf.get(client.uuid);
    if (!s) return;
    const now = this.deps.clock.now();
    if (now - client.posWindow.at >= 1000) client.posWindow = { at: now, n: 0 };
    if (++client.posWindow.n > VISIT.posMaxPerSec) return;
    const pos = clampToFloor(s.homeId, x, y);
    client.pos = pos;
    this.sendTo(this.peerOf(s, client.uuid), { t: "pos", ...pos });
  }

  private emote(client: Client, id: string): void {
    const s = this.sessionOf.get(client.uuid);
    if (!s) return;
    const now = this.deps.clock.now();
    if (now - client.lastEmoteAt < VISIT.emoteCooldownMs) return;
    client.lastEmoteAt = now;
    this.sendTo(this.peerOf(s, client.uuid), { t: "emote", id });
  }

  private leave(client: Client): void {
    const s = this.sessionOf.get(client.uuid);
    if (s) this.endSession(s, s.host === client.uuid ? "host_left" : "guest_left");
    else this.cancelKnock(client);
  }

  private endSession(s: Session, reason: VisitEndReason): void {
    if (this.sessions.get(s.host) !== s) return;
    this.sessions.delete(s.host);
    this.sessionOf.delete(s.host);
    this.sessionOf.delete(s.guest);
    for (const uuid of [s.host, s.guest]) {
      const c = this.clients.get(uuid);
      if (!c) continue;
      c.pos = null;
      c.lostAt = null;
      this.sendTo(uuid, { t: "end", reason });
      if (!c.conn) this.forget(c);
    }
    this.notifyWatchers(s.host);
  }


  private notifyWatchers(host: string): void {
    const state = this.hostState(host);
    for (const c of this.clients.values()) {
      if (c.watching === host) this.sendTo(c.uuid, { t: "host", host, state });
    }
  }

  private sendTo(uuid: string, msg: VisitServerMsg): void {
    const conn = this.clients.get(uuid)?.conn;
    if (conn) this.sendRaw(conn, msg);
  }

  private sendRaw(conn: VisitConn, msg: VisitServerMsg): void {
    try {
      conn.send(JSON.stringify(msg));
    } catch {
      // соединение уже умерло: его закрытие дойдёт отдельно
    }
  }
}
