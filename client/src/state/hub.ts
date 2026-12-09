// Selection on the hub map: whether the island or a region map is shown and what is highlighted. Kept apart from the game store because it is the state of one screen.

import { create } from "zustand";
import type { HubNodeDef } from "@scrab/shared/data";
import { ck, t } from "../i18n";

export type HubView = "island" | "region";

interface HubSelection {
  view: HubView;
  region: string | null;
  selected: string | null;
  switched: boolean;
  select(id: string | null): void;
  openIsland(): void;
  openRegion(id: string): void;
}

export const useHub = create<HubSelection>((set) => ({
  view: "region",
  region: null,
  selected: null,
  switched: false,
  select: (id) => set({ selected: id }),
  openIsland: () => set({ view: "island", selected: null, switched: true }),
  openRegion: (id) => set({ view: "region", region: id, selected: null, switched: true }),
}));

export function hubNodeName(node: HubNodeDef): string {
  if (node.kind === "home") return t(ck.home(node.ref!, "name"));
  if (node.kind === "zone") return t(ck.location(node.ref!));
  return t(ck.hub(node.id));
}

export function formatTimeLeft(ms: number): string {
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? t("beach.time_left", { h, m }) : t("beach.time_left_min", { m });
}
