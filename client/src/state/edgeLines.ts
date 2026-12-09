import { create } from "zustand";

export interface EdgeLine {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface EdgeLinesState {
  lines: EdgeLine[];
  set(lines: EdgeLine[]): void;
}

export const useEdgeLines = create<EdgeLinesState>((set) => ({
  lines: [],
  set: (lines) => set({ lines }),
}));
