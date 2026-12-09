import { create } from "zustand";
import { useGame } from "./store";

interface PhotoModeState {
  active: boolean;
  album: { pick: ((id: string) => void) | null } | null;
  viewer: { owner: string; id: string } | null;

  enter(): void;
  exit(): void;
  openAlbum(pick?: (id: string) => void): void;
  closeAlbum(): void;
  view(owner: string, id: string): void;
  closeViewer(): void;
}

export const usePhotoMode = create<PhotoModeState>((set) => ({
  active: false,
  album: null,
  viewer: null,
  enter: () => set({ active: true }),
  exit: () => set({ active: false }),
  openAlbum: (pick) => set({ album: { pick: pick ?? null } }),
  closeAlbum: () => set({ album: null }),
  view: (owner, id) => set({ viewer: { owner, id } }),
  closeViewer: () => set({ viewer: null }),
}));

useGame.subscribe((s, prev) => {
  if (s.screen !== prev.screen) usePhotoMode.setState({ active: false, album: null, viewer: null });
});
