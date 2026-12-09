// Home visits: who may enter, the co-op protocol and its limits. Pure logic without DOM or network: the server decides with it and the client parses the same messages.

import { socialData } from "./data";
import { homeDef } from "./home";
import type { CrabProfile } from "./profile";

export type HomePrivacy = "everyone" | "friends" | "nobody";

export const HOME_PRIVACIES = socialData.home_visits.privacy as readonly HomePrivacy[];
export const DEFAULT_HOME_PRIVACY = socialData.home_visits.default_privacy as HomePrivacy;
export const isHomePrivacy = (v: unknown): v is HomePrivacy => typeof v === "string" && (HOME_PRIVACIES as readonly string[]).includes(v);

export const EMOTE_IDS = socialData.home_visits.emotes as readonly string[];
export const isEmote = (v: unknown): v is string => typeof v === "string" && EMOTE_IDS.includes(v);

export const VISIT = {
  unlockLevel: socialData.home_visits.unlock_level,
  knockTtlMs: socialData.home_visits.co_presence.request_timeout_sec * 1000,
  sessionMaxMs: socialData.home_visits.co_presence.session_max_minutes * 60_000,
  graceMs: socialData.home_visits.co_presence.reconnect_grace_sec * 1000,
  hostAwayMs: socialData.home_visits.co_presence.host_away_grace_sec * 1000,
  knockCooldownMs: socialData.home_visits.co_presence.knock_cooldown_sec * 1000,
  posSendMs: Math.round(1000 / socialData.home_visits.limits.pos_send_hz),
  posMaxPerSec: socialData.home_visits.limits.pos_max_per_sec,
  emoteCooldownMs: socialData.home_visits.limits.emote_cooldown_ms,
} as const;

export type VisitBlock = "visit_locked" | "visit_closed";

export function visitBlock(guest: { level: number }, host: { level: number; privacy: HomePrivacy }, friends: boolean): VisitBlock | null {
  if (guest.level < VISIT.unlockLevel) return "visit_locked";
  if (host.level < VISIT.unlockLevel || host.privacy === "nobody") return "visit_closed";
  if (host.privacy === "friends" && !friends) return "visit_closed";
  return null;
}

export interface VisitPeer {
  uuid: string;
  name: string | null;
  level: number;
  profile?: CrabProfile;
  appearance?: import("./appearance").CrabAppearance;
}

export type VisitStatus = "home" | "away" | "busy";
export const isVisitStatus = (v: unknown): v is VisitStatus => v === "home" || v === "away" || v === "busy";

export type HostState = "offline" | "open" | "busy";

export interface FloorPos {
  x: number;
  y: number;
}

export function clampToFloor(homeId: string, x: number, y: number): FloorPos {
  const [w, d] = homeDef(homeId).floor;
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  return { x: Math.round(clamp(x, w) * 10) / 10, y: Math.round(clamp(y, d) * 10) / 10 };
}


export type VisitClientMsg =
  | { t: "hello"; token: string; status: VisitStatus }
  | { t: "status"; status: VisitStatus }
  | { t: "watch"; host: string | null }
  | { t: "knock"; host: string }
  | { t: "cancel" }
  | { t: "answer"; guest: string; accept: boolean }
  | { t: "pos"; x: number; y: number }
  | { t: "emote"; id: string }
  | { t: "leave" };

export type KnockResult =
  | "accepted"
  | "declined"
  | "timeout"
  | "busy"
  | "offline"
  | "wait"
  | "blocked";

export type VisitEndReason =
  | "guest_left"
  | "host_left"
  | "host_away"
  | "disconnect"
  | "timeout"
  | "blocked"
  | "replaced";

export type VisitServerMsg =
  | { t: "ready"; uuid: string; now: number }
  | { t: "host"; host: string; state: HostState }
  | { t: "knock"; from: VisitPeer; ttlMs: number }
  | { t: "knock_end"; from: string }
  | { t: "knock_result"; host: string; result: KnockResult }
  | { t: "session"; role: "host" | "guest"; peer: VisitPeer; homeId: string; until: number; peerPos: FloorPos | null; peerAway: boolean }
  | { t: "pos"; x: number; y: number }
  | { t: "emote"; id: string }
  | { t: "peer"; away: boolean; lost: boolean }
  | { t: "home" }
  | { t: "end"; reason: VisitEndReason };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);
const isCm = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 10_000;

export function parseClientMsg(raw: string): VisitClientMsg | null {
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(v)) return null;
  switch (v.t) {
    case "hello":
      return typeof v.token === "string" && v.token.length > 0 && v.token.length < 512 && isVisitStatus(v.status) ? { t: "hello", token: v.token, status: v.status } : null;
    case "status":
      return isVisitStatus(v.status) ? { t: "status", status: v.status } : null;
    case "watch":
      return v.host === null || isUuid(v.host) ? { t: "watch", host: v.host } : null;
    case "knock":
      return isUuid(v.host) ? { t: "knock", host: v.host } : null;
    case "cancel":
      return { t: "cancel" };
    case "answer":
      return isUuid(v.guest) && typeof v.accept === "boolean" ? { t: "answer", guest: v.guest, accept: v.accept } : null;
    case "pos":
      return isCm(v.x) && isCm(v.y) ? { t: "pos", x: v.x, y: v.y } : null;
    case "emote":
      return isEmote(v.id) ? { t: "emote", id: v.id } : null;
    case "leave":
      return { t: "leave" };
    default:
      return null;
  }
}
