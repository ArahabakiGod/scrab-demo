import { Capacitor } from "@capacitor/core";
import { ScreenOrientation } from "@capacitor/screen-orientation";

export type OrientationMode = "portrait" | "free";

export function setOrientationMode(mode: OrientationMode): void {
  if (!Capacitor.isNativePlatform()) return;
  const done = mode === "portrait" ? ScreenOrientation.lock({ orientation: "portrait" }) : ScreenOrientation.unlock();
  void done.catch(() => {});
}
