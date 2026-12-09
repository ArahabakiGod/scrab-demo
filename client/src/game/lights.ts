import * as Phaser from "phaser";
import type { ItemTraits } from "@scrab/shared/traits";
import { traitHex } from "./itemLook";
import { lightHex } from "./partsLook";
import { getItem, type ItemFlameDef, type LightKind } from "@scrab/shared/data";

export interface LightSpot {
  x: number;
  y: number;
  r: number;
  color: string;
  power: number;
  flicker?: number;
}

export const MAX_LIGHTS = 10;

const owners = new Map<string, LightSpot[]>();

export function publishLights(owner: string, list: LightSpot[]) {
  if (list.length === 0) owners.delete(owner);
  else owners.set(owner, list);
}

export function clearLights(owner: string) {
  owners.delete(owner);
}

export function allLights(): LightSpot[] {
  const out: LightSpot[] = [];
  for (const l of owners.values()) out.push(...l);
  return out.length <= MAX_LIGHTS ? out : out.sort((a, b) => b.power - a.power).slice(0, MAX_LIGHTS);
}

export function worldToClient(scene: Phaser.Scene, wx: number, wy: number): { x: number; y: number; k: number } {
  const cam = scene.cameras.main;
  const rect = scene.game.canvas.getBoundingClientRect();
  const css = rect.width / scene.scale.width;
  const sx = (wx - cam.worldView.x) * cam.zoom + cam.x;
  const sy = (wy - cam.worldView.y) * cam.zoom + cam.y;
  return { x: rect.left + sx * css, y: rect.top + sy * css, k: cam.zoom * css };
}

export function itemLight(
  itemId: string,
  traits: ItemTraits | undefined,
): { color: string; cm: number; power: number; kind: LightKind; flame?: ItemFlameDef; flicker?: number } | null {
  let def;
  try {
    def = getItem(itemId).light;
  } catch {
    return null;
  }
  if (!def) return null;
  const color = lightHex(itemId, traits) ?? (def.color === "trait" ? (traitHex(itemId, traits) ?? "#FFFFFF") : def.color);
  return { color, cm: def.cm, power: def.power, kind: def.kind, flame: def.flame, flicker: def.kind === "flame" ? def.flicker : undefined };
}
