import { describe, expect, it } from "vitest";
import { ApiPaths, type GuestResponse, type ShopResponse } from "@scrab/shared/api";
import { createFixedClock } from "@scrab/shared/clock";
import { shopData } from "@scrab/shared/data";
import { createApp } from "./app";
import { verifyToken } from "./auth";
import { devPayments, paymentsFromEnv, type PurchaseVerifier } from "./payments";
import { MemoryRepo } from "./repo";

const T0 = Date.UTC(2026, 6, 1, 12);
const pack = shopData.products.find((p) => !p.once && p.grant.pearls)!;
const limited = shopData.offers.find((o) => o.daily !== undefined)!;

function setup(payments?: PurchaseVerifier) {
  const repo = new MemoryRepo();
  const app = createApp({ repo, clock: createFixedClock(T0), secret: "test", payments });
  const player = async () => {
    const res = await app.request(ApiPaths.guest, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ timezone: "UTC" }) });
    const { token } = (await res.json()) as GuestResponse;
    const id = verifyToken(token, "test")!;
    const call = async <T>(path: string, body: unknown) => {
      const r = await app.request(path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      return { status: r.status, json: (await r.json()) as T & { error?: string } };
    };
    const givePearls = async (pearls: number) => {
      const save = (await repo.get(id))!;
      await repo.put(id, { ...save, currencies: { ...save.currencies, pearls } });
    };
    return { call, givePearls };
  };
  return { player };
}

describe("магазин: покупка за деньги", () => {
  it("оплата не настроена — 503, ничего не зачислено", async () => {
    const me = await setup().player();
    const r = await me.call<ShopResponse>(ApiPaths.shopPurchase, { productId: pack.id, store: "dev", token: "dev:1" });
    expect(r.status).toBe(503);
    expect(r.json.error).toBe("pay_unavailable");
  });

  it("dev-чек зачисляется один раз: повтор отвечает успехом без начисления", async () => {
    const me = await setup(devPayments).player();
    const first = await me.call<ShopResponse>(ApiPaths.shopPurchase, { productId: pack.id, store: "dev", token: "dev:order-1" });
    expect(first.status).toBe(200);
    expect(first.json.granted).toBe(true);
    expect(first.json.save.currencies.pearls).toBe(pack.grant.pearls);
    const again = await me.call<ShopResponse>(ApiPaths.shopPurchase, { productId: pack.id, store: "dev", token: "dev:order-1" });
    expect(again.status).toBe(200);
    expect(again.json.granted).toBe(false);
    expect(again.json.save.currencies.pearls).toBe(pack.grant.pearls);
  });

  it("чужой чек не зачисляется: receipt_used", async () => {
    const api = setup(devPayments);
    const a = await api.player();
    const b = await api.player();
    expect((await a.call(ApiPaths.shopPurchase, { productId: pack.id, store: "dev", token: "dev:shared" })).status).toBe(200);
    const r = await b.call<ShopResponse>(ApiPaths.shopPurchase, { productId: pack.id, store: "dev", token: "dev:shared" });
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("receipt_used");
  });

  it("плохой чек и неизвестный товар", async () => {
    const me = await setup(devPayments).player();
    expect((await me.call(ApiPaths.shopPurchase, { productId: pack.id, store: "dev", token: "fake" })).json.error).toBe("pay_invalid");
    expect((await me.call(ApiPaths.shopPurchase, { productId: pack.id, store: "google_play", token: "x" })).json.error).toBe("pay_unavailable");
    expect((await me.call(ApiPaths.shopPurchase, { productId: "nope", store: "dev", token: "dev:1" })).status).toBe(400);
  });

  it("dev-оплата в production не включается", () => {
    expect(() => paymentsFromEnv({ SCRAB_DEV_PAY: "1", NODE_ENV: "production" })).toThrow();
    expect(paymentsFromEnv({}).dev).toBe(false);
  });
});

describe("магазин: покупка за самоцветы", () => {
  it("не хватает самоцветов — 409 no_pearls", async () => {
    const me = await setup().player();
    const r = await me.call(ApiPaths.shopBuy, { offerId: limited.id });
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("no_pearls");
  });

  it("списывает самоцветы; после лимита дня — shop_limit", async () => {
    const me = await setup().player();
    await me.givePearls(1000);
    let pearls = 1000;
    for (let i = 0; i < limited.daily!; i++) {
      const r = await me.call<ShopResponse>(ApiPaths.shopBuy, { offerId: limited.id });
      expect(r.status).toBe(200);
      pearls -= limited.cost;
      expect(r.json.save.currencies.pearls).toBe(pearls);
    }
    const over = await me.call(ApiPaths.shopBuy, { offerId: limited.id });
    expect(over.status).toBe(409);
    expect(over.json.error).toBe("shop_limit");
  });
});
