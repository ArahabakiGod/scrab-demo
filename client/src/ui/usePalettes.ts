import { useSyncExternalStore } from "react";
import { onPaletteLoad, paletteVersion } from "../game/palette";

export function usePalettes(): number {
  return useSyncExternalStore(onPaletteLoad, paletteVersion);
}
