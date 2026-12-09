import { cssUrl } from "./assetUrl";

export type PanelMaterial = "plank" | "paper";

export const PANEL_MATERIAL: PanelMaterial = "paper";

export function panelMaterial(): PanelMaterial {
  if (import.meta.env.DEV) {
    try {
      const v = localStorage.getItem("scrab.panel");
      if (v === "plank" || v === "paper") return v;
    } catch {
    }
  }
  return PANEL_MATERIAL;
}

export function panelVars(): Record<string, string> {
  return {
    "--panel-plank-a": cssUrl("art/ui/plank_1.webp"),
    "--panel-plank-b": cssUrl("art/ui/plank_4.webp"),
    "--panel-paper": cssUrl("art/ui/paper_letter_wide.webp"),
    "--paper-strip": cssUrl("art/ui/paper_strip.webp"),
    "--paper-sheet": cssUrl("art/ui/paper_letter.webp"),
    "--scroll-roller": cssUrl("art/ui/scroll_roller.webp"),
  };
}
