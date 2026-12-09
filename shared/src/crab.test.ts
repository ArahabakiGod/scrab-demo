import { describe, expect, it } from "vitest";
import { addXp, cleanCrabName, isSpecialReward, LEVEL_TIER_COUNT, levelReward, levelRewards, levelTier, MAX_CRAB_LEVEL, renameCost, sortieXp, validCrabName, xpToNext } from "./crab";
import { eventsData, itemsData, progressionData, socialData, type Rarity } from "./data";
import { createNewSave } from "./save";

describe("кривая опыта", () => {
  it("считает по формуле round(776 + 47 * level^0.6)", () => {
    expect(xpToNext(1)).toBe(823);
    expect(xpToNext(10)).toBe(Math.round(776 + 47 * 10 ** 0.6));
    expect(xpToNext(49)).toBe(Math.round(776 + 47 * 49 ** 0.6));
  });

  it("первые 10 уровней — около 15% всего пути: две недели из трёх месяцев (GDD 8)", () => {
    let first = 0;
    for (let l = 1; l < 10; l++) first += xpToNext(l)!;
    expect(first).toBeGreaterThan(7_500);
    expect(first).toBeLessThan(8_500);
  });

  it("до 50-го уровня около 53 тыс. опыта: три месяца спокойной игры (GDD 8, api/tools/pace-sim.ts)", () => {
    let total = 0;
    for (let l = 1; l < MAX_CRAB_LEVEL; l++) total += xpToNext(l)!;
    expect(total).toBeGreaterThan(50_000);
    expect(total).toBeLessThan(56_000);
  });

  it("растёт с уровнем и не заканчивается раньше максимума", () => {
    for (let l = 1; l < MAX_CRAB_LEVEL - 1; l++) expect(xpToNext(l + 1)!).toBeGreaterThan(xpToNext(l)!);
  });

  it("на максимальном уровне дальше расти некуда", () => {
    expect(xpToNext(MAX_CRAB_LEVEL)).toBeNull();
  });

  it("ни одно значение не лежит на границе округления (движки JS не разойдутся)", () => {
    for (let l = 1; l < MAX_CRAB_LEVEL; l++) {
      const raw = 80 * l ** 1.6;
      expect(Math.abs((raw % 1) - 0.5)).toBeGreaterThan(1e-6);
    }
  });
});

describe("ступени рамки уровня", () => {
  it("уровень попадает в свою ступень по границам из данных", () => {
    expect(levelTier(1)).toEqual({ id: "common", index: 0 });
    expect(levelTier(9).index).toBe(0);
    expect(levelTier(10)).toEqual({ id: "uncommon", index: 1 });
    expect(levelTier(19).index).toBe(1);
    expect(levelTier(20).id).toBe("rare");
    expect(levelTier(30).id).toBe("epic");
    expect(levelTier(40).id).toBe("legendary");
    expect(levelTier(MAX_CRAB_LEVEL)).toEqual({ id: "legendary", index: LEVEL_TIER_COUNT - 1 });
  });

  it("ступени идут по порядку и не пропускают уровни", () => {
    let prev = levelTier(1).index;
    for (let l = 2; l <= MAX_CRAB_LEVEL; l++) {
      const now = levelTier(l).index;
      expect(now === prev || now === prev + 1).toBe(true);
      prev = now;
    }
    expect(prev).toBe(LEVEL_TIER_COUNT - 1);
  });
});

describe("награды за уровни", () => {
  it("каждый уровень даёт блёстки по формуле, каждый пятый ещё самоцветы", () => {
    expect(levelReward(2).shells).toBe(100 + 100);
    expect(levelReward(2).pearls).toBe(0);
    expect(levelReward(5).pearls).toBe(10);
    expect(levelReward(7).shells).toBe(350);
  });

  it("особые награды берутся из данных", () => {
    expect(levelReward(3).unlock).toContain("feature:friends");
    expect(levelReward(4).items).toEqual(["cos_straw_hat"]);
    expect(levelReward(4).profile).toEqual(["title_digger"]);
    expect(isSpecialReward(levelReward(4))).toBe(true);
    expect(isSpecialReward(levelReward(11))).toBe(false);
  });

  it("список идёт со 2 уровня до максимума без пропусков", () => {
    const list = levelRewards();
    expect(list[0]!.level).toBe(2);
    expect(list[list.length - 1]!.level).toBe(MAX_CRAB_LEVEL);
    expect(list).toHaveLength(MAX_CRAB_LEVEL - 1);
  });
});

describe("опыт за вылазку", () => {
  const src = progressionData.crab_level.xp_sources;
  const idOf = (rarity: Rarity) => itemsData.items.find((i) => i.rarity === rarity)!.id;
  const common = idOf("common");
  const rare = idOf("rare");

  it("первый заход даёт одинаковый опыт на месте любого размера, повторный не даёт ничего", () => {
    for (const size of ["small", "medium", "large"] as const) {
      expect(sortieXp({ size, digs: 5, firstVisit: true, cleared: false, finds: [], known: [] })).toEqual({ trip: src.sortie.xp, cleanSite: 0, finds: 0, firsts: 0, total: src.sortie.xp });
      expect(sortieXp({ size, digs: 5, firstVisit: false, cleared: false, finds: [], known: [] }).total).toBe(0);
    }
  });

  it("опыт за находки умножается на xp_mult сложности, поход и чистое место нет", () => {
    const plain = sortieXp({ size: "medium", digs: 3, firstVisit: true, cleared: true, finds: [rare, common], known: [rare, common] });
    const hard = sortieXp({ size: "medium", digs: 3, firstVisit: true, cleared: true, finds: [rare, common], known: [rare, common], difficulty: "hard" });
    expect(hard.finds).toBe(Math.round(plain.finds * eventsData.difficulties.hard.xp_mult));
    expect(hard.trip).toBe(plain.trip);
    expect(hard.cleanSite).toBe(plain.cleanSite);
    expect(sortieXp({ size: "medium", digs: 3, firstVisit: true, cleared: false, finds: [rare], known: [rare], difficulty: "easy" }).finds).toBe(plain.finds - src.find_by_rarity.common);
  });

  it("выход без единого удара опыта не даёт", () => {
    expect(sortieXp({ size: "large", digs: 0, firstVisit: true, cleared: false, finds: [], known: [] }).total).toBe(0);
  });

  it("чистое место даёт бонус по размеру, но только если краб в этой вылазке работал", () => {
    for (const size of ["small", "medium", "large"] as const) {
      const r = sortieXp({ size, digs: 1, firstVisit: true, cleared: true, finds: [], known: [] });
      expect(r.cleanSite).toBe(src.clean_site.by_size[size]);
      expect(r.total).toBe(src.sortie.xp + src.clean_site.by_size[size]);
      expect(sortieXp({ size, digs: 1, firstVisit: false, cleared: true, finds: [], known: [] }).total).toBe(src.clean_site.by_size[size]);
    }
    expect(sortieXp({ size: "small", digs: 0, firstVisit: true, cleared: true, finds: [], known: [] }).total).toBe(0);
  });

  it("находка даёт опыт по редкости, первая находка предмета в несколько раз больше", () => {
    const known = sortieXp({ size: "small", digs: 1, firstVisit: true, cleared: false, finds: [common, rare], known: [common, rare] });
    expect(known.finds).toBe(src.find_by_rarity.common + src.find_by_rarity.rare);
    expect(known.firsts).toBe(0);
    const fresh = sortieXp({ size: "small", digs: 1, firstVisit: true, cleared: false, finds: [rare], known: [] });
    expect(fresh.finds).toBe(src.find_by_rarity.rare * src.first_discovery_mult);
    expect(fresh.firsts).toBe(1);
  });

  it("одинаковые предметы за одну вылазку первыми считаются один раз", () => {
    const r = sortieXp({ size: "small", digs: 1, firstVisit: true, cleared: false, finds: [common, common, common], known: [] });
    expect(r.firsts).toBe(1);
    expect(r.finds).toBe(src.find_by_rarity.common * src.first_discovery_mult + src.find_by_rarity.common * 2);
  });
});

describe("начисление опыта", () => {
  const fresh = () => createNewSave(0, "UTC");

  it("опыт копится внутри уровня без наград", () => {
    const r = addXp(fresh(), 30);
    expect(r.save.crab).toMatchObject({ level: 1, xp: 30 });
    expect([r.from, r.to]).toEqual([1, 1]);
    expect(r.save.currencies).toEqual({ shells: 0, pearls: 0 });
  });

  it("новый уровень выдаёт награду и переносит излишек", () => {
    const r = addXp(fresh(), xpToNext(1)! + 7);
    expect(r.save.crab).toMatchObject({ level: 2, xp: 7 });
    expect(r.save.currencies.shells).toBe(levelReward(2).shells);
  });

  it("за один раз можно взять несколько уровней: награды складываются, предметы уходят на склад", () => {
    const need = [1, 2, 3, 4].reduce((sum, l) => sum + xpToNext(l)!, 0);
    const r = addXp(fresh(), need);
    expect([r.from, r.to]).toEqual([1, 5]);
    expect(r.save.crab.xp).toBe(0);
    expect(r.save.currencies.shells).toBe([2, 3, 4, 5].reduce((s, l) => s + levelReward(l).shells, 0));
    expect(r.save.currencies.pearls).toBe(levelReward(5).pearls);
    expect(r.save.storage.some((s) => s.itemId === "cos_straw_hat")).toBe(true);
  });

  it("на максимальном уровне опыт не копится", () => {
    const save = { ...fresh(), crab: { name: null, level: MAX_CRAB_LEVEL, xp: 0 } };
    const r = addXp(save, 5000);
    expect(r.save.crab).toMatchObject({ level: MAX_CRAB_LEVEL, xp: 0 });
    expect(r.save.currencies).toEqual({ shells: 0, pearls: 0 });
  });
});

describe("имя краба", () => {
  it("лишние пробелы убираются", () => {
    expect(cleanCrabName("  Клешня   Первая ")).toBe("Клешня Первая");
  });

  it("длина проверяется по правилам social.json", () => {
    const { min_len, max_len } = socialData.profile.crab_name;
    expect(validCrabName("я".repeat(min_len - 1))).toBe(false);
    expect(validCrabName("я".repeat(min_len))).toBe(true);
    expect(validCrabName("я".repeat(max_len))).toBe(true);
    expect(validCrabName("я".repeat(max_len + 1))).toBe(false);
  });

  it("первая смена бесплатна, дальше платная", () => {
    const save = createNewSave(0, "UTC");
    expect(renameCost(save)).toBe(0);
    expect(renameCost({ crab: { ...save.crab, renames: 1 } })).toBe(socialData.profile.crab_name.rename_cost_pearls);
  });
});
