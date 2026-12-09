import { describe, expect, it } from "vitest";
import { eventsData, getEvent, tutorialData } from "./data";
import { createSiteState, generateLayout, hitsToLayer, LAYOUT_GEN, siteCells, siteLayers, type SiteLayout, type SiteState } from "./digsite";
import { emptyGear, type Gear } from "./gear";
import { createNewSave, migrateSave, SAVE_VERSION, type SaveData } from "./save";
import { sieveOf, sieveReady, siftRoll, sortieSift } from "./sieve";
import { sortieClean, sortieDig, sortieHint, type Sortie } from "./sortie";
import {
  isHomeBlocked, isTutorialActive, lessonGoalsMet, lessonOfEvent, lessonOfStep, stepAfterCraft, stepAfterEquip, stepAfterGift, stepAfterLesson,
  tutorialPrompt, tutorialStep, TUTORIAL_RECIPE, TUTORIAL_TOOL, type TutorialPrompt,
} from "./tutorial";

const T0 = 1_000_000;
const ZONE = "surf_line";

function lessonById(id: string) {
  return tutorialData.lessons.find((l) => l.id === id)!;
}

function startLesson(id: string, gear: Gear = emptyGear()) {
  const lesson = lessonById(id);
  const site = createSiteState(lesson.event, ZONE, `tutorial:${id}`, T0);
  const stamina = getEvent(lesson.event).stamina!;
  const sortie: Sortie = { id: "s1", zoneId: ZONE, siteId: site.id, stamina, maxStamina: stamina, hints: lesson.hints, gear, found: [], ...(lesson.sieve ? { sieveFill: lesson.sieve.layers_per_fill, ...(lesson.sieve.first_loot ? { sieveFirst: lesson.sieve.first_loot } : {}) } : {}) };
  const save: SaveData = { ...createNewSave(T0, "UTC"), sites: { [site.id]: site }, sortie };
  return { lesson, layout: generateLayout(lesson.event, site.seed) as SiteLayout, save, sortie };
}

function followPrompts(id: string, gear: Gear = emptyGear()) {
  const { lesson, layout, ...start } = startLesson(id, gear);
  let save = start.save;
  let sortie = start.sortie;
  const ids: string[] = [];
  for (let step = 0; step < 400; step++) {
    const site = Object.values(save.sites)[0]!;
    const p: TutorialPrompt | null = tutorialPrompt(lesson, layout, site, sortie);
    if (!p) break;
    if (ids[ids.length - 1] !== p.id) ids.push(p.id);
    if (p.target.kind === "cell") {
      const r = sortieDig(save, sortie, p.target.cell);
      if (!r.result.ok) break;
      ({ save, sortie } = r);
    } else if (p.target.kind === "item") {
      const r = sortieClean(save, sortie, p.target.item, 100);
      if (!r.result.ok) break;
      ({ save, sortie } = r);
    } else if (p.target.kind === "button" && p.target.button === "hint") {
      const r = sortieHint(save, sortie);
      if (!r.result.ok) break;
      ({ save, sortie } = r);
    } else if (p.target.kind === "button" && p.target.button === "sieve") {
      const r = sortieSift(save, sortie);
      if (!r.result.ok) break;
      ({ save, sortie } = r);
    } else break;
  }
  return { lesson, layout, save, sortie, site: Object.values(save.sites)[0]! as SiteState, ids };
}

function digCost(layout: SiteLayout, itemIdx: number[]): number {
  return itemIdx.reduce((sum, i) => sum + layout.items[i]!.cells.reduce((s, c) => s + hitsToLayer(layout, c, layout.items[i]!.layer), 0), 0);
}

describe("раскладка обучающих мест", () => {
  it("у каждого обучающего события есть урок, у каждого урока своё событие", () => {
    const scripted = eventsData.events.filter((e) => e.scripted);
    expect(scripted.length).toBe(tutorialData.lessons.length);
    for (const l of tutorialData.lessons) expect(getEvent(l.event).scripted).toBe(true);
    for (const e of scripted) expect(lessonOfEvent(e.id)).not.toBeNull();
  });

  it.each(tutorialData.lessons.map((l) => l.id))("%s: форма, слои и находки сходятся с событием", (id) => {
    const lesson = lessonById(id);
    const ev = getEvent(lesson.event);
    const layout = generateLayout(lesson.event, "any-seed");
    expect(layout.w).toBe(lesson.grid[0]!.length);
    expect(layout.h).toBe(lesson.grid.length);
    expect(layout.layers).toBe(siteLayers({ eventId: ev.id, gen: LAYOUT_GEN }));
    expect(layout.active!.reduce((n, v) => n + v, 0)).toBe(siteCells(ev));
    expect(layout.items.length).toBe(lesson.items.length);
    const seen = new Set<number>();
    layout.items.forEach((it, idx) => {
      for (const c of it.cells) {
        expect(layout.active![c]).toBe(1);
        expect(seen.has(c)).toBe(false);
        seen.add(c);
        expect(layout.itemAt[c]).toBe(idx);
      }
      expect(it.layer).toBeLessThanOrEqual(layout.layers);
    });
  });

  it("раскладка не зависит от seed", () => {
    const a = generateLayout("tutorial_2", "one");
    const b = generateLayout("tutorial_2", "two");
    expect(b.items).toEqual(a.items);
    expect(b.cells).toEqual(a.cells);
  });

  it("место не истекает в обозримом будущем", () => {
    const site = createSiteState("tutorial_1", ZONE, "s", T0);
    expect(site.expiresAt - T0).toBeGreaterThan(24 * 3_600_000 * 300);
    expect(site.hits.length).toBe(generateLayout("tutorial_1", "s").w * generateLayout("tutorial_1", "s").h);
  });
});

describe("прохождение уроков по подсказкам", () => {
  it("урок 1: две находки, силы с запасом, в конце «Домой»", () => {
    const r = followPrompts("tutorial_1");
    expect(r.ids[0]).toBe("dig_first");
    expect(r.ids).toContain("tap_heap");
    expect(r.ids[r.ids.length - 1]).toBe("go_home");
    expect(lessonGoalsMet(r.lesson, r.layout, r.site, r.sortie.found)).toBe(true);
    expect(r.sortie.stamina).toBeGreaterThan(r.sortie.maxStamina / 2);
    expect(isHomeBlocked(r.lesson, r.layout, r.site, r.sortie)).toBe(false);
  });

  it("урок 2: нужные находки набираются, силы хватает, материалы для совка: ложка и канат", () => {
    const r = followPrompts("tutorial_2");
    expect(r.ids[0]).toBe("dig_first_materials");
    expect(r.ids).toContain("dig_clay");
    expect(r.ids[r.ids.length - 1]).toBe("go_home");
    expect(r.sortie.stamina).toBeGreaterThanOrEqual(0);
    const got = (id: string) => r.layout.items.filter((it, i) => it.itemId === id && r.sortie.found.includes(i)).reduce((n, it) => n + it.count, 0);
    expect(got("spoon")).toBe(1);
    expect(got("rope_scrap")).toBe(1);
  });

  it("урок 2: бюджет сил — нужное влезает с запасом, а лишняя крупная находка нет", () => {
    const lesson = lessonById("tutorial_2");
    const layout = generateLayout(lesson.event, "x");
    const stamina = getEvent(lesson.event).stamina!;
    const needed = layout.items.map((it, i) => (lesson.goals.found![it.itemId] !== undefined ? i : -1)).filter((i) => i >= 0);
    const driftwood = layout.items.findIndex((it) => it.itemId === "driftwood");
    const required = digCost(layout, needed);
    expect(required * 1.25).toBeLessThanOrEqual(stamina);
    expect(required + digCost(layout, [driftwood])).toBeGreaterThan(stamina);
    expect(digCost(layout, layout.items.map((_, i) => i))).toBeGreaterThan(stamina);
  });

  it("урок 3: глазик первым, с совком глина пробивается быстрее, цель — три расчищенные находки", () => {
    const withTool = followPrompts("tutorial_3", { slots: [TUTORIAL_TOOL] });
    expect(withTool.ids[0]).toBe("use_hint");
    expect(withTool.ids).toContain("dig_clay_tool");
    expect(withTool.ids[withTool.ids.length - 1]).toBe("go_home");
    expect(withTool.sortie.hints).toBe(0);
    const bare = followPrompts("tutorial_3");
    expect(bare.ids).toContain("dig_clay");
    expect(bare.ids).not.toContain("dig_clay_tool");
    expect(withTool.sortie.stamina).toBeGreaterThan(bare.sortie.stamina);
  });
});

describe("сито на обучающей вылазке", () => {
  it("сито есть только на уроке 3, на уроках 1 и 2 подсказки про него нет", () => {
    expect(lessonById("tutorial_1").sieve).toBeUndefined();
    expect(lessonById("tutorial_2").sieve).toBeUndefined();
    expect(lessonById("tutorial_3").sieve).toBeDefined();
    expect(followPrompts("tutorial_1").ids).not.toContain("sieve_full");
    expect(followPrompts("tutorial_2").ids).not.toContain("sieve_full");
  });

  it("урок 3: сито наполняется, пока игрок откапывает цели; Петрос зовёт просеять до «Домой» и один раз", () => {
    const run = followPrompts("tutorial_3", { slots: [TUTORIAL_TOOL] });
    expect(run.ids.filter((id) => id === "sieve_full")).toHaveLength(1);
    expect(run.ids.indexOf("sieve_full")).toBeLessThan(run.ids.indexOf("go_home"));
    expect(sieveOf(run.sortie).sifts).toBe(1);
    expect(sieveOf(run.sortie).items.length + sieveOf(run.sortie).shells).toBeGreaterThan(0);
  });

  it("первая просейка урока даёт заданную красивую добычу, не случайную, и блёстки", () => {
    const first = lessonById("tutorial_3").sieve!.first_loot!;
    for (const id of ["x1", "x2", "x3"]) {
      const roll = siftRoll(id, 0, first);
      for (const f of first) expect(roll.items.filter((i) => i.itemId === f.item).reduce((n, i) => n + i.count, 0)).toBe(f.count);
      expect(roll.items.reduce((n, i) => n + i.count, 0)).toBe(first.reduce((n, f) => n + f.count, 0));
      expect(roll.shells).toBeGreaterThan(0);
    }
    expect(siftRoll("x1", 1, first)).toEqual(siftRoll("x1", 1));
    const run = followPrompts("tutorial_3", { slots: [TUTORIAL_TOOL] });
    expect(sieveOf(run.sortie).items.map((i) => i.itemId).sort()).toEqual(first.flatMap((f) => Array(f.count).fill(f.item)).sort());
  });

  it("порция сита урока не больше целей: сито наполняется на самом коротком пути к целям", () => {
    const { lesson, layout, save, sortie } = startLesson("tutorial_3", { slots: [TUTORIAL_TOOL] });
    let s = save;
    let so = sortie;
    for (const it of layout.items.slice(0, lesson.goals.cleaned!)) {
      const cell = it.cells[0]!;
      for (let k = 0; k < 6 && sieveReady(so) < 1; k++) {
        const r = sortieDig(s, so, cell);
        if (!r.result.ok) break;
        ({ save: s, sortie: so } = r);
      }
    }
    expect(lesson.sieve!.layers_per_fill).toBeLessThanOrEqual(lesson.goals.cleaned!);
    expect(sieveReady(so)).toBeGreaterThan(0);
  });

  it("крупное сито открыто — подсказки нет; окно расчистки сито не перебивает; просеяли — подсказки про сито больше нет", () => {
    const { lesson, layout, save, sortie } = startLesson("tutorial_3");
    const full: Sortie = { ...sortie, sieve: { ground: ["sand", "sand", "clay"], sifts: 0, items: [], shells: 0 } };
    const site = Object.values(save.sites)[0]!;
    expect(tutorialPrompt(lesson, layout, site, full)?.id).toBe("sieve_full");
    expect(tutorialPrompt(lesson, layout, site, full)?.target).toEqual({ kind: "button", button: "sieve" });
    expect(tutorialPrompt(lesson, layout, site, full, { sieveOpen: true })).toBeNull();
    expect(tutorialPrompt(lesson, layout, site, full, { cleanOpen: true })?.id).not.toBe("sieve_full");
    const sifted: Sortie = { ...full, sieve: { ...full.sieve!, sifts: 1, ground: [] } };
    expect(tutorialPrompt(lesson, layout, site, sifted)?.id).not.toBe("sieve_full");
  });
});

describe("цели, «Домой» и подсказки в окне", () => {
  it("«Домой» в уроках 1 и 2 заблокирована до целей, в уроке 3 нет", () => {
    for (const [id, blocked] of [["tutorial_1", true], ["tutorial_2", true], ["tutorial_3", false]] as const) {
      const { lesson, layout, save, sortie } = startLesson(id);
      expect(isHomeBlocked(lesson, layout, Object.values(save.sites)[0]!, sortie)).toBe(blocked);
    }
  });

  it("растратил силы так, что цели не достать: «Домой» открывается, застрять нельзя", () => {
    const { lesson, layout, save, sortie } = startLesson("tutorial_2");
    expect(isHomeBlocked(lesson, layout, Object.values(save.sites)[0]!, { ...sortie, stamina: 2 })).toBe(false);
    expect(tutorialPrompt(lesson, layout, Object.values(save.sites)[0]!, { ...sortie, stamina: 0 })?.id).toBe("no_stamina");
  });

  it("унесённое при прерванном заходе засчитывается в цели", () => {
    const { lesson, layout, save } = startLesson("tutorial_3");
    const site = { ...Object.values(save.sites)[0]!, carried: { 0: 1, 1: 1, 2: 1 } };
    expect(lessonGoalsMet(lesson, layout, site, [])).toBe(true);
    expect(lessonGoalsMet(lesson, layout, { ...site, carried: { 0: 1, 1: 1 } }, [])).toBe(false);
  });

  it("в окне расчистки подсказка говорит, как убирать пыль под находкой", () => {
    const { lesson, layout, save, sortie } = startLesson("tutorial_2");
    const rope = layout.items.findIndex((it) => it.itemId === "rope_scrap");
    let state = { save, sortie };
    for (const cell of layout.items[rope]!.cells) {
      while ((Object.values(state.save.sites)[0]!.hits[cell] ?? 0) < hitsToLayer(layout, cell, 1)) {
        const r = sortieDig(state.save, state.sortie, cell);
        if (!r.result.ok) throw new Error("не копается");
        state = r;
      }
    }
    const site = Object.values(state.save.sites)[0]!;
    const lit = { ...state.sortie, found: [0] };
    const outside = tutorialPrompt(lesson, layout, site, lit);
    expect(outside).toEqual({ id: "tap_heap", target: { kind: "item", item: rope } });
    expect(tutorialPrompt(lesson, layout, site, lit, { cleanOpen: true })?.id).toBe("clean_clay");
  });
});

describe("шаги обучения и сохранение", () => {
  it("цепочка шагов: l1 -> l2 -> craft -> equip -> l3 -> gift -> done", () => {
    expect(stepAfterLesson("l1")).toBe("l2");
    expect(stepAfterLesson("l2")).toBe("craft");
    expect(stepAfterCraft("craft", TUTORIAL_RECIPE)).toBe("equip");
    expect(stepAfterCraft("craft", "crowbar")).toBe("craft");
    expect(stepAfterEquip("equip", TUTORIAL_TOOL)).toBe("l3");
    expect(stepAfterEquip("equip", null)).toBe("equip");
    expect(stepAfterLesson("l3")).toBe("gift");
    expect(stepAfterGift("gift")).toBe("done");
    expect(stepAfterLesson("done")).toBe("done");
    expect(stepAfterCraft("l2", TUTORIAL_RECIPE)).toBe("l2");
  });

  it("урок шага: на вылазочных шагах есть, на остальных нет", () => {
    expect(lessonOfStep("l1")?.id).toBe("tutorial_1");
    expect(lessonOfStep("l3")?.id).toBe("tutorial_3");
    for (const s of ["craft", "equip", "gift", "done"] as const) expect(lessonOfStep(s)).toBeNull();
  });

  it("новый игрок начинает с урока 1, сохранение без поля — обучение пройдено", () => {
    const fresh = createNewSave(T0, "UTC");
    expect(tutorialStep(fresh)).toBe("l1");
    expect(isTutorialActive(fresh)).toBe(true);
    const { tutorial: _t, ...old } = fresh;
    const migrated = migrateSave({ ...old, version: SAVE_VERSION });
    expect(tutorialStep(migrated)).toBe("done");
    expect(isTutorialActive(migrated)).toBe(false);
  });

  it("совок из рецепта обучения заточен под глину (иначе урок 3 теряет смысл)", () => {
    const withTool = followPrompts("tutorial_3", { slots: [TUTORIAL_TOOL] });
    expect(withTool.ids).toContain("dig_clay_tool");
  });
});
