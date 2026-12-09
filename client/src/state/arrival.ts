import { create } from "zustand";
import { useGame } from "./store";

interface ArrivalState {
  pending: boolean;
  playing: boolean;
}

export const useArrival = create<ArrivalState>(() => ({ pending: true, playing: false }));

useGame.subscribe((s, prev) => {
  if (s.screen === "home" && prev.screen !== "home") useArrival.setState({ pending: true });
});
