import { describe, expect, it } from "vitest";
import { ApiPaths, type StateResponse, type SortieFinishResponse } from "@scrab/shared/api";
import { siteLayout, sortieDig, replaySortie } from "@scrab/shared/sortie";
import { storageCount } from "@scrab/shared/inventory";
import { getItem } from "@scrab/shared/data";
import { supplyStaminaGain } from "@scrab/shared/supplies";

const snack = (sortie: Parameters<typeof supplyStaminaGain>[1]) => supplyStaminaGain(getItem("con_seaweed_snack"), sortie);
import { testServer, graduate } from "./testing";

const USE_ID = "7aa92c0b-793b-472f-b458-86fc7b969e90";
async function player() {
  const server = testServer();
  const d = server.device();
  await d.guest();
  await d.patch((save) => ({ ...graduate(save), crab: { ...save.crab, name: "Краб", level: 5 }, storage: [{ itemId: "con_seaweed_snack", count: 3 }] }));
  const siteId = Object.keys((await d.save()).sites)[0]!;
  const started = await d.call<StateResponse>(ApiPaths.sortieStart, { siteId });
  expect(started.status).toBe(200);
  return { d, started: started.json };
}

describe("использование припасов через HTTP", () => {
  it("списывает штуку один раз при повторе того же HTTP-запроса", async () => {
    const { d, started } = await player();
    const request = { sortieId: started.save.sortie!.id, itemId: "con_seaweed_snack", useId: USE_ID };
    const first = await d.call<StateResponse>(ApiPaths.sortieSupply, request);
    const again = await d.call<StateResponse>(ApiPaths.sortieSupply, request);
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.json.save.sortie!.stamina).toBe(started.save.sortie!.stamina + snack(started.save.sortie!));
    expect(storageCount((await d.save()).storage, request.itemId)).toBe(2);
  });
  it("сохраняет накопленные удары при наложении клиентского журнала и завершении вылазки", async () => {
    const { d, started } = await player();
    const sortie = started.save.sortie!;
    const layout = siteLayout(started.save.sites[sortie.siteId]!);
    const cell = Array.from({ length: layout.w * layout.h }, (_, i) => i).find((i) => sortieDig(started.save, sortie, i).result.ok)!;
    const action = { t: "dig" as const, cell };
    const local = sortieDig(started.save, sortie, cell);
    expect(local.result.ok).toBe(true);
    const supply = await d.call<StateResponse>(ApiPaths.sortieSupply, { sortieId: sortie.id, itemId: "con_seaweed_snack", useId: USE_ID });
    const adopted = replaySortie(supply.json.save, supply.json.save.sortie!, [action]);
    expect(adopted.applied).toBe(1);
    expect(adopted.sortie.stamina).toBe(local.sortie.stamina + snack(sortie));
    const finished = await d.call<SortieFinishResponse>(ApiPaths.sortieFinish, { sortieId: sortie.id, actions: [action] });
    expect(finished.status).toBe(200);
    expect(finished.json.save.sortie).toBeNull();
    expect(storageCount(finished.json.save.storage, "con_seaweed_snack")).toBe(2);
  });
  it("отклоняет подделку вылазки и некорректный id запроса", async () => {
    const { d } = await player();
    expect((await d.call(ApiPaths.sortieSupply, { sortieId: "not-mine", itemId: "con_seaweed_snack", useId: USE_ID })).status).toBe(409);
    expect((await d.call(ApiPaths.sortieSupply, { sortieId: "not-mine", itemId: "con_seaweed_snack", useId: "invalid" })).status).toBe(400);
  });
  it("без авторизации не меняет склад", async () => {
    const d = testServer().device();
    expect((await d.call(ApiPaths.sortieSupply, { sortieId: "sortie", itemId: "con_seaweed_snack", useId: USE_ID })).status).toBe(401);
  });
});
