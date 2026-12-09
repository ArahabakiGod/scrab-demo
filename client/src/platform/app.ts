import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";

export const isNative = Capacitor.isNativePlatform();

export function onBackButton(handler: () => void): () => void {
  if (!isNative) return () => {};
  const sub = App.addListener("backButton", handler);
  return () => void sub.then((h) => h.remove());
}

export async function exitApp(): Promise<void> {
  if (isNative) await App.exitApp();
  else window.close();
}
