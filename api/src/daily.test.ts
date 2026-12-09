import { describe, expect, it } from "vitest";
import { ApiPaths, type AdClaimResponse, type AdStartResponse, type DailyClaimResponse, type MailClaimResponse, type RouletteSpinResponse, type ShopResponse } from "@scrab/shared/api";
import { DAY } from "@scrab/shared/clock";
import { pastSeasonItems } from "@scrab/shared/daily";
import { devAds } from "./ads";
import { T0, testServer } from "./testing";

type Err = { error?: string };

describe("календарь за вход", () => {
  it("одна награда за игровой день, предметы приходят в ящик и забираются оттуда", async () => {
    const server = testServer();
    const d = server.device();
    await d.guest();
    const first = await d.call<DailyClaimResponse>(ApiPaths.dailyClaim, {});
    expect(first.status).toBe(200);
    expect(first.json.slot).toBe(1);
    const again = await d.call<Err>(ApiPaths.dailyClaim, {});
    expect(again.status).toBe(409);
    expect(again.json.error).toBe("daily_taken");

    let last = first;
    for (let i = 1; i <= 2; i++) {
      server.clock.set(T0 + i * DAY);
      last = await d.call<DailyClaimResponse>(ApiPaths.dailyClaim, {});
      expect(last.json.slot).toBe(i + 1);
    }
    expect(last.json.mailId).not.toBeNull();
    const mail = await d.call<MailClaimResponse>(ApiPaths.mailClaim, { id: last.json.mailId });
    expect(mail.status).toBe(200);
    expect(Object.keys(mail.json.grant.items ?? {}).length).toBeGreaterThan(0);
    expect(mail.json.save.mail.world).toHaveLength(0);
    const twice = await d.call<Err>(ApiPaths.mailClaim, { id: last.json.mailId });
    expect(twice.status).toBe(404);
    expect(twice.json.error).toBe("mail_not_found");
  });

  it("лишние поля в запросе ящика не принимаются", async () => {
    const server = testServer();
    const d = server.device();
    await d.guest();
    const r = await d.call<Err>(ApiPaths.mailClaim, { id: "m1", extra: 1 });
    expect(r.status).toBe(400);
  });
});

describe("рулетка", () => {
  it("бесплатное вращение одно, дальше шесть за рекламу, потом лимит", async () => {
    const server = testServer({ ads: devAds });
    const d = server.device();
    await d.guest();
    const early = await d.call<Err>(ApiPaths.adStart, { placement: "roulette" });
    expect(early.json.error).toBe("ad_limit");
    const free = await d.call<RouletteSpinResponse>(ApiPaths.rouletteSpin, {});
    expect(free.status).toBe(200);
    const slots = [free.json.slot];
    expect((await d.call<Err>(ApiPaths.rouletteSpin, {})).json.error).toBe("roulette_used");
    for (let i = 0; i < 6; i++) {
      const s = await d.call<AdStartResponse>(ApiPaths.adStart, { placement: "roulette" });
      expect(s.status).toBe(200);
      const c = await d.call<AdClaimResponse>(ApiPaths.adClaim, { ticket: s.json.ticket, store: "dev", proof: `dev:r${i}` });
      expect(c.status).toBe(200);
      slots.push(c.json.reward.roulette_slot!);
    }
    expect([...slots].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect((await d.call<Err>(ApiPaths.adStart, { placement: "roulette" })).json.error).toBe("ad_limit");
  });
});

describe("прошедшие сезоны в Лавке", () => {
  it("вещь прошлого сезона за самоцветы", async () => {
    const server = testServer();
    const d = server.device();
    await d.guest();
    const spring = Date.UTC(2027, 3, 10, 12);
    server.clock.set(spring);
    await d.patch((s) => ({ ...s, currencies: { ...s.currencies, pearls: 500 } }));
    const offer = pastSeasonItems(await d.save(), spring)[0]!;
    const r = await d.call<ShopResponse>(ApiPaths.seasonBuy, { itemId: offer.itemId });
    expect(r.status).toBe(200);
    expect(r.json.save.currencies.pearls).toBe(500 - offer.price);
    expect((await d.call<Err>(ApiPaths.seasonBuy, { itemId: "decor_disco_ball" })).status).toBe(400);
  });
});
