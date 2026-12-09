// WebSocket for co-op home visits: a thin layer between the ws library and VisitHub. No game rules here, only connection handling, keep-alive pings and the hub's one-second tick.

import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { ApiPaths } from "@scrab/shared/api";
import type { VisitHub } from "./visits";

const MAX_PAYLOAD = 2048;
const KEEP_ALIVE_MS = 25_000;
const MAX_BUFFERED = 256 * 1024;

const text = (data: RawData): string => (Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer)).toString("utf8");

export function attachVisitSocket(server: Server, hub: VisitHub): () => void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  const alive = new WeakSet<WebSocket>();

  wss.on("connection", (ws) => {
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    const handle = hub.attach({
      send: (data) => {
        if (ws.readyState !== ws.OPEN) return;
        if (ws.bufferedAmount > MAX_BUFFERED) return ws.terminate();
        ws.send(data);
      },
      close: () => ws.close(),
    });
    ws.on("message", (data, isBinary) => {
      if (!isBinary) handle.message(text(data));
    });
    ws.on("close", () => handle.close());
    ws.on("error", () => ws.terminate());
  });

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== ApiPaths.visitSocket) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  };
  server.on("upgrade", onUpgrade);

  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, KEEP_ALIVE_MS);
  const tick = setInterval(() => hub.tick(), 1000);

  return () => {
    clearInterval(ping);
    clearInterval(tick);
    server.off("upgrade", onUpgrade);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  };
}
