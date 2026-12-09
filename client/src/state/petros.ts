import { create } from "zustand";

export type PetrosPhase = "off" | "land" | "carry";

interface PetrosState {
  phase: PetrosPhase;
  set(phase: PetrosPhase): void;
}

export const usePetros = create<PetrosState>((set) => ({ phase: "off", set: (phase) => set({ phase }) }));

export const PETROS_LAND_MS = 900;
