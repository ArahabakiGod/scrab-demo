import { describe, expect, it } from "vitest";
import { pickEventForZone } from "./events";

describe("выбор события для зоны (временный)", () => {
  it("к поздней игре маленьких мест меньше (events.json → size_weights)", () => {
    const share = (level: number) => {
      let small = 0;
      for (let s = 0; s < 600; s++) if (pickEventForZone("surf_line", false, () => false, `w${s}`, new Set(), level)!.size === "small") small++;
      return small / 600;
    };
    const early = share(5);
    const late = share(40);
    expect(late).toBeLessThan(early * 0.75);
    expect(late).toBeGreaterThan(0);
  });

  it("не выбирает ночные события днём и события без нужного предмета", () => {
    for (let s = 0; s < 50; s++) {
      const ev = pickEventForZone("picnic_meadow", false, () => false, `p${s}`)!;
      expect(ev.time_of_day).not.toBe("night");
      expect(ev.requires).toBeUndefined();
    }
  });
});
