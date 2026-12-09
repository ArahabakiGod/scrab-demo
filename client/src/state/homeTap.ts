import { create } from "zustand";
import type { ItemAction } from "../ui/ItemActions";

export interface ActionBubble {
  uid: string;
  itemId: string;
  x: number;
  y: number;
  actions: ItemAction[];
}

export interface SceneRequest {
  kind: "feed" | "sleep";
  uid: string;
  n: number;
}

interface HomeTapState {
  bubble: ActionBubble | null;
  postcard: string | null;
  request: SceneRequest | null;
  sleeping: boolean;
  ask(kind: SceneRequest["kind"], uid: string): void;
  close(): void;
}

export const useHomeTap = create<HomeTapState>((set, get) => ({
  bubble: null,
  postcard: null,
  request: null,
  sleeping: false,
  ask(kind, uid) {
    set({ request: { kind, uid, n: (get().request?.n ?? 0) + 1 }, bubble: null });
  },
  close() {
    set({ bubble: null, postcard: null });
  },
}));
