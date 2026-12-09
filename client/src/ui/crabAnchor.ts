import { create } from "zustand";
export const useCrabAnchor = create<{ active: boolean; x: number; y: number }>(() => ({ active: false, x: 0, y: 0 }));
