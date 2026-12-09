import { describe, expect, it } from "vitest";
import { ApiPaths, type ApiErrorBody, type MailOpenResponse, type MailSendResponse } from "@scrab/shared/api";
import { socialData } from "@scrab/shared/data";
import { testServer, withProgress } from "./testing";

const LEVEL = Math.max(socialData.mailbox.unlock_level, socialData.friends.unlock_level);

async function player(s: ReturnType<typeof testServer>, name: string, level = LEVEL, shells = 0) {
  const d = s.device();
  const { save } = await d.guest();
  await d.patch((x) => ({ ...withProgress(name, level)(x), currencies: { ...x.currencies, shells }, storage: [{ itemId: "scallop_shell", count: 2 }] }));
  return Object.assign(d, { uuid: save.player.uuid, code: save.player.friendCode });
}

describe("почта через API", () => {
  it("другу: вещь уходит у отправителя и приходит в ящик, открытие кладёт её на склад", async () => {
    const s = testServer();
    const a = await player(s, "Анна", LEVEL, 100);
    const b = await player(s, "Боря");
    await a.call(ApiPaths.friendRequest, { code: b.code });
    await b.call(ApiPaths.friendAccept, { uuid: a.uuid });

    const sent = await a.call<MailSendResponse>(ApiPaths.mailSend, { to: b.uuid, itemId: "scallop_shell", phrase: "hello" });
    expect(sent.status).toBe(200);
    expect(sent.json.save.storage).toEqual([{ itemId: "scallop_shell", count: 1 }]);
    expect(sent.json.left).toBe(socialData.mailbox.rules.from_friends.daily_send_limit - 1);

    const state = await b.call<{ save: { mail: { friends: { id: string; from: string; itemId?: string; phrase?: string }[] } } }>(ApiPaths.state);
    const box = state.json.save.mail.friends;
    expect(box).toHaveLength(1);
    expect(box[0]).toMatchObject({ from: a.uuid, itemId: "scallop_shell", phrase: "hello" });

    const opened = await b.call<MailOpenResponse>(ApiPaths.mailOpen, { id: box[0]!.id });
    expect(opened.status).toBe(200);
    expect(opened.json.itemId).toBe("scallop_shell");
    expect(opened.json.save.storage).toEqual([{ itemId: "scallop_shell", count: 3 }]);
    expect(opened.json.save.mail.friends).toEqual([]);
    expect((await b.call<ApiErrorBody>(ApiPaths.mailOpen, { id: box[0]!.id })).json.error).toBe("mail_not_found");
  });

  it("знакомому — по правилам знакомых: блёсток не больше shells_max", async () => {
    const s = testServer();
    const a = await player(s, "Анна", LEVEL, 5000);
    const b = await player(s, "Боря");
    const tooMuch = await a.call<ApiErrorBody>(ApiPaths.mailSend, { to: b.uuid, shells: socialData.mailbox.rules.from_strangers.shells_max + 1 });
    expect(tooMuch.json.error).toBe("mail_bad");
    const ok = await a.call<MailSendResponse>(ApiPaths.mailSend, { to: b.uuid, shells: 50 });
    expect(ok.status).toBe(200);
    expect(ok.json.save.currencies.shells).toBe(4950);
    const again = await a.call<ApiErrorBody>(ApiPaths.mailSend, { to: b.uuid, shells: 50 });
    expect(again.json.error).toBe("mail_recipient_today");
  });

  it("неизвестный получатель, сам себе, без почты по уровню", async () => {
    const s = testServer();
    const a = await player(s, "Анна", LEVEL, 100);
    const low = await player(s, "Малыш", 1);
    expect((await a.call<ApiErrorBody>(ApiPaths.mailSend, { to: "00000000-0000-4000-8000-000000000000", shells: 1 })).json.error).toBe("mail_not_found");
    expect((await a.call<ApiErrorBody>(ApiPaths.mailSend, { to: a.uuid, shells: 1 })).json.error).toBe("mail_self");
    expect((await a.call<ApiErrorBody>(ApiPaths.mailSend, { to: low.uuid, shells: 1 })).json.error).toBe("mail_recipient_locked");
    expect((await low.call<ApiErrorBody>(ApiPaths.mailSend, { to: a.uuid, shells: 1 })).json.error).toBe("mail_locked");
  });
});
