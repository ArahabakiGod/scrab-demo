// Google sign-in verification, pluggable: the app receives an IdentityVerifier and does not know whether it is real. Real: Google ID token (RS256, JWKS). Not configured: every sign-in answers auth_unavailable. Dev (non-production only): "dev:<name>" without Google.

import { createPublicKey, verify as verifySignature, type KeyObject } from "node:crypto";

type Jwk = { kty?: string; kid?: string; n?: string; e?: string; alg?: string; use?: string };
import type { Clock } from "@scrab/shared/clock";
import { createPlayGamesVerifier, withPlayGames, type PlayGamesFetch } from "./playGames";

export type VerifyResult = { ok: true; sub: string } | { ok: false; error: "auth_invalid" | "auth_unavailable" };

export interface IdentityVerifier {
  verify(credential: string): Promise<VerifyResult>;
}

export const GOOGLE_CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = ["accounts.google.com", "https://accounts.google.com"];
const CLOCK_SKEW_MS = 60_000;
const CERTS_DEFAULT_TTL_MS = 60 * 60 * 1000;
const CERTS_MAX_TTL_MS = 24 * 60 * 60 * 1000;
const CERTS_REFETCH_MIN_MS = 60_000;
const SUB_RE = /^[0-9A-Za-z_-]{1,255}$/;

const unavailable: VerifyResult = { ok: false, error: "auth_unavailable" };
const invalid: VerifyResult = { ok: false, error: "auth_invalid" };

export const unavailableVerifier: IdentityVerifier = { verify: async () => unavailable };

type FetchLike = (url: string) => Promise<{ ok: boolean; headers: { get(name: string): string | null }; json(): Promise<unknown> }>;

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function maxAge(cacheControl: string | null): number {
  const m = /max-age=(\d+)/.exec(cacheControl ?? "");
  return m ? Math.min(Number(m[1]) * 1000, CERTS_MAX_TTL_MS) : CERTS_DEFAULT_TTL_MS;
}

export interface GoogleVerifierOptions {
  clientIds: readonly string[];
  clock: Clock;
  fetch?: FetchLike;
  certsUrl?: string;
}

export function createGoogleVerifier({ clientIds, clock, fetch = globalThis.fetch as unknown as FetchLike, certsUrl = GOOGLE_CERTS_URL }: GoogleVerifierOptions): IdentityVerifier {
  if (clientIds.length === 0) return unavailableVerifier;
  let keys = new Map<string, KeyObject>();
  let expiresAt = 0;
  let fetchedAt = -Infinity;

  const loadKeys = async (): Promise<boolean> => {
    fetchedAt = clock.now();
    try {
      const res = await fetch(certsUrl);
      if (!res.ok) return false;
      const body = (await res.json()) as { keys?: Jwk[] };
      const next = new Map<string, KeyObject>();
      for (const jwk of body.keys ?? []) {
        if (jwk.kty !== "RSA" || typeof jwk.kid !== "string") continue;
        next.set(jwk.kid, createPublicKey({ key: jwk, format: "jwk" }));
      }
      keys = next;
      expiresAt = clock.now() + maxAge(res.headers.get("cache-control"));
      return true;
    } catch {
      return false;
    }
  };

  const keyFor = async (kid: string): Promise<KeyObject | null | "down"> => {
    const now = clock.now();
    if (now >= expiresAt || (!keys.has(kid) && now - fetchedAt >= CERTS_REFETCH_MIN_MS)) {
      const ok = await loadKeys();
      if (!ok && keys.size === 0) return "down";
    }
    return keys.get(kid) ?? null;
  };

  return {
    async verify(token) {
      const parts = token.split(".");
      if (parts.length !== 3) return invalid;
      const [h, p, s] = parts as [string, string, string];
      const header = decodeJson(h);
      const claims = decodeJson(p);
      if (!header || !claims) return invalid;
      if (header.alg !== "RS256" || typeof header.kid !== "string") return invalid;

      const key = await keyFor(header.kid);
      if (key === "down") return unavailable;
      if (!key) return invalid;
      if (!verifySignature("sha256", Buffer.from(`${h}.${p}`), key, Buffer.from(s, "base64url"))) return invalid;

      const now = clock.now();
      const { iss, aud, exp, iat, sub } = claims;
      if (typeof iss !== "string" || !GOOGLE_ISSUERS.includes(iss)) return invalid;
      const auds = Array.isArray(aud) ? aud : [aud];
      if (!auds.some((a) => typeof a === "string" && clientIds.includes(a))) return invalid;
      if (typeof exp !== "number" || exp * 1000 + CLOCK_SKEW_MS < now) return invalid;
      if (typeof iat === "number" && iat * 1000 - CLOCK_SKEW_MS > now) return invalid;
      if (typeof sub !== "string" || !SUB_RE.test(sub)) return invalid;
      return { ok: true, sub };
    },
  };
}

const DEV_PREFIX = "dev:";
const DEV_NAME_RE = /^[a-z0-9_-]{1,32}$/i;

export function withDevLogins(inner: IdentityVerifier): IdentityVerifier {
  return {
    async verify(credential) {
      if (!credential.startsWith(DEV_PREFIX)) return inner.verify(credential);
      const name = credential.slice(DEV_PREFIX.length).toLowerCase();
      return DEV_NAME_RE.test(name) ? { ok: true, sub: `dev-${name}` } : invalid;
    },
  };
}

export interface GoogleSetup {
  verifier: IdentityVerifier;
  google: boolean;
  playGames: boolean;
  dev: boolean;
}

export function googleFromEnv(env: Record<string, string | undefined>, clock: Clock, fetch?: FetchLike, playGamesFetch?: PlayGamesFetch): GoogleSetup {
  const clientIds = (env.GOOGLE_OAUTH_CLIENT_ID ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const clientSecret = (env.GOOGLE_OAUTH_CLIENT_SECRET ?? "").trim();
  const dev = env.SCRAB_DEV_AUTH === "1";
  if (dev && env.NODE_ENV === "production") throw new Error("SCRAB_DEV_AUTH=1 is not allowed in production");
  const real = createGoogleVerifier({ clientIds, clock, fetch });
  const base = dev ? withDevLogins(real) : real;
  const playGames = clientIds.length > 0 && clientSecret !== "";
  const pgs = playGames ? createPlayGamesVerifier({ clientId: clientIds[0]!, clientSecret, fetch: playGamesFetch }) : unavailableVerifier;
  return { verifier: withPlayGames(base, pgs), google: clientIds.length > 0, playGames, dev };
}
