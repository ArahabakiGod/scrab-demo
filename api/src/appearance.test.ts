import { describe, expect, it } from "vitest";
import { ApiPaths, type StateResponse } from "@scrab/shared/api";
import { defaultAppearance } from "@scrab/shared/appearance";
import { testServer, withProgress } from "./testing";
import { setAppearance, startSortie } from "./commands";

describe("редактор персонажа по HTTP", () => {
  it("сохраняет образ, повторяет идемпотентно, возвращает после загрузки, не меняет валюту и склад", async () => {
    const d = testServer().device(); await d.guest();
    await d.patch((s) => ({ ...withProgress("Примеркин")(s), storage: [{ itemId: "cos_straw_hat", count: 1 }] }));
    const before = await d.save();
    const look = { ...defaultAppearance(), colors: { shell: "mint", legs: "rose", claws: "sea", pack: "coral" }, head: "cos_straw_hat" };
    expect((await d.call(ApiPaths.crabAppearance, look)).status).toBe(200);
    expect((await d.call(ApiPaths.crabAppearance, look)).status).toBe(200);
    const loaded = await d.call<StateResponse>(ApiPaths.state);
    expect(loaded.json.save.crab.appearance).toEqual(look);
    expect(loaded.json.save.storage).toEqual(before.storage);
    expect(loaded.json.save.currencies).toEqual(before.currencies);
    expect((await d.call(ApiPaths.crabAppearance, defaultAppearance())).status).toBe(200);
    expect((await d.save()).crab.appearance).toEqual(defaultAppearance());
  });
  it("отвергает подделки и не сохраняет частичный образ", async () => {
    const d = testServer().device(); await d.guest(); await d.patch(withProgress("Клешня"));
    for (const bad of [
      { ...defaultAppearance(), head: "cos_straw_hat" },
      { ...defaultAppearance(), colors: { ...defaultAppearance().colors, legs: "unknown" } },
      { ...defaultAppearance(), color: "mint" },
      { ...defaultAppearance(), face: "bottle_cap" },
      { ...defaultAppearance(), admin: true },
      { colors: { shell: "mint" } }, null,
    ]) expect((await d.call(ApiPaths.crabAppearance, bad)).status).toBe(400);
    expect((await d.save()).crab.appearance).toEqual(defaultAppearance());
  });
  it("не меняет образ во время вылазки", async () => {
    const server = testServer(), d = server.device(); await d.guest(); await d.patch(withProgress("Клешня"));
    const save = await d.save();
    const started = startSortie(save, Object.keys(save.sites)[0]!, server.clock.now(), "appearance-test");
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(setAppearance(started.save, { ...defaultAppearance(), colors: { ...defaultAppearance().colors, shell: "sea" } })).toEqual({ ok: false, error: "sortie_active" });
  });
});
