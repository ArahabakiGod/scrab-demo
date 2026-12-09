import { describe, expect, it } from "vitest";
import { hubData, merchantsData, npcHomesData } from "./data";
import { canPlaceDecor, homeDef, targetOf, type HomeLayout } from "./home";
import { npcHomeLayout, npcPlacement } from "./npcHomes";

describe("дома знакомых (npc_homes.json)", () => {
  for (const h of npcHomesData.homes) {
    it(`${h.id}: хозяин есть, точка карты ведёт сюда`, () => {
      expect(merchantsData.merchants.some((m) => m.id === h.merchant)).toBe(true);
      expect(hubData.nodes.some((n) => n.kind === "friend_home" && n.ref === h.merchant)).toBe(true);
      expect(homeDef(h.id).floor).toEqual(h.floor);
    });

    it(`${h.id}: каждая вещь стоит по правилам редактора дома, uid не повторяются`, () => {
      const layout: HomeLayout = { items: [] };
      const uids = new Set<string>();
      for (const item of h.items) {
        const p = npcPlacement(item);
        expect(uids.has(p.uid), `повтор uid ${p.uid}`).toBe(false);
        uids.add(p.uid);
        expect(canPlaceDecor(h.id, layout, p.itemId, targetOf(p)), `${p.uid} (${p.itemId}) на ${item.on} в ${p.x}, ${p.y}`).toBe(true);
        layout.items.push(p);
      }
      expect(npcHomeLayout(h).items).toHaveLength(h.items.length);
    });
  }
});
