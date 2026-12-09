import { describe, expect, it } from "vitest";
import { eventsData, itemsData } from "./data";
import {
  applyReward, claimableRewards, claimReward, countCleared, discover, groundCleared, groundFill, hasClaimable, isEntryOpen, journalEntries,
  regionEvents, regionFinds, regionFound, regionGrounds, regionOfZone, sectionProgress, sectionRewards,
} from "./journal";
import { createNewSave, migrateSave } from "./save";

const fresh = () => createNewSave(1, "UTC");

const fillGrounds = (save: ReturnType<typeof fresh>) => ({
  ...save,
  journal: { ...save.journal, cleared: Object.fromEntries(Object.entries(eventsData.ground).map(([id, g]) => [id, g.journal_goal])) },
});

describe("дневник: записи", () => {
  it("в разделах есть предметы, породы и NPC (торговцы + пеликан)", () => {
    expect(journalEntries("ground")).toEqual(["sand", "shell_grit", "clay", "limestone"]);
    expect(journalEntries("npc")).toContain("turtle");
    expect(journalEntries("npc")).toContain("pelican");
  });

  it("эксклюзивы дневника в раздел предметов не входят", () => {
    const journalOnly = itemsData.items.filter((it) => it.exclusive === "journal").map((it) => it.id);
    for (const id of journalOnly) expect(journalEntries("items")).not.toContain(id);
  });

  it("новая игра: всё закрыто, discover открывает запись один раз", () => {
    let save = fresh();
    expect(sectionProgress(save, "ground").open).toBe(0);
    save = discover(save, "ground", ["clay", "clay"]);
    expect(isEntryOpen(save, "ground", "clay")).toBe(true);
    expect(save.journal.ground).toEqual(["clay"]);
    expect(discover(save, "ground", ["clay"])).toBe(save);
  });

  it("предметы открываются через discovered", () => {
    const save = discover(fresh(), "items", ["seaweed"]);
    expect(save.discovered).toContain("seaweed");
    expect(isEntryOpen(save, "items", "seaweed")).toBe(true);
  });
});

describe("дневник: награды", () => {
  it("награду раздела можно забрать, когда он заполнен, и только один раз", () => {
    let save = fresh();
    expect(claimReward(save, "ground", 1)).toBeNull();
    save = fillGrounds(discover(save, "ground", journalEntries("ground")));
    expect(hasClaimable(save)).toBe(true);
    const reward = sectionRewards("ground")[0]!;
    const after = claimReward(save, "ground", 1)!;
    expect(after.currencies.shells).toBe(save.currencies.shells + (reward.shells ?? 0));
    expect(claimableRewards(after, "ground")).toEqual([]);
    expect(claimReward(after, "ground", 1)).toBeNull();
  });

  it("промежуточные пороги раздела предметов открываются по доле", () => {
    const all = journalEntries("items");
    const quarter = discover(fresh(), "items", all.slice(0, Math.ceil(all.length * 0.25)));
    expect(claimableRewards(quarter, "items").map((r) => r.at)).toEqual([0.25]);
    const almost = discover(fresh(), "items", all.slice(0, Math.ceil(all.length * 0.25) - 1));
    expect(claimableRewards(almost, "items")).toEqual([]);
  });

  it("награды раздела предметов зачисляются на счёт и не ломают прогресс раздела", () => {
    const all = journalEntries("items");
    const start = discover(fresh(), "items", all);
    let save = start;
    const rewards = sectionRewards("items");
    for (const r of rewards) save = claimReward(save, "items", r.at)!;
    expect(save.currencies.shells - start.currencies.shells).toBe(rewards.reduce((n, r) => n + (r.shells ?? 0), 0));
    expect(save.currencies.pearls - start.currencies.pearls).toBe(rewards.reduce((n, r) => n + (r.pearls ?? 0), 0));
    expect(sectionProgress(save, "items")).toEqual({ open: all.length, total: all.length });
  });

  it("награда-предмет кладётся на склад и открывает запись", () => {
    const save = applyReward(fresh(), { items: ["driftwood"] });
    expect(save.storage.some((s) => s.itemId === "driftwood")).toBe(true);
    expect(save.discovered).toContain("driftwood");
  });

});

describe("дневник: сохранение", () => {
  it("v5 → v6 добавляет пустой дневник", () => {
    const { journal: _j, ...v5 } = { ...fresh(), version: 5 };
    expect(migrateSave(v5).journal).toEqual({ ground: [], npc: [], region: [], cleared: {}, claimed: [] });
  });

  it("v28 → v29 открывает регионы мест, где краб уже был, и регион обучения тем, кто копал", () => {
    const { region: _r, ...old } = fresh().journal;
    const site = { zoneId: "tide_pools", visits: 2 };
    const unvisited = { zoneId: "dunes", visits: 0 };
    const v28 = { ...fresh(), version: 28, journal: old, sites: { a: site, b: unvisited } };
    expect(migrateSave(v28).journal.region).toEqual(["rocky_shore"]);
    expect(migrateSave({ ...v28, sites: {}, journal: { ...old, cleared: { clay: 3 } } }).journal.region).toEqual(["beach"]);
    expect(migrateSave({ ...v28, sites: {} }).journal.region).toEqual([]);
  });
});

describe("дневник: регионы", () => {
  it("в разделе все регионы острова, и ещё не вышедшие", () => {
    expect(journalEntries("region")).toContain("beach");
    expect(journalEntries("region")).toContain("mountain_lake");
    expect(regionOfZone("far_cape")).toBe("rocky_shore");
    expect(regionOfZone("nowhere")).toBeNull();
  });

  it("находки и породы региона — из событий его зон, включая запасные зоны шторма", () => {
    const beach = regionEvents("beach").map((e) => e.id);
    expect(beach).toContain("high_tide");
    expect(beach).not.toContain("dev_all_grounds");
    expect(beach).not.toContain("tutorial_1");
    expect(regionEvents("rocky_shore").map((e) => e.id)).toContain("storm");
    expect(regionFinds("beach")).toContain("message_bottle");
    expect(regionGrounds("beach")).not.toContain("planks");
    expect(regionFinds("jungle")).toEqual([]);
    expect(regionGrounds("jungle")).toEqual([]);
  });

  it("найдено X из Y считается по discovered", () => {
    const first = regionFinds("rocky_shore")[0]!;
    const save = discover(fresh(), "items", [first]);
    expect(regionFound(save, "rocky_shore")).toEqual({ found: 1, total: regionFinds("rocky_shore").length });
  });

  it("раздел растёт записями, награды раздела по доле открытых регионов", () => {
    let save = discover(fresh(), "region", ["beach", "rocky_shore"]);
    expect(sectionProgress(save, "region")).toEqual({ open: 2, total: journalEntries("region").length });
    expect(claimableRewards(save, "region")).toEqual([]);
    save = discover(save, "region", journalEntries("region"));
    expect(claimableRewards(save, "region").length).toBe(sectionRewards("region").length);
  });
});

describe("дневник: статистика пород", () => {
  it("пробитые слои растят страницу породы до цели, не выше", () => {
    let save = fresh();
    expect(groundCleared(save, "clay")).toBe(0);
    expect(groundFill(save, "clay")).toBe(0);
    save = countCleared(save, "clay");
    expect(groundCleared(save, "clay")).toBe(1);
    expect(groundFill(save, "clay")).toBeCloseTo(1 / eventsData.ground.clay!.journal_goal);
    for (let i = 0; i < eventsData.ground.clay!.journal_goal * 2; i++) save = countCleared(save, "clay");
    expect(groundFill(save, "clay")).toBe(1);
  });

  it("раздел пород считается как сумма заполнения страниц, а не число открытых записей", () => {
    const opened = discover(fresh(), "ground", journalEntries("ground"));
    expect(sectionProgress(opened, "ground").open).toBe(0);
    expect(hasClaimable(opened)).toBe(false);
    const one = { ...fresh(), journal: { ...fresh().journal, cleared: { clay: eventsData.ground.clay!.journal_goal } } };
    expect(sectionProgress(one, "ground")).toEqual({ open: 1, total: 4 });
  });
});

describe("дневник: снятые с добычи предметы", () => {
  it("мусор (retired) не запись дневника и в заполнение раздела не идёт", () => {
    const retired = itemsData.items.filter((it) => it.retired).map((it) => it.id);
    expect(retired).toEqual(expect.arrayContaining(["candy_wrapper", "chip_bag", "soda_can", "deflated_balloon", "receipt"]));
    const entries = journalEntries("items");
    for (const id of retired) expect(entries).not.toContain(id);
    const save = { ...fresh(), discovered: [...retired, "scallop_shell"] };
    expect(sectionProgress(save, "items")).toEqual({ open: 1, total: entries.length });
  });
});
