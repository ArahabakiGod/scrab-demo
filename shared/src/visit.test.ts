import { describe, expect, it } from "vitest";
import { socialData } from "./data";
import { clampToFloor, DEFAULT_HOME_PRIVACY, EMOTE_IDS, isEmote, isHomePrivacy, parseClientMsg, VISIT, visitBlock } from "./visit";
import { homeDef, START_HOME_ID } from "./home";

const UUID = "0b6f6f0e-1c7a-4c1e-9a8e-2f1f1f1f1f1f";
const guest = { level: VISIT.unlockLevel };

describe("доступ в дом (visitBlock)", () => {
  it("друзья по умолчанию: друга пускает, чужого нет", () => {
    expect(DEFAULT_HOME_PRIVACY).toBe("friends");
    const host = { level: 5, privacy: DEFAULT_HOME_PRIVACY };
    expect(visitBlock(guest, host, true)).toBeNull();
    expect(visitBlock(guest, host, false)).toBe("visit_closed");
  });

  it("«все» пускает любого, «никто» не пускает даже друга", () => {
    expect(visitBlock(guest, { level: 5, privacy: "everyone" }, false)).toBeNull();
    expect(visitBlock(guest, { level: 5, privacy: "nobody" }, true)).toBe("visit_closed");
  });

  it("визиты открываются по уровню у обоих", () => {
    expect(visitBlock({ level: VISIT.unlockLevel - 1 }, { level: 9, privacy: "everyone" }, true)).toBe("visit_locked");
    expect(visitBlock(guest, { level: VISIT.unlockLevel - 1, privacy: "everyone" }, true)).toBe("visit_closed");
  });
});

describe("пределы визитов из данных", () => {
  it("совпадают с social.json и разумны", () => {
    expect(VISIT.knockTtlMs).toBe(socialData.home_visits.co_presence.request_timeout_sec * 1000);
    expect(VISIT.sessionMaxMs).toBe(30 * 60_000);
    expect(VISIT.posSendMs).toBe(100);
    expect(VISIT.posMaxPerSec).toBeGreaterThan(1000 / VISIT.posSendMs);
    expect(socialData.home_visits.co_presence.max_crabs).toBe(2);
  });

  it("приватность и эмоции распознаются", () => {
    expect(isHomePrivacy("friends")).toBe(true);
    expect(isHomePrivacy("nobody")).toBe(true);
    expect(isHomePrivacy("friend")).toBe(false);
    expect(EMOTE_IDS.length).toBe(8);
    expect(isEmote("wave")).toBe(true);
    expect(isEmote("insult")).toBe(false);
  });
});

describe("положение краба", () => {
  it("прижимается к полу дома и округляется до миллиметра", () => {
    const [w, d] = homeDef(START_HOME_ID).floor;
    expect(clampToFloor(START_HOME_ID, -5, 9999)).toEqual({ x: 0, y: d });
    expect(clampToFloor(START_HOME_ID, 9999, -1)).toEqual({ x: w, y: 0 });
    expect(clampToFloor(START_HOME_ID, 10.04, 20.06)).toEqual({ x: 10, y: 20.1 });
  });
});

describe("разбор сообщений клиента (parseClientMsg)", () => {
  it("принимает правильные сообщения", () => {
    expect(parseClientMsg(JSON.stringify({ t: "hello", token: "abc.def", status: "home" }))).toEqual({ t: "hello", token: "abc.def", status: "home" });
    expect(parseClientMsg(JSON.stringify({ t: "knock", host: UUID }))).toEqual({ t: "knock", host: UUID });
    expect(parseClientMsg(JSON.stringify({ t: "watch", host: null }))).toEqual({ t: "watch", host: null });
    expect(parseClientMsg(JSON.stringify({ t: "answer", guest: UUID, accept: true }))).toEqual({ t: "answer", guest: UUID, accept: true });
    expect(parseClientMsg(JSON.stringify({ t: "pos", x: 12.5, y: 3 }))).toEqual({ t: "pos", x: 12.5, y: 3 });
    expect(parseClientMsg(JSON.stringify({ t: "emote", id: "wave" }))).toEqual({ t: "emote", id: "wave" });
    expect(parseClientMsg(JSON.stringify({ t: "leave", extra: 1 }))).toEqual({ t: "leave" });
  });

  it("отбрасывает мусор: не JSON, не по форме, лишние типы, нечисла, чужие эмоции", () => {
    for (const raw of [
      "не json",
      "[]",
      "null",
      "7",
      JSON.stringify({ t: "unknown" }),
      JSON.stringify({ t: "hello", token: "", status: "home" }),
      JSON.stringify({ t: "hello", token: "x", status: "sleeping" }),
      JSON.stringify({ t: "knock", host: "not-a-uuid" }),
      JSON.stringify({ t: "answer", guest: UUID, accept: "yes" }),
      JSON.stringify({ t: "pos", x: "1", y: 2 }),
      JSON.stringify({ t: "pos", x: 1e9, y: 2 }),
      JSON.stringify({ t: "emote", id: "<script>" }),
    ]) {
      expect(parseClientMsg(raw), raw).toBeNull();
    }
  });
});
