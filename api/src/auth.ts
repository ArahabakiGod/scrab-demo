// Device token: player id + HMAC signature with the server secret, verified without touching storage. The id inside is the internal save key, not the public player UUID that friends use to find a player.

import { createHmac, timingSafeEqual } from "node:crypto";

const ID_RE = /^[0-9a-f-]{36}$/;

function mac(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

function sameMac(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signToken(playerId: string, secret: string): string {
  return `${playerId}.${mac(playerId, secret)}`;
}

export function verifyToken(token: string, secret: string): string | null {
  const dot = token.indexOf(".");
  if (dot < 0) return null;
  const playerId = token.slice(0, dot);
  if (!ID_RE.test(playerId)) return null;
  return sameMac(token.slice(dot + 1), mac(playerId, secret)) ? playerId : null;
}

export function isPlayerId(id: string): boolean {
  return ID_RE.test(id);
}

export const LINK_TICKET_TTL_MS = 10 * 60 * 1000;

export interface LinkTicket {
  sub: string;
  guest: string;
  account: string;
  exp: number;
}

export function signTicket(t: LinkTicket, secret: string): string {
  const body = Buffer.from(JSON.stringify(t)).toString("base64url");
  return `${body}.${mac(`link.${body}`, secret)}`;
}

export function verifyTicket(ticket: string, secret: string, now: number): LinkTicket | null {
  const dot = ticket.indexOf(".");
  if (dot < 0) return null;
  const body = ticket.slice(0, dot);
  if (!sameMac(ticket.slice(dot + 1), mac(`link.${body}`, secret))) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LinkTicket;
    if (typeof t.sub !== "string" || !isPlayerId(t.guest) || !isPlayerId(t.account) || typeof t.exp !== "number") return null;
    return now <= t.exp ? t : null;
  } catch {
    return null;
  }
}

export const AD_TICKET_TTL_MS = 15 * 60 * 1000;

export interface AdTicket {
  p: string;
  a: string;
  i?: string;
  s?: string;
  n: string;
  exp: number;
}

export function signAdTicket(t: AdTicket, secret: string): string {
  const body = Buffer.from(JSON.stringify(t)).toString("base64url");
  return `${body}.${mac(`ad.${body}`, secret)}`;
}

export function verifyAdTicket(ticket: string, secret: string, now: number): AdTicket | null {
  const dot = ticket.indexOf(".");
  if (dot < 0) return null;
  const body = ticket.slice(0, dot);
  if (!sameMac(ticket.slice(dot + 1), mac(`ad.${body}`, secret))) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AdTicket;
    const text = (v: unknown) => v === undefined || typeof v === "string";
    if (!isPlayerId(t.p) || typeof t.a !== "string" || typeof t.n !== "string" || !text(t.i) || !text(t.s) || typeof t.exp !== "number") return null;
    return now <= t.exp ? t : null;
  } catch {
    return null;
  }
}
