import { describe, expect, it } from "vitest";
import { getItem, itemsData, postcardData, socialData } from "./data";
import { giftableItem, mailboxCapacity, mailboxOf, openGift, sendBlock, sendGift, sendsLeft } from "./mail";
import { createNewSave, type SaveData } from "./save";

const T0 = Date.UTC(2026, 6, 1, 10);
const rules = socialData.mailbox.rules;
const giftPoints = socialData.social_points.sources.gift_sent;

function crab(uuid: string, level = 10, items: string[] = [], shells = 0): SaveData {
  const save = createNewSave(T0, "UTC");
  return {
    ...save,
    player: { ...save.player, uuid },
    crab: { ...save.crab, name: uuid, level },
    currencies: { ...save.currencies, shells },
    storage: items.map((itemId) => ({ itemId, count: 1 })),
  };
}

const commonItem = itemsData.items.find((i) => i.rarity === "common" && !i.exclusive && i.giftable !== false)!.id;
const epicItem = itemsData.items.find((i) => i.rarity === "epic" && !i.exclusive && i.giftable !== false)!.id;
const legendary = itemsData.items.find((i) => i.rarity === "legendary")!.id;

describe("почта: отправка", () => {
  it("вещь уходит со склада отправителя в ящик получателя, отправитель получает социальные очки, а не опыт", () => {
    const r = sendGift(crab("a", 10, [commonItem]), crab("b"), { itemId: commonItem, phrase: postcardData.phrases[0]!.id }, true, T0, "g1")!;
    expect(r.sender.storage).toEqual([]);
    expect(mailboxOf(r.recipient)).toEqual([{ id: "g1", from: "a", fromName: "a", at: T0, itemId: commonItem, phrase: postcardData.phrases[0]!.id }]);
    expect(r.social).toBe(giftPoints.points);
    expect(r.sender.social?.points).toBe(giftPoints.points);
    expect(r.sender.crab.xp).toBe(0);
    expect(r.sender.stats?.gifts_sent).toBe(1);
    expect(r.sender.mail.sent).toEqual({ day: r.sender.mail.sent!.day, sent: 1, to: { b: 1 } });
  });

  it("приметы вещи едут вместе с ней", () => {
    const sender = { ...crab("a"), storage: [{ itemId: commonItem, count: 1, traits: { tone: 2 } }] } as SaveData;
    const r = sendGift(sender, crab("b"), { itemId: commonItem }, true, T0, "g1")!;
    expect(r.gift.traits).toEqual({ tone: 2 });
    const opened = openGift(r.recipient, "g1")!;
    expect(opened.save.storage).toEqual([{ itemId: commonItem, count: 1, traits: { tone: 2 } }]);
  });

  it("блёстки: списываются у отправителя и приходят получателю при открытии", () => {
    const r = sendGift(crab("a", 10, [], 300), crab("b"), { shells: 120 }, true, T0, "g1")!;
    expect(r.sender.currencies.shells).toBe(180);
    const opened = openGift(r.recipient, "g1")!;
    expect(opened.save.currencies.shells).toBe(120);
    expect(mailboxOf(opened.save)).toEqual([]);
  });

  it("отказы: уровень, сам себе, пустой или двойной подарок, чужая записка, нет вещи или блёсток", () => {
    const lvl = socialData.mailbox.unlock_level;
    expect(sendBlock(crab("a", lvl - 1, [commonItem]), crab("b"), { itemId: commonItem }, true, T0)).toBe("mail_locked");
    expect(sendBlock(crab("a", 10, [commonItem]), crab("b", lvl - 1), { itemId: commonItem }, true, T0)).toBe("mail_recipient_locked");
    expect(sendBlock(crab("a", 10, [commonItem]), crab("a"), { itemId: commonItem }, true, T0)).toBe("mail_self");
    expect(sendBlock(crab("a", 10, [commonItem]), crab("b"), {}, true, T0)).toBe("mail_bad");
    expect(sendBlock(crab("a", 10, [commonItem], 50), crab("b"), { itemId: commonItem, shells: 5 }, true, T0)).toBe("mail_bad");
    expect(sendBlock(crab("a", 10, [commonItem]), crab("b"), { itemId: commonItem, phrase: "free text" }, true, T0)).toBe("mail_bad");
    expect(sendBlock(crab("a", 10, []), crab("b"), { itemId: commonItem }, true, T0)).toBe("not_enough");
    expect(sendBlock(crab("a", 10, [], 10), crab("b"), { shells: 50 }, true, T0)).toBe("no_shells");
  });

  it("никогда не дарятся легендарные; знакомым строже по редкости и блёсткам", () => {
    expect(giftableItem(legendary, true)).toBe(false);
    expect(giftableItem(epicItem, true)).toBe(rules.from_friends.max_rarity === "epic" || rules.from_friends.max_rarity === "legendary");
    expect(giftableItem(epicItem, false)).toBe(false);
    expect(sendBlock(crab("a", 10, [epicItem]), crab("b"), { itemId: epicItem }, false, T0)).toBe("mail_not_giftable");
    expect(sendBlock(crab("a", 10, [], 9999), crab("b"), { shells: rules.from_strangers.shells_max + 1 }, false, T0)).toBe("mail_bad");
  });

  it("дневной лимит, знакомому — раз в день; очки только за первые daily_cap отправок", () => {
    let sender = crab("a", 10, [], 1000);
    let xp = 0;
    for (let i = 0; i < rules.from_friends.daily_send_limit; i++) {
      const r = sendGift(sender, crab(`f${i}`), { shells: 1 }, true, T0, `g${i}`)!;
      sender = r.sender;
      xp += r.social;
    }
    expect(sendsLeft(sender, T0, true)).toBe(0);
    expect(sendBlock(sender, crab("x"), { shells: 1 }, true, T0)).toBe("mail_limit");
    expect(xp).toBe(Math.min(giftPoints.daily_cap, rules.from_friends.daily_send_limit) * giftPoints.points);
    expect(sendBlock(sender, crab("x"), { shells: 1 }, true, T0 + 86_400_000)).toBeNull();
    const once = sendGift(crab("a", 10, [], 100), crab("s"), { shells: 1 }, false, T0, "s1")!;
    expect(sendBlock(once.sender, crab("s"), { shells: 1 }, false, T0)).toBe("mail_recipient_today");
  });

  it("полный ящик подарков не принимает", () => {
    let box = crab("b");
    const cap = mailboxCapacity(box);
    expect(cap).toBeGreaterThan(0);
    for (let i = 0; i < cap; i++) box = sendGift(crab(`s${i}`, 10, [], 10), box, { shells: 1 }, true, T0, `g${i}`)!.recipient;
    expect(sendBlock(crab("z", 10, [], 10), box, { shells: 1 }, true, T0)).toBe("mailbox_full");
    expect(openGift(box, "nope")).toBeNull();
    expect(getItem(commonItem)).toBeTruthy();
  });
});
