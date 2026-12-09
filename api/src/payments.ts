// Purchase verification, pluggable like Google sign-in. Not configured (default): every receipt answers pay_unavailable and nothing is credited. Dev mode (non-production only) accepts a fake receipt so the shop can be tested.

import type { PayStore } from "@scrab/shared/api";

export interface Receipt {
  store: PayStore;
  sku: string;
  token: string;
}

export type PurchaseVerifyResult = { ok: true; orderId: string } | { ok: false; error: "pay_unavailable" | "pay_invalid" };

export interface PurchaseVerifier {
  verify(receipt: Receipt): Promise<PurchaseVerifyResult>;
}

export const unavailablePayments: PurchaseVerifier = { verify: async () => ({ ok: false, error: "pay_unavailable" }) };

const DEV_TOKEN = /^dev:[A-Za-z0-9_.:-]{1,128}$/;

export const devPayments: PurchaseVerifier = {
  async verify({ store, sku, token }) {
    if (store !== "dev") return { ok: false, error: "pay_unavailable" };
    if (!DEV_TOKEN.test(token)) return { ok: false, error: "pay_invalid" };
    return { ok: true, orderId: `${sku}:${token}` };
  },
};

export function paymentsFromEnv(env: Record<string, string | undefined>): { verifier: PurchaseVerifier; dev: boolean } {
  const dev = env.SCRAB_DEV_PAY === "1";
  if (dev && env.NODE_ENV === "production") throw new Error("SCRAB_DEV_PAY=1 is not allowed in production");
  return { verifier: dev ? devPayments : unavailablePayments, dev };
}
