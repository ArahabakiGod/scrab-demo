import { describe, expect, it } from "vitest";
import { ApiPaths, type AchievementClaimResponse, type ApiErrorBody, type StateResponse } from "@scrab/shared/api";
import { socialData } from "@scrab/shared/data";
import { newPlayer, sellToMerchant } from "./commands";
import { T0, testServer, withProgress } from "./testing";

describe("ачивки и шкала социальных очков через API", () => {
  it("продажа считает выручку для ачивки «Деловой краб»", () => {
    const save = { ...newPlayer(T0, "UTC"), storage: [{ itemId: "rusty_nail", count: 3 }] };
    const r = sellToMerchant(save, T0, "turtle", "rusty_nail", 3);
    if (!r.ok) throw new Error(r.error);
    expect(r.save.stats?.shells_earned).toBe(r.shells);
  });

  it("достигнутая ачивка забирается разом, титул открывается; повторно — отказ", async () => {
    const s = testServer();
    const d = s.device();
    await d.guest();
    await d.patch(withProgress("Анна", 50));
    const r = await d.call<AchievementClaimResponse>(ApiPaths.achievementClaim, { id: "old_salt" });
    expect(r.status).toBe(200);
    expect(r.json.tiers).toEqual([0, 1, 2]);
    expect(r.json.profile).toEqual(["title_old_salt"]);
    expect(r.json.save.crab.unlocks).toContain("title_old_salt");
    const pick = await d.call<StateResponse>(ApiPaths.crabProfile, { title: "title_old_salt" });
    expect(pick.status).toBe(200);
    expect((await d.call<ApiErrorBody>(ApiPaths.achievementClaim, { id: "old_salt" })).json.error).toBe("not_claimable");
  });

  it("награда шкалы социальных очков: только когда очков хватает", async () => {
    const s = testServer();
    const d = s.device();
    await d.guest();
    const first = socialData.social_points.rewards[0]!;
    expect((await d.call<ApiErrorBody>(ApiPaths.socialClaim, { at: first.at })).json.error).toBe("not_claimable");
    await d.patch((x) => ({ ...x, social: { points: first.at, claimed: [], day: "", today: {} } }));
    const ok = await d.call<StateResponse>(ApiPaths.socialClaim, { at: first.at });
    expect(ok.status).toBe(200);
    expect(ok.json.save.social?.claimed).toEqual([first.at]);
  });
});
