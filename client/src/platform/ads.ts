import type { AdStore } from "@scrab/shared/api";
import { isNative } from "./app";

export interface AdProof {
  store: AdStore;
  proof: string;
}

export interface NativeAds {
  showRewarded(ticket: string): Promise<AdProof>;
}

export class AdCancelled extends Error {
  constructor() {
    super("Ad cancelled");
  }
}

export class AdsUnavailable extends Error {
  constructor() {
    super("Ads are not available");
  }
}

function nativeAds(): NativeAds | null {
  return null;
}

const devEnabled = import.meta.env.DEV;

export const adsSupported = (): boolean => (isNative ? nativeAds() !== null : devEnabled);

export async function showRewardedAd(ticket: string): Promise<AdProof> {
  const native = isNative ? nativeAds() : null;
  if (native) return native.showRewarded(ticket);
  if (devEnabled && !isNative) return (await import("./devAd")).showDevAd();
  throw new AdsUnavailable();
}
