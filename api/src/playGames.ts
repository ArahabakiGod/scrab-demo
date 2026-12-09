// Sign-in through Google Play Games Services: the client sends a one-time server auth code, the server exchanges it for an access token and asks Google who the player is.

import type { IdentityVerifier, VerifyResult } from "./google";

export const PGS_PREFIX = "pgs:";
export const PGS_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const PGS_PLAYER_URL = "https://games.googleapis.com/games/v1/players/me";

const REQUEST_TIMEOUT_MS = 8000;
const CODE_RE = /^[\x21-\x7e]{1,2048}$/;
const PLAYER_ID_RE = /^[0-9A-Za-z_-]{1,64}$/;

const unavailable: VerifyResult = { ok: false, error: "auth_unavailable" };
const invalid: VerifyResult = { ok: false, error: "auth_invalid" };

type FetchInit = { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal };
export type PlayGamesFetch = (url: string, init?: FetchInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface PlayGamesOptions {
  clientId: string;
  clientSecret: string;
  fetch?: PlayGamesFetch;
  tokenUrl?: string;
  playerUrl?: string;
}

function failure(status: number): VerifyResult {
  return status === 400 || status === 401 ? invalid : unavailable;
}

export function createPlayGamesVerifier({ clientId, clientSecret, fetch = globalThis.fetch as unknown as PlayGamesFetch, tokenUrl = PGS_TOKEN_URL, playerUrl = PGS_PLAYER_URL }: PlayGamesOptions): IdentityVerifier {
  return {
    async verify(credential) {
      if (!credential.startsWith(PGS_PREFIX)) return invalid;
      const code = credential.slice(PGS_PREFIX.length);
      if (!CODE_RE.test(code)) return invalid;
      try {
        const tokenRes = await fetch(tokenUrl, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code" }).toString(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!tokenRes.ok) return failure(tokenRes.status);
        const accessToken = ((await tokenRes.json()) as { access_token?: unknown }).access_token;
        if (typeof accessToken !== "string" || accessToken === "") return unavailable;

        const playerRes = await fetch(playerUrl, {
          headers: { authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!playerRes.ok) return playerRes.status === 401 ? invalid : unavailable;
        const playerId = ((await playerRes.json()) as { playerId?: unknown }).playerId;
        if (typeof playerId !== "string" || !PLAYER_ID_RE.test(playerId)) return invalid;
        return { ok: true, sub: `pgs-${playerId}` };
      } catch {
        return unavailable;
      }
    },
  };
}

export function withPlayGames(inner: IdentityVerifier, playGames: IdentityVerifier): IdentityVerifier {
  return { verify: (credential) => (credential.startsWith(PGS_PREFIX) ? playGames.verify(credential) : inner.verify(credential)) };
}
