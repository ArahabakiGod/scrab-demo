// Request rate limiting (friend-code guessing, sign-in, guest creation, account deletion): fixed windows per key with in-memory counters. Enough for a single process; several processes would need a shared counter store.

import type { Clock } from "@scrab/shared/clock";

export interface RateRule {
  limit: number;
  windowMs: number;
}

export interface RateLimits {
  guest: RateRule;
  googleAuth: RateRule;
  friendRequest: RateRule;
  deleteAccount: RateRule;
  mailSend: RateRule;
}

export const DEFAULT_RATE_LIMITS: RateLimits = {
  guest: { limit: 30, windowMs: 60_000 },
  googleAuth: { limit: 20, windowMs: 60_000 },
  friendRequest: { limit: 10, windowMs: 60_000 },
  deleteAccount: { limit: 3, windowMs: 60_000 },
  mailSend: { limit: 20, windowMs: 60_000 },
};

const SWEEP_AT = 5000;

interface Bucket {
  count: number;
  resetAt: number;
}

export type RateVerdict = { ok: true } | { ok: false; retryAfterSec: number };

export function createRateLimiter(clock: Clock) {
  const buckets = new Map<string, Bucket>();
  return {
    hit(key: string, rule: RateRule): RateVerdict {
      const now = clock.now();
      if (buckets.size >= SWEEP_AT) for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
      let b = buckets.get(key);
      if (!b || b.resetAt <= now) {
        b = { count: 0, resetAt: now + rule.windowMs };
        buckets.set(key, b);
      }
      if (b.count >= rule.limit) return { ok: false, retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
      b.count++;
      return { ok: true };
    },
    size: () => buckets.size,
  };
}

export type RateLimiter = ReturnType<typeof createRateLimiter>;

export function clientAddress(socketAddress: string | undefined, forwardedFor: string | undefined, trustProxy: boolean): string {
  if (trustProxy && forwardedFor) {
    const last = forwardedFor.split(",").pop()?.trim();
    if (last) return last;
  }
  return socketAddress || "unknown";
}
