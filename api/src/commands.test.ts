import { describe, expect, it } from "vitest";
import { expeditionStamina, markCarried } from "@scrab/shared/digsite";
import { emptyGear } from "@scrab/shared/gear";
import { getEvent, getItem, progressionData } from "@scrab/shared/data";
import { xpToNext } from "@scrab/shared/crab";
import type { SaveData } from "@scrab/shared/save";
import { applySortieAction, siteLayout, type Sortie, type SortieAction } from "@scrab/shared/sortie";
import { DEFAULT_PROFILE } from "@scrab/shared/profile";
import { regionOfZone } from "@scrab/shared/journal";
import { graduate } from "./testing";
import { equipGear, finishSortie, newPlayer, renameCrab, setCrabName, setProfile, startSortie } from "./commands";

const T0 = Date.UTC(2026, 6, 1, 12);

function player(items: string[]): SaveData {
  const save = graduate(newPlayer(T0, "UTC"), T0);
  return { ...save, storage: items.map((itemId) => ({ itemId, count: 1 })) };
}

function geared(items: string[]): SaveData {
  const save = player(items);
  return { ...save, crab: { ...save.crab, level: 99 } };
}

describe("снаряжение в клешнях", () => {
  it("надевается только предмет экипировки со склада", () => {
    const save = geared(["upg_spoon_shovel", "upg_magnifier"]);
    expect(equipGear(save, 0, "upg_spoon_shovel")).toMatchObject({ ok: true });
    expect(equipGear(save, 1, "upg_magnifier")).toMatchObject({ ok: true });
    expect(equipGear(save, 0, "bottle_cap")).toEqual({ ok: false, error: "bad_request" });
    expect(equipGear(save, 0, "upg_crowbar")).toEqual({ ok: false, error: "bad_request" });
    expect(equipGear(save, 0, "no_such_item")).toEqual({ ok: false, error: "bad_request" });
    expect(equipGear(save, 4, "upg_spoon_shovel")).toEqual({ ok: false, error: "bad_request" });
  });

  it("снимается, пока не идёт вылазка", () => {
    const equipped = equipGear(geared(["upg_spoon_shovel"]), 0, "upg_spoon_shovel");
    if (!equipped.ok) throw new Error("не надели");
    const bare = equipGear(equipped.save, 0, null);
    expect(bare).toMatchObject({ ok: true });
    if (bare.ok) expect(bare.save.gear).toEqual(emptyGear());
  });

  it("на вылазке снаряжение менять нельзя", () => {
    const save = geared(["upg_spoon_shovel"]);
    const zone = Object.keys(save.sites)[0]!;
    const started = startSortie(save, zone, T0, "s1");
    if (!started.ok) throw new Error("вылазка не началась");
    expect(equipGear(started.save, 0, "upg_spoon_shovel")).toEqual({ ok: false, error: "sortie_active" });
  });

  it("надетое фиксируется на старте вылазки: фляга", () => {
    const save = geared(["upg_bottle_canteen"]);
    const zone = Object.keys(save.sites)[0]!;
    const base = startSortie(save, zone, T0, "s0");
    if (!base.ok) throw new Error("вылазка не началась");

    const canteen = equipGear(save, 0, "upg_bottle_canteen");
    if (!canteen.ok) throw new Error("не надели");
    const withCanteen = startSortie(canteen.save, zone, T0, "s1");
    if (!withCanteen.ok) throw new Error("вылазка не началась");
    expect(withCanteen.sortie.gear.slots).toEqual(["upg_bottle_canteen"]);
    expect(withCanteen.sortie.maxStamina).toBe(base.sortie.maxStamina + 5);
    expect(withCanteen.sortie.maxStamina).toBe(expeditionStamina(withCanteen.save.sites[zone]!.eventId, undefined, 5));
  });

  it("лупа: с начала вылазки блестят предметы под породой", () => {
    const equipped = equipGear(geared(["upg_magnifier"]), 0, "upg_magnifier");
    if (!equipped.ok) throw new Error("не надели");
    const zone = Object.keys(equipped.save.sites)[0]!;
    const started = startSortie(equipped.save, zone, T0, "s1");
    if (!started.ok) throw new Error("вылазка не началась");
    const shine = started.save.sites[zone]!.shine;
    expect(shine.length).toBeGreaterThan(0);
    expect(shine.length).toBeLessThanOrEqual(2);
  });

  it("слот открывается уровнем краба, закрытый слот не принимает предмет", () => {
    const low = { ...geared(["upg_magnifier"]), crab: { ...geared([]).crab, level: 1 } };
    expect(equipGear(low, 1, "upg_magnifier")).toEqual({ ok: false, error: "bad_request" });
    expect(equipGear(low, 0, "upg_magnifier")).toMatchObject({ ok: true });
    const open = { ...low, crab: { ...low.crab, level: progressionData.gear.slot_levels[1]! } };
    expect(equipGear(open, 1, "upg_magnifier")).toMatchObject({ ok: true });
  });

  it("один предмет в одном слоте: надетый переезжает", () => {
    const first = equipGear(geared(["upg_magnifier"]), 0, "upg_magnifier");
    if (!first.ok) throw new Error("не надели");
    const moved = equipGear(first.save, 2, "upg_magnifier");
    expect(moved).toMatchObject({ ok: true });
    if (moved.ok) expect(moved.save.gear.slots).toEqual([null, null, "upg_magnifier"]);
  });

  it("инструмент и спутники рядом: все едут с крабом на вылазку, закрытые слоты нет", () => {
    let save: SaveData = geared(["upg_magnifier", "upg_bottle_canteen", "upg_spoon_shovel"]);
    for (const [i, id] of ["upg_spoon_shovel", "upg_magnifier", "upg_bottle_canteen"].entries()) {
      const r = equipGear(save, i, id);
      if (!r.ok) throw new Error("не надели");
      save = r.save;
    }
    const zone = Object.keys(save.sites)[0]!;
    const started = startSortie(save, zone, T0, "s1");
    if (!started.ok) throw new Error("вылазка не началась");
    expect(started.sortie.gear.slots).toEqual(["upg_spoon_shovel", "upg_magnifier", "upg_bottle_canteen"]);
    const low = startSortie({ ...save, crab: { ...save.crab, level: 1 } }, zone, T0, "s2");
    if (!low.ok) throw new Error("вылазка не началась");
    expect(low.sortie.gear.slots).toEqual(["upg_spoon_shovel"]);
  });
});

describe("пустое место", () => {
  it("на место, где все находки унесены домой, не пускают и энергию не списывают", () => {
    const save = player([]);
    const zone = Object.keys(save.sites)[0]!;
    const site = save.sites[zone]!;
    const layout = siteLayout(site);
    const partly = markCarried(site, Object.fromEntries(layout.items.slice(1).map((it, idx) => [idx + 1, it.count])));
    expect(startSortie({ ...save, sites: { ...save.sites, [zone]: partly } }, zone, T0, "s1")).toMatchObject({ ok: true });
    const emptied = markCarried(site, Object.fromEntries(layout.items.map((it, idx) => [idx, it.count])));
    const empty = { ...save, sites: { ...save.sites, [zone]: emptied } };
    expect(startSortie(empty, zone, T0, "s2")).toEqual({ ok: false, error: "site_empty" });
  });
});

describe("опыт за вылазку", () => {
  function playCheapestFind() {
    const save = player([]);
    const zone = Object.keys(save.sites)[0]!;
    const started = startSortie(save, zone, T0, "s1");
    if (!started.ok) throw new Error("вылазка не началась");
    const rich: SaveData = { ...started.save, sortie: { ...started.sortie, stamina: 500, maxStamina: 500 } };
    const layout = siteLayout(rich.sites[zone]!);
    const idx = layout.items.map((it, i) => ({ i, cost: it.cells.length * it.layer })).sort((a, b) => a.cost - b.cost)[0]!.i;
    const actions: SortieAction[] = [];
    let state: { save: SaveData; sortie: Sortie } = { save: rich, sortie: rich.sortie! };
    const apply = (action: SortieAction) => {
      const step = applySortieAction(state.save, state.sortie, action);
      if (!step.result.ok) return false;
      state = { save: step.save, sortie: step.sortie };
      actions.push(action);
      return true;
    };
    for (const cell of layout.items[idx]!.cells) while (apply({ t: "dig", cell }));
    expect(apply({ t: "clean", item: idx, progress: 100 })).toBe(true);
    return { rich, actions, itemId: layout.items[idx]!.itemId, zone };
  }

  it("«Домой» начисляет опыт за поход и находку, первая находка утроена", () => {
    const { rich, actions, itemId, zone } = playCheapestFind();
    const done = finishSortie(rich, "s1", actions);
    if (!done.ok) throw new Error("не закрылась");
    const src = progressionData.crab_level.xp_sources;
    expect(rich.sites[zone]!.difficulty).toBe("easy");
    const find = src.find_by_rarity[getItem(itemId).rarity] * src.first_discovery_mult;
    expect(done.summary.xp).toMatchObject({ trip: src.sortie.xp, finds: find, firsts: 1, total: src.sortie.xp + find });
    const { crab } = done.save;
    const spent = Array.from({ length: crab.level - 1 }, (_, l) => xpToNext(l + 1)!).reduce((a, b) => a + b, 0);
    expect(spent + crab.xp).toBe(done.summary.xp!.total);
    expect(done.summary.xp!.levelTo).toBe(crab.level);
  });

  it("повторное «Домой» с тем же id опыт второй раз не начисляет", () => {
    const { rich, actions } = playCheapestFind();
    const first = finishSortie(rich, "s1", actions);
    if (!first.ok) throw new Error("не закрылась");
    const again = finishSortie(first.save, "s1", actions);
    if (!again.ok) throw new Error("повтор отказал");
    expect(again.summary).toEqual(first.summary);
    expect(again.save.crab).toEqual(first.save.crab);
  });

  it("предмет, который уже находили, даёт обычный опыт", () => {
    const { rich, actions, itemId } = playCheapestFind();
    const done = finishSortie({ ...rich, discovered: [itemId] }, "s1", actions);
    if (!done.ok) throw new Error("не закрылась");
    expect(done.summary.xp).toMatchObject({ firsts: 0, finds: progressionData.crab_level.xp_sources.find_by_rarity[getItem(itemId).rarity] });
  });

  function playWholeSite(skip: number[] = []) {
    const save = player([]);
    const zone = Object.keys(save.sites)[0]!;
    const started = startSortie(save, zone, T0, "s1");
    if (!started.ok) throw new Error("вылазка не началась");
    const rich: SaveData = { ...started.save, sortie: { ...started.sortie, stamina: 100000, maxStamina: 100000 } };
    const layout = siteLayout(rich.sites[zone]!);
    const actions: SortieAction[] = [];
    let state: { save: SaveData; sortie: Sortie } = { save: rich, sortie: rich.sortie! };
    const apply = (action: SortieAction) => {
      const step = applySortieAction(state.save, state.sortie, action);
      if (!step.result.ok) return false;
      state = { save: step.save, sortie: step.sortie };
      actions.push(action);
      return true;
    };
    for (let cell = 0; cell < layout.w * layout.h; cell++) while (apply({ t: "dig", cell }));
    layout.items.forEach((_, item) => {
      if (!skip.includes(item)) expect(apply({ t: "clean", item, progress: 100 })).toBe(true);
    });
    return { rich, actions, zone };
  }

  it("чистое место даёт бонус по размеру", () => {
    const { rich, actions, zone } = playWholeSite();
    const done = finishSortie(rich, "s1", actions);
    if (!done.ok) throw new Error("не закрылась");
    const size = getEvent(rich.sites[zone]!.eventId).size;
    expect(done.summary.xp!.cleanSite).toBe(progressionData.crab_level.xp_sources.clean_site.by_size[size]);
  });

  it("если одна находка осталась в пыли, бонуса нет", () => {
    const { rich, actions } = playWholeSite([0]);
    const done = finishSortie(rich, "s1", actions);
    if (!done.ok) throw new Error("не закрылась");
    expect(done.summary.xp!.cleanSite).toBe(0);
    expect(done.summary.xp!.trip).toBeGreaterThan(0);
  });

  it("зачистка засчитывается, даже если часть клеток осталась нетронутой", () => {
    const save = player([]);
    const zone = Object.keys(save.sites)[0]!;
    const started = startSortie(save, zone, T0, "s1");
    if (!started.ok) throw new Error("вылазка не началась");
    const rich: SaveData = { ...started.save, sortie: { ...started.sortie, stamina: 100000, maxStamina: 100000 } };
    const layout = siteLayout(rich.sites[zone]!);
    const actions: SortieAction[] = [];
    let state: { save: SaveData; sortie: Sortie } = { save: rich, sortie: rich.sortie! };
    const apply = (action: SortieAction) => {
      const step = applySortieAction(state.save, state.sortie, action);
      if (!step.result.ok) return false;
      state = { save: step.save, sortie: step.sortie };
      actions.push(action);
      return true;
    };
    const itemCells = new Set(layout.items.flatMap((it) => it.cells));
    for (const cell of itemCells) while (apply({ t: "dig", cell })) {  }
    layout.items.forEach((_, item) => expect(apply({ t: "clean", item, progress: 100 })).toBe(true));
    expect(itemCells.size).toBeLessThan(layout.w * layout.h);
    const done = finishSortie(rich, "s1", actions);
    if (!done.ok) throw new Error("не закрылась");
    const size = getEvent(rich.sites[zone]!.eventId).size;
    expect(done.summary.xp!.cleanSite).toBe(progressionData.crab_level.xp_sources.clean_site.by_size[size]);
  });

  it("повторный заход на то же место опыта за поход не даёт", () => {
    const { rich, actions, zone } = playCheapestFind();
    const first = finishSortie(rich, "s1", actions);
    if (!first.ok) throw new Error("не закрылась");
    expect(first.summary.xp!.trip).toBeGreaterThan(0);
    const again = startSortie(first.save, zone, T0, "s2");
    if (!again.ok) throw new Error("второй заход не начался");
    const layout = siteLayout(again.save.sites[zone]!);
    let hit: { cell: number; save: SaveData; sortie: Sortie } | null = null;
    for (let cell = 0; cell < layout.w * layout.h && !hit; cell++) {
      const step = applySortieAction(again.save, again.sortie, { t: "dig", cell });
      if (step.result.ok) hit = { cell, save: step.save, sortie: step.sortie };
    }
    if (!hit) throw new Error("удар не принят");
    const second = finishSortie({ ...hit.save, sortie: hit.sortie }, "s2", [{ t: "dig", cell: hit.cell }]);
    if (!second.ok) throw new Error("не закрылась");
    expect(second.summary.xp!.trip).toBe(0);
  });

  it("недокопанное место бонуса не даёт", () => {
    const { rich, actions } = playCheapestFind();
    const done = finishSortie(rich, "s1", actions);
    if (!done.ok) throw new Error("не закрылась");
    expect(done.summary.xp!.cleanSite).toBe(0);
  });

  it("вылазка без единого удара опыта не даёт", () => {
    const save = player([]);
    const started = startSortie(save, Object.keys(save.sites)[0]!, T0, "s1");
    if (!started.ok) throw new Error("вылазка не началась");
    const done = finishSortie(started.save, "s1", []);
    if (!done.ok) throw new Error("не закрылась");
    expect(done.summary.xp).toMatchObject({ total: 0 });
    expect(done.save.crab).toEqual(started.save.crab);
  });
});

describe("оформление мини-профиля", () => {
  const named = (level: number): SaveData => ({ ...player([]), crab: { name: "Клешня", level, xp: 0 } });

  it("открытая по уровню рамка выбирается и сохраняется, остальные слоты не трогаются", () => {
    const r = setProfile(named(10), { frame: "frame_driftwood" });
    if (!r.ok) throw new Error("не применилось");
    expect(r.save.crab.profile).toEqual({ ...DEFAULT_PROFILE, frame: "frame_driftwood" });
    const next = setProfile(r.save, { title: "title_digger" });
    if (!next.ok) throw new Error("не применилось");
    expect(next.save.crab.profile).toEqual({ ...DEFAULT_PROFILE, frame: "frame_driftwood", title: "title_digger" });
  });

  it("закрытое по уровню, чужой слот и неизвестный id отклоняются, сохранение не меняется", () => {
    const save = named(3);
    expect(setProfile(save, { frame: "frame_legendary" })).toEqual({ ok: false, error: "bad_request" });
    expect(setProfile(save, { frame: "bg_sunset" })).toEqual({ ok: false, error: "bad_request" });
    expect(setProfile(save, { title: "nope" })).toEqual({ ok: false, error: "bad_request" });
  });

  it("до выбора имени оформлять нечего", () => {
    expect(setProfile(player([]), { frame: "frame_shell" })).toEqual({ ok: false, error: "bad_request" });
  });
});

describe("имя краба", () => {
  const named = (pearls = 0) => {
    const named = setCrabName(newPlayer(T0, "UTC"), "  Клешня  Первая ");
    if (!named.ok) throw new Error("не назвали");
    return { ...named.save, currencies: { ...named.save.currencies, pearls } };
  };

  it("при старте имя задаётся один раз, пробелы чистятся, смена не считается", () => {
    const save = named();
    expect(save.crab.name).toBe("Клешня Первая");
    expect(save.crab.renames ?? 0).toBe(0);
    expect(setCrabName(save, "Другое")).toEqual({ ok: false, error: "bad_name" });
  });

  it("первая смена бесплатна", () => {
    const r = renameCrab(named(0), "Бочок");
    if (!r.ok) throw new Error(r.error);
    expect(r.save.crab).toMatchObject({ name: "Бочок", renames: 1 });
    expect(r.save.currencies.pearls).toBe(0);
  });

  it("вторая и дальше стоят самоцветов; не хватает - отказ без изменений", () => {
    const first = renameCrab(named(60), "Бочок");
    if (!first.ok) throw new Error(first.error);
    expect(renameCrab({ ...first.save, currencies: { ...first.save.currencies, pearls: 49 } }, "Клешня")).toEqual({ ok: false, error: "no_pearls" });
    const second = renameCrab(first.save, "Клешня");
    if (!second.ok) throw new Error(second.error);
    expect(second.save.currencies.pearls).toBe(10);
    expect(second.save.crab).toMatchObject({ name: "Клешня", renames: 2 });
  });

  it("то же имя и неподходящая длина отклоняются, самоцветы целы", () => {
    const save = named(100);
    expect(renameCrab(save, "Клешня Первая")).toEqual({ ok: false, error: "name_same" });
    expect(renameCrab(save, "Я")).toEqual({ ok: false, error: "bad_name" });
    expect(renameCrab(save, "Я".repeat(17))).toEqual({ ok: false, error: "bad_name" });
    expect(renameCrab(newPlayer(T0, "UTC"), "Бочок")).toEqual({ ok: false, error: "bad_name" });
  });
});

describe("дневник: регион открывается вылазкой", () => {
  it("первая вылазка в регион открывает его запись", () => {
    const save = player([]);
    const siteId = Object.keys(save.sites)[0]!;
    const started = startSortie({ ...save, journal: { ...save.journal, region: [] } }, siteId, T0, "s1");
    if (!started.ok) throw new Error("вылазка не началась");
    expect(started.save.journal.region).toEqual([regionOfZone(save.sites[siteId]!.zoneId)]);
  });
});
