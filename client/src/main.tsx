import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { siteLayout } from "@scrab/shared/sortie";
import { useHub } from "./state/hub";
import { useGame } from "./state/store";
import { useHomeEdit } from "./state/homeEdit";
import { useHomeTap } from "./state/homeTap";
import { useVisit } from "./state/visit";
import { visitSocket } from "./net/visitSocket";
import { useLookOverride } from "./state/world";
import { handleBack } from "./ui/handleBack";
import { installUiInputGuard } from "./ui/inputGuard";
import { installAudio } from "./game/audioCore";
import { installMusic } from "./game/music";
import { installSoundCues } from "./game/soundCues";
import { installWeatherSound } from "./game/weatherSound";
import "@fontsource/caveat/500.css";
import "@fontsource/caveat/700.css";
import "./styles.css";
import "./ui-refresh.css";

if (import.meta.env.DEV || import.meta.env.VITE_PROBE || import.meta.env.VITE_PERF) {
  void import("./probe").then((m) => m.installPerf());
  const setLook = (o: { hour?: number | null; weather?: string | null } | null) => useLookOverride.getState().set(o ?? { hour: null, weather: null });
  Object.assign(window, { __scrab: { useGame, useHub, useHomeEdit, useHomeTap, useVisit, siteLayout, back: handleBack, setLook, stopVisits: () => visitSocket.stop() } });
}

if (import.meta.env.VITE_DEMO === "true") await import("./demo/install");

const rootEl = document.getElementById("root")!;
createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
installUiInputGuard(rootEl);
installAudio();
installSoundCues();
installWeatherSound();
installMusic();
