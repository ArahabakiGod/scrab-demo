import { create } from "zustand";

export const CLOUD_TIME = { closeMs: 380, openMs: 620, stagger: 110, maxClosedMs: 6000 };

export type CurtainPhase = "idle" | "away" | "closed" | "open";

export const useCloudCurtain = create<{ phase: CurtainPhase }>(() => ({ phase: "idle" }));

const frames = (n: number) => new Promise<void>((r) => {
  const step = (left: number) => (left <= 0 ? r() : requestAnimationFrame(() => step(left - 1)));
  step(n);
});
const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

let safety = 0;
let done = 0;

export async function closeClouds(): Promise<void> {
  window.clearTimeout(done);
  useCloudCurtain.setState({ phase: "away" });
  await frames(2);
  useCloudCurtain.setState({ phase: "closed" });
  await wait(CLOUD_TIME.closeMs + CLOUD_TIME.stagger);
  window.clearTimeout(safety);
  safety = window.setTimeout(openClouds, CLOUD_TIME.maxClosedMs);
}

export function openClouds() {
  window.clearTimeout(safety);
  const { phase } = useCloudCurtain.getState();
  if (phase === "idle" || phase === "open") return;
  useCloudCurtain.setState({ phase: "open" });
  window.clearTimeout(done);
  done = window.setTimeout(() => useCloudCurtain.setState({ phase: "idle" }), CLOUD_TIME.openMs + CLOUD_TIME.stagger + 50);
}
