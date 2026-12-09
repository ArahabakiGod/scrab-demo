import { npcHomesData, type HomeDef, type NpcHomeDef, type NpcHomeItem } from "./data";
import type { HomeLayout, Placement, Surface } from "./home";
import { friendshipLevel, friendshipOf } from "./merchants";
import type { SaveData } from "./save";

export function npcHome(id: string): NpcHomeDef | undefined {
  return npcHomesData.homes.find((h) => h.id === id);
}

export function npcHomeOf(merchantId: string): NpcHomeDef | undefined {
  return npcHomesData.homes.find((h) => h.merchant === merchantId);
}

export function npcHomeDef(id: string): HomeDef | undefined {
  const h = npcHome(id);
  return h && { id: h.id, name: "", unlock_level: 1, cost: null, doorbell: h.doorbell, floor: h.floor, wall_cm: h.wall_cm, shelves: h.shelves, bonus: null, desc: "" };
}

export function npcSurface(on: string): Surface | null {
  const [kind, a, b] = on.split(":");
  if (kind === "floor" || kind === "wall") return a === undefined ? { kind } : null;
  if (kind === "shelf" && a !== undefined && /^\d+$/.test(a)) return { kind, shelf: Number(a) };
  if (kind === "item" && a) return { kind, uid: a };
  if (kind === "slot" && a && b) return { kind, uid: a, slot: b };
  return null;
}

export function npcPlacement(it: NpcHomeItem): Placement {
  const on = npcSurface(it.on);
  if (!on) throw new Error(`npc home item ${it.uid}: bad surface ${it.on}`);
  return {
    uid: it.uid,
    itemId: it.item,
    mode: it.mode,
    on,
    x: it.x,
    y: it.y,
    angle: it.angle ?? 0,
    flip: it.flip ?? false,
    z: on.kind === "floor" ? it.y : 0,
    ...(it.scale !== undefined ? { scale: it.scale } : {}),
    ...(it.traits ? { traits: it.traits } : {}),
  };
}

export function npcHomeLayout(h: NpcHomeDef): HomeLayout {
  return { items: h.items.map(npcPlacement) };
}

export function npcHomeOpen(save: SaveData, h: NpcHomeDef): boolean {
  return friendshipLevel(friendshipOf(save, h.merchant)) >= h.friendship;
}
