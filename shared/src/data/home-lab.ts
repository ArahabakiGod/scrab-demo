import json from "../../data/home-lab.json";

export type LabItem = "table" | "chair" | "bottle" | "bucket" | "rug" | "frame";
export type LabMode = "stand" | "lay" | "hang";
export type LabSurface =
  "floor" | "table" | "shelf" | `shelf:${number}` | "wall";
export interface LabShelf {
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
}
export type Vec3 = [number, number, number];
export interface LabBody {
  center: Vec3;
  size: Vec3;
}
export interface LabPose {
  id: LabItem;
  mode: LabMode;
  surface: LabSurface;
  x: number;
  z: number;
  angle: number;
}
export interface LabItemDef {
  itemId: string;
  modes: LabMode[];
  surfaces: LabSurface[];
  support: Partial<Record<LabMode, [number, number]>>;
  bodies: Partial<Record<LabMode, LabBody[]>>;
  top?: { width: number; depth: number; height: number };
}
export interface HomeLabData {
  room: { width: number; depth: number; height: number };
  shelf: LabShelf;
  shelves?: LabShelf[];
  walk: { speed: number; radius: number; height: number; spriteWidth: number };
  items: Record<LabItem, LabItemDef>;
  initial: LabPose[];
}

export const homeLabData = json as unknown as HomeLabData;
