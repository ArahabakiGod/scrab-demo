// Co-op visit socket: one self-reconnecting connection per game. Transport only; what messages mean is decided in state/visit.ts. Without it the game works as before, only knocking and co-op visits are lost.

import type { VisitClientMsg, VisitServerMsg, VisitStatus } from "@scrab/shared/visit";
import { currentToken, onTokenChange, visitSocketUrl } from "./api";

const RETRY_MIN_MS = 1000;
const RETRY_MAX_MS = 30_000;

export interface VisitSocketHandlers {
  status(): VisitStatus;
  onOpen(): void;
  onClose(): void;
  onMessage(msg: VisitServerMsg): void;
}

class VisitSocket {
  private ws: WebSocket | null = null;
  private wanted = false;
  private replaced = false;
  private retries = 0;
  private timer = 0;
  private handlers: VisitSocketHandlers | null = null;

  constructor() {
    onTokenChange(() => {
      if (this.wanted) this.restart();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible" || !this.wanted) return;
      this.replaced = false;
      if (!this.connected) this.connect();
    });
  }

  get connected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  start(handlers: VisitSocketHandlers): void {
    this.handlers = handlers;
    this.wanted = true;
    if (!this.ws && !this.timer) this.connect();
  }

  stop(): void {
    this.wanted = false;
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.drop();
  }

  restart(): void {
    this.drop();
    this.replaced = false;
    this.retries = 0;
    window.clearTimeout(this.timer);
    this.timer = 0;
    if (this.wanted) this.connect();
  }

  markReplaced(): void {
    this.replaced = true;
  }

  send(msg: VisitClientMsg): boolean {
    if (!this.connected) return false;
    this.ws!.send(JSON.stringify(msg));
    return true;
  }

  private drop(): void {
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null;
    try {
      ws.close();
    } catch {
    }
  }

  private connect(): void {
    const token = currentToken();
    const handlers = this.handlers;
    if (!token || !handlers || this.replaced) return;
    this.timer = 0;
    let ws: WebSocket;
    try {
      ws = new WebSocket(visitSocketUrl());
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
      ws.send(JSON.stringify({ t: "hello", token, status: handlers.status() } satisfies VisitClientMsg));
      handlers.onOpen();
    };
    ws.onmessage = (e) => {
      let msg: VisitServerMsg;
      try {
        msg = JSON.parse(String(e.data)) as VisitServerMsg;
      } catch {
        return;
      }
      if (msg && typeof msg.t === "string") handlers.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      handlers.onClose();
      this.scheduleRetry();
    };
    ws.onerror = () => {
    };
  }

  private scheduleRetry(): void {
    if (!this.wanted || this.replaced || this.timer) return;
    const base = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** this.retries++);
    this.timer = window.setTimeout(() => this.connect(), base * (0.75 + Math.random() * 0.5));
  }
}

export const visitSocket = new VisitSocket();
