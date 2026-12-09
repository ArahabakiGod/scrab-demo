import { describe, expect, it } from "vitest";
import { ApiPaths, type AdClaimResponse, type AdStartResponse, type StateResponse } from "@scrab/shared/api";
import { adDailyList, supplyAdItems } from "@scrab/shared/ads";
import { getItem } from "@scrab/shared/data";
import { STAMINA_SUPPLY_STATS, supplyStaminaGain } from "@scrab/shared/supplies";
import { adsFromEnv, devAds, type AdVerifier } from "./ads";
import { AD_TICKET_TTL_MS } from "./auth";
import { testServer } from "./testing";

const pearlsAd = adDailyList().find((d) => d.id === "pearls")!;
const staminaItem = supplyAdItems().find((id) => STAMINA_SUPPLY_STATS.includes(getItem(id).effect?.stat ?? ""))!;

type Server = ReturnType<typeof testServer>;
type Claimed = { status: number; json: AdClaimResponse & { error?: string } };

async function player(server: Server) {
  const d = server.device();
  const guest = await d.guest();
  const siteId = Object.keys(guest.save.sites)[0]!;
  const start = (placement: string, itemId?: string) => d.call<AdStartResponse & { error?: string }>(ApiPaths.adStart, { placement, itemId });
  const claim = (ticket: string, proof = "dev:view") => d.call<AdClaimResponse & { error?: string }>(ApiPaths.adClaim, { ticket, store: "dev", proof });
  const watch = async (placement: string, itemId?: string): Promise<Claimed> => {
    const s = await start(placement, itemId);
    if (s.status !== 200) return { status: s.status, json: s.json as unknown as Claimed["json"] };
    return claim(s.json.ticket);
  };
  const sortie = () => d.call<StateResponse>(ApiPaths.sortieStart, { siteId });
  return { d, siteId, start, claim, watch, sortie };
}

describe("реклама за награду: сервер", () => {
  it("показ не настроен: билет выдаётся, но просмотр не зачисляется (ad_unavailable)", async () => {
    const me = await player(testServer());
    const s = await me.start("pearls");
    expect(s.status).toBe(200);
    const r = await me.claim(s.json.ticket);
    expect(r.status).toBe(503);
    expect(r.json.error).toBe("ad_unavailable");
    expect((await me.d.save()).currencies.pearls).toBe(0);
  });

  it("dev-просмотр зачисляет награду, лимит дня останавливает", async () => {
    const me = await player(testServer({ ads: devAds }));
    for (let i = 0; i < pearlsAd.limit; i++) {
      const r = await me.watch("pearls");
      expect(r.status).toBe(200);
      expect(r.json.granted).toBe(true);
      expect(r.json.reward).toEqual(pearlsAd.grant);
    }
    expect((await me.d.save()).currencies.pearls).toBe(pearlsAd.grant.pearls! * pearlsAd.limit);
    const over = await me.start("pearls");
    expect(over.status).toBe(409);
    expect(over.json.error).toBe("ad_limit");
    expect((await me.watch("shells")).status).toBe(200);
  });

  it("новый день возвращает просмотры", async () => {
    const server = testServer({ ads: devAds });
    const me = await player(server);
    for (let i = 0; i < pearlsAd.limit; i++) await me.watch("pearls");
    expect((await me.start("pearls")).status).toBe(409);
    server.clock.advance(24 * 60 * 60 * 1000);
    expect((await me.watch("pearls")).status).toBe(200);
  });

  it("повтор того же просмотра (оборвалась связь) отвечает успехом без начисления", async () => {
    const me = await player(testServer({ ads: devAds }));
    const s = await me.start("pearls");
    const first = await me.claim(s.json.ticket);
    const again = await me.claim(s.json.ticket);
    expect(again.status).toBe(200);
    expect(again.json.granted).toBe(false);
    expect(again.json.save.currencies.pearls).toBe(first.json.save.currencies.pearls);
  });

  it("плохие и чужие билеты: ad_invalid", async () => {
    const server = testServer({ ads: devAds });
    const a = await player(server);
    const b = await player(server);
    const ticket = (await a.start("pearls")).json.ticket;
    expect((await b.claim(ticket)).json.error).toBe("ad_invalid");
    expect((await a.claim(ticket.slice(0, -2) + "xx")).json.error).toBe("ad_invalid");
    expect((await a.claim("мусор")).status).toBe(403);
    const dead = (await a.start("pearls")).json.ticket;
    server.clock.advance(AD_TICKET_TTL_MS + 1000);
    expect((await a.claim(dead)).json.error).toBe("ad_invalid");
    expect((await a.d.save()).currencies.pearls).toBe(0);
  });

  it("неверное подтверждение сети: ad_invalid, ничего не начислено", async () => {
    const me = await player(testServer({ ads: devAds }));
    const s = await me.start("pearls");
    const r = await me.claim(s.json.ticket, "подделка");
    expect(r.json.error).toBe("ad_invalid");
    expect((await me.d.save()).currencies.pearls).toBe(0);
  });

  it("один просмотр сети нельзя отдать двум игрокам: ad_used", async () => {
    const sameView: AdVerifier = { verify: async () => ({ ok: true, adId: "view-1" }) };
    const server = testServer({ ads: sameView });
    const a = await player(server);
    const b = await player(server);
    expect((await a.watch("pearls")).status).toBe(200);
    const r = await b.watch("pearls");
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("ad_used");
    expect((await b.d.save()).currencies.pearls).toBe(0);
  });

  it("неизвестное место и расходник не из списка: bad_request", async () => {
    const me = await player(testServer({ ads: devAds }));
    expect((await me.start("nope")).status).toBe(400);
    expect((await me.start("supply")).status).toBe(400);
    expect((await me.start("supply", "con_lucky_shell")).status).toBe(400);
    expect((await me.start("pearls", staminaItem)).status).toBe(400);
  });
});

describe("реклама за награду: расходники на вылазке", () => {
  it("без вылазки расходник не выдаётся", async () => {
    const me = await player(testServer({ ads: devAds }));
    const r = await me.start("supply", staminaItem);
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("no_sortie");
  });

  it("прибавляет силы сразу, один раз на вид за вылазку, вылазка закрывается как обычно", async () => {
    const me = await player(testServer({ ads: devAds }));
    const started = (await me.sortie()).json.save.sortie!;
    const r = await me.watch("supply", staminaItem);
    expect(r.status).toBe(200);
    const staminaValue = supplyStaminaGain(getItem(staminaItem), started);
    expect(r.json.reward).toEqual({ sortie_stamina: staminaValue });
    const sortie = r.json.save.sortie!;
    expect(sortie.stamina).toBe(started.stamina + staminaValue);
    expect(sortie.maxStamina).toBe(started.maxStamina + staminaValue);
    expect(sortie.ads).toEqual([staminaItem]);

    const again = await me.start("supply", staminaItem);
    expect(again.status).toBe(409);
    expect(again.json.error).toBe("ad_limit");

    const done = await me.d.call(ApiPaths.sortieFinish, { sortieId: sortie.id, actions: [] });
    expect(done.status).toBe(200);
  });

  it("билет прошлой вылазки на новой не действует", async () => {
    const me = await player(testServer({ ads: devAds }));
    const first = (await me.sortie()).json.save.sortie!;
    const ticket = (await me.start("supply", staminaItem)).json.ticket;
    await me.d.call(ApiPaths.sortieFinish, { sortieId: first.id, actions: [] });
    expect((await me.sortie()).status).toBe(200);
    const r = await me.claim(ticket);
    expect(r.status).toBe(403);
    expect(r.json.error).toBe("ad_invalid");
    expect((await me.d.save()).sortie!.ads).toBeUndefined();
  });
});

describe("реклама за награду: настройка", () => {
  it("dev-реклама не включается в production", () => {
    expect(adsFromEnv({}).dev).toBe(false);
    expect(adsFromEnv({ SCRAB_DEV_ADS: "1" }).dev).toBe(true);
    expect(() => adsFromEnv({ SCRAB_DEV_ADS: "1", NODE_ENV: "production" })).toThrow();
  });
});
