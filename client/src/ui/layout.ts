import { useEffect } from "react";
import { create } from "zustand";

export type Orientation = "portrait" | "landscape";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LayoutState {
  orientation: Orientation;
  app: { w: number; h: number };
  field: { rect: Rect; appW: number; appH: number } | null;
  islandCard: { id: string; top: number } | null;
  setApp(w: number, h: number): void;
  setField(field: LayoutState["field"]): void;
  setIslandCard(card: LayoutState["islandCard"]): void;
}

function readOrientation(): Orientation {
  return typeof window !== "undefined" && window.innerWidth > window.innerHeight ? "landscape" : "portrait";
}

export const useLayout = create<LayoutState>((set) => ({
  orientation: readOrientation(),
  app: { w: 0, h: 0 },
  field: null,
  islandCard: null,
  setApp(w, h) {
    set((s) => (s.app.w === w && s.app.h === h ? s : { app: { w, h } }));
  },
  setField(field) {
    set({ field });
  },
  setIslandCard(islandCard) {
    set((s) => s.islandCard?.id === islandCard?.id && s.islandCard?.top === islandCard?.top ? s : { islandCard });
  },
}));

export function useOrientationWatch(): void {
  useEffect(() => {
    const update = () => useLayout.setState({ orientation: readOrientation() });
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
}
