import { describe, expect, it } from "vitest";
import { levelReward, MAX_CRAB_LEVEL } from "./crab";
import { socialData } from "./data";
import { applyProfileChoice, DEFAULT_PROFILE, PROFILE_SLOTS, profileOf, profileOptions, profileOwned } from "./profile";

describe("мини-профиль", () => {
  it("по умолчанию простая рамка, простой фон и титул новичка", () => {
    expect(DEFAULT_PROFILE).toEqual({ frame: "frame_default", background: "bg_default", title: "title_newbie" });
    expect(profileOf({ level: 1 })).toEqual(DEFAULT_PROFILE);
  });

  it("каждая награда профиля за уровень выбирается в своём слоте и открывается ровно на своём уровне", () => {
    for (let level = 2; level <= MAX_CRAB_LEVEL; level++) {
      for (const id of levelReward(level).profile) {
        const type = socialData.profile_cosmetics.find((c) => c.id === id)!.type;
        if (!(PROFILE_SLOTS as readonly string[]).includes(type)) continue;
        expect(profileOptions(type as "frame").find((o) => o.id === id)?.unlockLevel).toBe(level);
        expect(profileOwned({ level: level - 1 }, id)).toBe(false);
        expect(profileOwned({ level }, id)).toBe(true);
      }
    }
  });

  it("выбор открытой рамки применяется, закрытой нет", () => {
    const crab = { level: 10 };
    expect(applyProfileChoice(crab, { frame: "frame_driftwood" })?.frame).toBe("frame_driftwood");
    expect(applyProfileChoice(crab, { frame: "frame_pearl" })).toBeNull();
    expect(applyProfileChoice(crab, { frame: "bg_sunset" })).toBeNull();
    expect(applyProfileChoice(crab, { title: "no_such" })).toBeNull();
  });

  it("слоты меняются независимо, остальные остаются", () => {
    const crab = { level: 14, profile: { frame: "frame_driftwood" } };
    const next = applyProfileChoice(crab, { background: "bg_night_beach" })!;
    expect(next).toEqual({ ...DEFAULT_PROFILE, frame: "frame_driftwood", background: "bg_night_beach" });
  });

  it("показывается только открытое: после потери уровня или с подделанным id остаётся значение по умолчанию", () => {
    expect(profileOf({ level: 3, profile: { frame: "frame_legendary", title: "bogus" } })).toEqual(DEFAULT_PROFILE);
  });

  it("косметика за ачивки уровнем не открывается, только наградой (crab.unlocks)", () => {
    expect(profileOwned({ level: MAX_CRAB_LEVEL }, "title_gull_nemesis")).toBe(false);
    expect(profileOwned({ level: 1, unlocks: ["title_gull_nemesis"] }, "title_gull_nemesis")).toBe(true);
    expect(applyProfileChoice({ level: 1 }, { title: "title_gull_nemesis" })).toBeNull();
    expect(applyProfileChoice({ level: 1, unlocks: ["title_gull_nemesis"] }, { title: "title_gull_nemesis" })?.title).toBe("title_gull_nemesis");
  });
});
