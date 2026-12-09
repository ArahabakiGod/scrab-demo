import { EventBus, GameEvents } from "../game/EventBus";
import { closeClouds, openClouds } from "./cloudCurtain";
import { useGame, type Screen } from "./store";

const MAX_MS = 8000;
const SCENE: Partial<Record<Screen, string>> = { hub: "HubMap", home: "Home" };

let busy = false;

export async function goBehindClouds(screen: Screen): Promise<void> {
  if (busy) return;
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (calm) {
    useGame.setState({ screen });
    return;
  }
  busy = true;
  try {
    const key = SCENE[screen];
    const ready = new Promise<void>((resolve) => {
      const onReady = (k: string) => {
        if (k !== key) return;
        EventBus.off(GameEvents.SceneReady, onReady);
        resolve();
      };
      EventBus.on(GameEvents.SceneReady, onReady);
      window.setTimeout(() => {
        EventBus.off(GameEvents.SceneReady, onReady);
        resolve();
      }, MAX_MS);
    });
    await closeClouds();
    useGame.setState({ screen });
    await ready;
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    openClouds();
  } finally {
    busy = false;
  }
}
