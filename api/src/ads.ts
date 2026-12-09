// Rewarded-ad verification, pluggable like payments and Google sign-in. Not configured (default): every view answers ad_unavailable and nothing is granted. Dev mode (non-production only) accepts a fake receipt.

import type { AdStore } from "@scrab/shared/api";

export interface AdView {
  store: AdStore;
  ticket: string;
  proof: string;
}

export type AdVerifyResult = { ok: true; adId: string } | { ok: false; error: "ad_unavailable" | "ad_invalid" };

export interface AdVerifier {
  verify(view: AdView): Promise<AdVerifyResult>;
}

export const unavailableAds: AdVerifier = { verify: async () => ({ ok: false, error: "ad_unavailable" }) };

const DEV_PROOF = /^dev:[A-Za-z0-9_.:-]{1,128}$/;

export const devAds: AdVerifier = {
  async verify({ store, ticket, proof }) {
    if (store !== "dev") return { ok: false, error: "ad_unavailable" };
    if (!DEV_PROOF.test(proof)) return { ok: false, error: "ad_invalid" };
    return { ok: true, adId: ticket };
  },
};

export function adsFromEnv(env: Record<string, string | undefined>): { verifier: AdVerifier; dev: boolean } {
  const dev = env.SCRAB_DEV_ADS === "1";
  if (dev && env.NODE_ENV === "production") throw new Error("SCRAB_DEV_ADS=1 is not allowed in production");
  return { verifier: dev ? devAds : unavailableAds, dev };
}
