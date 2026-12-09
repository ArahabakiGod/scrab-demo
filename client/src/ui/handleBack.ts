import { useGame } from "../state/store";
import { runBack } from "./backStack";

export function handleBack(): void {
  if (runBack()) return;
  const s = useGame.getState();
  if (s.screen === "hub" && !s.sortie) s.goTo("home");
  else s.setExitAsk(true);
}
