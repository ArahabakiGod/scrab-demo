import { ApiPaths, type StateResponse } from "@scrab/shared/api";
import { itemsData } from "@scrab/shared/data";
import type { SaveData } from "@scrab/shared/save";
import { siteLayout } from "@scrab/shared/sortie";
import { paletteOf, pieceTraits, TONES } from "@scrab/shared/traits";
import { describe, expect, it } from "vitest";
import { newPlayer, publicSave } from "./commands";
import { colorKey, paletteComplete, stateColors, toneHex } from "./palette";
import { T0, testServer } from "./testing";

const palettes = [...new Set(itemsData.items.map((i) => i.traits?.palette).filter((p): p is string => !!p))];

const bare = (): SaveData => ({ ...newPlayer(T0, "UTC"), storage: [] });

function siteKeys(save: SaveData, zone: string): string[] {
  const site = save.sites[zone]!;
  const keys: string[] = [];
  siteLayout(site).items.forEach((it, idx) => {
    const palette = paletteOf(it.itemId);
    if (!palette) return;
    for (let k = 0; k < it.count; k++) keys.push(colorKey(palette, pieceTraits(it.itemId, site.seed, idx, k)!.tone!));
  });
  return keys;
}

describe("холсты-палитры на сервере", () => {
  it("у каждого холста из items.json полная таблица цветов", () => {
    for (const p of palettes) expect(paletteComplete(p), `нет таблицы холста ${p}: python client/tools/art-import.py palette`).toBe(true);
    expect(toneHex(palettes[0]!, TONES - 1)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("клиент получает цвета штук на складе, но не всю палитру", () => {
    const tone = 517;
    const save: SaveData = { ...bare(), storage: [{ itemId: "sea_glass", count: 1, traits: { tone, size: "small" } }] };
    const colors = stateColors(publicSave(save));
    expect(colors[colorKey("sea_glass", tone)]).toBe(toneHex("sea_glass", tone));
    expect(Object.keys(colors).filter((k) => k.startsWith("sea_glass:")).length).toBeLessThan(TONES / 10);
  });

  it("штуки места, где игрок уже был, приходят в цвете; у нетронутых мест цвета скрыты вместе с seed", () => {
    const save = bare();
    const zone = Object.keys(save.sites).find((z) => siteKeys(save, z).length > 0);
    expect(zone, "нужна зона с находками в цвете").toBeDefined();
    const keys = siteKeys(save, zone!);
    expect(Object.keys(stateColors(publicSave(save)))).toEqual([]);
    const visited: SaveData = { ...save, sites: { ...save.sites, [zone!]: { ...save.sites[zone!]!, visits: 1 } } };
    const colors = stateColors(publicSave(visited));
    for (const k of keys) expect(colors[k]).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("каждый ответ с состоянием несёт карту цветов", async () => {
    const server = testServer();
    const d = server.device();
    await d.guest();
    const r = await d.call<StateResponse>(ApiPaths.state);
    expect(r.status).toBe(200);
    expect(r.json.colors).toBeTypeOf("object");
  });
});
