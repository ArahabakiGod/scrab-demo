import { describe, expect, it } from "vitest";
import { ApiPaths, type GuestResponse, type SortieFinishResponse, type StateResponse } from "@scrab/shared/api";
import { createFixedClock, HOUR } from "@scrab/shared/clock";
import { getEvent } from "@scrab/shared/data";
import type { SaveData } from "@scrab/shared/save";
import { applySortieAction, siteLayout, type SortieAction } from "@scrab/shared/sortie";
import { isSiteDepleted } from "@scrab/shared/digsite";

const siteCellsOf = (s: SaveData["sites"][string]) => siteLayout(s).cells.length;
import { createApp } from "./app";
import { signToken } from "./auth";
import { MemoryRepo } from "./repo";
import { graduate, testServer } from "./testing";

const T0 = Date.UTC(2026, 6, 1, 12);

function setup(dev = false) {
  const clock = createFixedClock(T0);
  const app = createApp({ repo: new MemoryRepo(), clock, secret: "test", dev });
  let token = "";
  const call = async <T>(path: string, body?: unknown) => {
    const res = await app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json()) as T };
  };
  const login = async () => {
    const r = await call<GuestResponse>(ApiPaths.guest, { timezone: "UTC" });
    token = r.json.token;
    return r.json;
  };
  return { clock, call, login, setToken: (t: string) => (token = t) };
}

function play(start: SaveData, maxDigs = Number.POSITIVE_INFINITY) {
  let save = start;
  let sortie = start.sortie!;
  const actions: SortieAction[] = [];
  const run = (a: SortieAction) => {
    const step = applySortieAction(save, sortie, a);
    if (!step.result.ok) return false;
    ({ save, sortie } = step);
    actions.push(a);
    return true;
  };
  const layout = siteLayout(save.sites[sortie.siteId]!);
  const byLayer = [...layout.items].sort((a, b) => a.layer - b.layer).flatMap((it) => it.cells);
  const order = [...new Set([...byLayer, ...Array.from({ length: layout.w * layout.h }, (_, c) => c)])];
  let digs = 0;
  for (const cell of order) {
    if (sortie.stamina <= 0 || digs >= maxDigs) break;
    while (digs < maxDigs && run({ t: "dig", cell })) digs++;
    const idx = layout.itemAt[cell]!;
    if (idx >= 0) {
      run({ t: "clean", item: idx, progress: 60 });
      run({ t: "clean", item: idx, progress: 100 });
    }
  }
  return { save, sortie, actions };
}

describe("API", () => {
  it("гость получает токен и сохранение с местами раскопок", async () => {
    const api = setup();
    const r = await api.login();
    expect(r.token).toBeTruthy();
    expect(r.serverNow).toBe(T0);
    expect(r.save.crab.name).toBeNull();
    expect(Object.keys(r.save.sites).length).toBeGreaterThan(0);
  });

  it("без токена и с чужой подписью — 401", async () => {
    const api = setup();
    expect((await api.call(ApiPaths.state)).status).toBe(401);
    api.setToken(signToken("00000000-0000-0000-0000-000000000000", "other-secret"));
    expect((await api.call(ApiPaths.state)).status).toBe(401);
  });

  it("имя краба проверяется на сервере и задаётся один раз", async () => {
    const api = setup();
    await api.login();
    expect((await api.call(ApiPaths.crabName, { name: " " })).status).toBe(400);
    const r = await api.call<StateResponse>(ApiPaths.crabName, { name: "  Крабик  " });
    expect(r.json.save.crab.name).toBe("Крабик");
    expect((await api.call(ApiPaths.crabName, { name: "Другой" })).status).toBe(400);
  });

  it("раскладка места скрыта, пока игрок не побывал на нём: зерно приходит в ответе на старт вылазки", async () => {
    const api = setup();
    const { save } = await api.login();
    const siteId = Object.keys(save.sites)[0]!;
    expect(Object.values(save.sites).every((s) => s.seed === "")).toBe(true);
    expect(save.sites[siteId]!.eventId).toBeTruthy();
    const started = (await api.call<StateResponse>(ApiPaths.sortieStart, { siteId })).json.save;
    expect(started.sites[siteId]!.seed).not.toBe("");
    for (const [zone, site] of Object.entries(started.sites)) if (zone !== siteId) expect(site.seed).toBe("");
    const again = (await api.call<StateResponse>(ApiPaths.state)).json.save;
    expect(again.sites[siteId]!.seed).toBe(started.sites[siteId]!.seed);
  });

  it("вылазка: энергия списывается, добыча из журнала попадает на склад", async () => {
    const api = setup();
    const { save } = await api.login();
    const siteId = Object.keys(save.sites)[0]!;
    const started = await api.call<StateResponse>(ApiPaths.sortieStart, { siteId });
    expect(started.status).toBe(200);
    const s1 = started.json.save;
    expect(s1.sortie?.siteId).toBe(siteId);
    expect(s1.travelEnergy.value).toBeLessThan(save.travelEnergy.value);

    expect((await api.call(ApiPaths.sortieStart, { siteId })).status).toBe(409);

    const played = play(s1);
    const done = await api.call<SortieFinishResponse>(ApiPaths.sortieFinish, { sortieId: s1.sortie!.id, actions: played.actions });
    expect(done.status).toBe(200);
    const carried = done.json.summary.items.filter((i) => i.fate === "carried").reduce((n, c) => n + c.count, 0);
    expect(carried).toBeGreaterThan(0);
    expect(carried).toBe(done.json.save.storage.reduce((n, c) => n + c.count, 0));
    expect(done.json.save.lastSortie?.summary).toEqual(done.json.summary);
    expect(done.json.save.sortie).toBeNull();
    expect(done.json.save.journal.ground).toEqual(played.save.journal.ground);

    const again = await api.call<SortieFinishResponse>(ApiPaths.sortieFinish, { sortieId: s1.sortie!.id, actions: played.actions });
    expect(again.json.summary).toEqual(done.json.summary);
    expect(again.json.save.storage).toEqual(done.json.save.storage);
  });

  it("подделанный журнал не даёт лишнего: сервер читает его до первого невозможного действия", async () => {
    const api = setup();
    const { save } = await api.login();
    const siteId = Object.keys(save.sites)[0]!;
    const s1 = (await api.call<StateResponse>(ApiPaths.sortieStart, { siteId })).json.save;
    const layout = siteLayout(s1.sites[siteId]!);
    const fake: SortieAction[] = layout.items.map((_, item) => ({ t: "clean", item, progress: 100 }));
    const done = await api.call<SortieFinishResponse>(ApiPaths.sortieFinish, { sortieId: s1.sortie!.id, actions: fake });
    expect(done.json.summary.items).toEqual([]);
    expect(done.json.save.storage).toEqual([]);
  });

  it("журнал старого клиента с укладкой принимается, но укладка пропускается: на склад ничего не попадает", async () => {
    const api = setup();
    const { save } = await api.login();
    const siteId = Object.keys(save.sites)[0]!;
    const s1 = (await api.call<StateResponse>(ApiPaths.sortieStart, { siteId })).json.save;
    const fake = [
      { t: "put", itemId: "pearl", count: 5, grid: "backpack", x: 0, y: 0, rot: 0 },
      { t: "pick", item: 0 },
      { t: "auto" },
    ] as unknown as SortieAction[];
    const done = await api.call<SortieFinishResponse>(ApiPaths.sortieFinish, { sortieId: s1.sortie!.id, actions: fake });
    expect(done.status).toBe(200);
    expect(done.json.summary.items).toEqual([]);
    expect(done.json.save.storage).toEqual([]);
  });

  it("в итогах одинаковые предметы одной строкой, место помнит число заходов", async () => {
    const server = testServer();
    const api = server.device();
    await api.guest();
    await api.patch((s) => graduate(s, T0));
    const save = await api.save();
    const site = Object.values(save.sites).find((s) => getEvent(s.eventId).cells_override === undefined)!;
    const siteId = site.id;
    expect(save.sites[siteId]!.visits).toBe(0);
    const s1 = (await api.call<StateResponse>(ApiPaths.sortieStart, { siteId })).json.save;
    expect(s1.sites[siteId]!.visits).toBe(1);
    const played = play(s1, 10);
    const done = await api.call<SortieFinishResponse>(ApiPaths.sortieFinish, { sortieId: s1.sortie!.id, actions: played.actions });
    const keys = done.json.summary.items.map((i) => `${i.itemId}|${i.fate}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(done.json.save.sites[siteId]!.visits).toBe(1);
  });

  it("место, выкопанное этой вылазкой, сменяется новым уже в ответе «Домой»", async () => {
    const server = testServer();
    const api = server.device();
    await api.guest();
    await api.patch((s) => graduate(s, T0));
    const save = await api.save();
    const site = Object.values(save.sites).find((s) => (getEvent(s.eventId).cells_override ?? 99) < 20)
      ?? Object.values(save.sites).reduce((a, b) => (siteCellsOf(a) < siteCellsOf(b) ? a : b));
    const s1 = (await api.call<StateResponse>(ApiPaths.sortieStart, { siteId: site.id })).json.save;
    const played = play(s1);
    const done = await api.call<SortieFinishResponse>(ApiPaths.sortieFinish, { sortieId: s1.sortie!.id, actions: played.actions });
    expect(done.status).toBe(200);
    if (!isSiteDepleted(siteLayout(played.save.sites[site.id]!), { ...played.save.sites[site.id]!, carried: Object.fromEntries(siteLayout(played.save.sites[site.id]!).items.map((it, i) => [i, played.sortie.found.includes(i) ? it.count : 0])) })) return;
    expect(done.json.save.sites[site.id]?.visits ?? 0).toBe(0);
    expect(Object.values(done.json.save.sites).filter((s) => s.zoneId === site.zoneId).length).toBe(Object.values(save.sites).filter((s) => s.zoneId === site.zoneId).length);
  });

  it("расчистку без откапывания журнал не пропускает", async () => {
    const api = setup();
    const { save } = await api.login();
    const siteId = Object.keys(save.sites)[0]!;
    const s1 = (await api.call<StateResponse>(ApiPaths.sortieStart, { siteId })).json.save;
    const layout = siteLayout(s1.sites[siteId]!);
    const fake: SortieAction[] = layout.items.map((_, item) => ({ t: "clean" as const, item, progress: 100 }));
    const done = await api.call<SortieFinishResponse>(ApiPaths.sortieFinish, { sortieId: s1.sortie!.id, actions: fake });
    expect(done.json.summary.items).toEqual([]);
    expect(done.json.save.storage).toEqual([]);
  });

  it("мусор в теле запроса — 400, чужая вылазка — 409", async () => {
    const api = setup();
    await api.login();
    expect((await api.call(ApiPaths.sortieFinish, { sortieId: "x", actions: [{ t: "teleport" }] })).status).toBe(400);
    expect((await api.call(ApiPaths.sortieFinish, { sortieId: "x", actions: [] })).status).toBe(409);
  });

  it("без энергии на раскопки не пускают", async () => {
    const api = setup();
    const { save } = await api.login();
    const zones = Object.keys(save.sites);
    let refusal: unknown = null;
    for (let i = 0; i < 20 && refusal === null; i++) {
      const r = await api.call<StateResponse>(ApiPaths.sortieStart, { siteId: zones[i % zones.length] });
      if (r.status === 200) await api.call(ApiPaths.sortieFinish, { sortieId: r.json.save.sortie!.id, actions: [] });
      else refusal = r.json;
    }
    expect(refusal).toEqual({ error: "no_energy" });
  });

  it("пока игрока нет, истёкшие места сменяются новыми, а место с вылазкой остаётся", async () => {
    const api = setup();
    const { save } = await api.login();
    const [busy, other] = Object.keys(save.sites) as [string, string | undefined];
    const s1 = (await api.call<StateResponse>(ApiPaths.sortieStart, { siteId: busy })).json.save;
    api.clock.advance(48 * HOUR);
    const later = (await api.call<StateResponse>(ApiPaths.state)).json;
    expect(later.serverNow).toBe(T0 + 48 * HOUR);
    expect(later.save.sites[busy]!.id).toBe(s1.sites[busy]!.id);
    if (other) expect(later.save.sites[other]?.id).not.toBe(save.sites[other]!.id);
  });

  it("награду дневника рано забрать нельзя", async () => {
    const api = setup();
    await api.login();
    expect((await api.call(ApiPaths.journalClaim, { section: "items", at: 0.25 })).status).toBe(409);
  });

  it("знакомство открывает только существующих NPC", async () => {
    const api = setup();
    await api.login();
    expect((await api.call(ApiPaths.journalMeet, { npc: "nobody" })).status).toBe(400);
  });

  it("тестовые команды выключены, пока dev не включён", async () => {
    const api = setup();
    await api.login();
    expect((await api.call(ApiPaths.devEnergy, {})).status).toBe(400);
    expect((await api.call(ApiPaths.devSites, {})).status).toBe(400);
    expect((await api.call(ApiPaths.devGear, {})).status).toBe(400);
  });

  it("тест: снаряжение выдаётся на склад и надевается через API", async () => {
    const api = setup(true);
    await api.login();
    const given = (await api.call<StateResponse>(ApiPaths.devGear, {})).json.save;
    expect(given.storage.some((s) => s.itemId === "upg_pickaxe")).toBe(true);
    const equipped = await api.call<StateResponse>(ApiPaths.gearEquip, { index: 0, itemId: "upg_pickaxe" });
    expect(equipped.status).toBe(200);
    expect(equipped.json.save.gear.slots[0]).toBe("upg_pickaxe");
    expect((await api.call(ApiPaths.gearEquip, { index: 1, itemId: "upg_magnifier" })).status).toBe(200);
    expect((await api.call(ApiPaths.gearEquip, { index: 1, itemId: "bottle_cap" })).status).toBe(400);
  });

  it("тест: энергия восполняется, места обновляются, а место с вылазкой остаётся", async () => {
    const api = setup(true);
    const { save } = await api.login();
    const [busy, other] = Object.keys(save.sites) as [string, string | undefined];
    const started = (await api.call<StateResponse>(ApiPaths.sortieStart, { siteId: busy })).json.save;
    expect(started.travelEnergy.value).toBeLessThan(save.travelEnergy.value);

    const full = (await api.call<StateResponse>(ApiPaths.devEnergy, {})).json.save;
    expect(full.travelEnergy.value).toBeGreaterThan(started.travelEnergy.value);

    api.clock.advance(1);
    const fresh = (await api.call<StateResponse>(ApiPaths.devSites, {})).json.save;
    expect(fresh.sites[busy]!.id).toBe(started.sites[busy]!.id);
    if (other) expect(fresh.sites[other]!.id).not.toBe(started.sites[other]!.id);
  });
});
