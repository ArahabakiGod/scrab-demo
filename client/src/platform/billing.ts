import type { PayStore } from "@scrab/shared/api";
import { isNative } from "./app";

export interface Receipt {
  store: PayStore;
  token: string;
}

export interface NativeBilling {
  prices(skus: string[]): Promise<Record<string, string>>;
  purchase(sku: string): Promise<Receipt>;
}

export class PurchaseCancelled extends Error {
  constructor() {
    super("Purchase cancelled");
  }
}

export class BillingUnavailable extends Error {
  constructor() {
    super("Billing is not available on this platform");
  }
}

function nativeBilling(): NativeBilling | null {
  return null;
}

const devEnabled = import.meta.env.DEV;

export async function storePrices(skus: string[]): Promise<Record<string, string>> {
  const native = isNative ? nativeBilling() : null;
  if (!native) return {};
  try {
    return await native.prices(skus);
  } catch {
    return {};
  }
}

export async function purchase(sku: string): Promise<Receipt> {
  const native = isNative ? nativeBilling() : null;
  if (native) return native.purchase(sku);
  if (devEnabled && !isNative) return { store: "dev", token: `dev:${sku}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}` };
  throw new BillingUnavailable();
}
