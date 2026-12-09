import { describe, expect, it } from "vitest";
import { eventsData, getEvent, tutorialData } from "@scrab/shared/data";
import { expeditionTravelCost } from "@scrab/shared/digsite";
import { currentEnergy, travelEnergyParams } from "@scrab/shared/energy";
import { storageCount } from "@scrab/shared/inventory";
import type { SaveData } from "@scrab/shared/save";
import { buyOffer } from "@scrab/shared/shop";
import { applySortieAction, siteLayout, type Sortie, type SortieAction } from "@scrab/shared/sortie";
import { isHomeBlocked, lessonGoalsMet, lessonOfStep, tutorialPrompt, tutorialStep, TUTORIAL_TOOL } from "@scrab/shared/tutorial";
import { buyShopOffer, craftItem, equipGear, finishSortie, newPlayer, startSortie, type Result } from "./commands";
import { pickEventForZone } from "./events";
import { graduate, T0 } from "./testing";
import { catchUp } from "./world";

const ZONE = "surf_line";

function zoneSite(save: SaveData) {
  return Object.values(save.sites).find((s) => s.zoneId === ZONE);
}

function accept<T extends object>(before: SaveData, r: Result<T>): { save: SaveData } & T {
  if (!r.ok) throw new Error(`отказ: ${r.error}`);
  const save = tutorialStep(r.save) === tutorialStep(before) ? r.save : catchUp(r.save, T0);
  return { ...r, save };
}

function start(save: SaveData, id: string) {
  const r = startSortie(save, zoneSite(save)?.id ?? "none", T0, id);
  if (!r.ok) throw new Error(`вылазка не началась: ${r.error}`);
  return r;
}

function followPrompts(start0: SaveData, until: (save: SaveData, sortie: Sortie) => boolean = () => false) {
  let save = start0;
  let sortie = start0.sortie!;
  const actions: SortieAction[] = [];
  const lesson = tutorialData.lessons.find((l) => l.event === save.sites[sortie.siteId]!.eventId)!;
  const layout = siteLayout(save.sites[sortie.siteId]!);
  for (let i = 0; i < 400 && !until(save, sortie); i++) {
    const p = tutorialPrompt(lesson, layout, save.sites[sortie.siteId]!, sortie);
    if (!p) break;
    const action: SortieAction | null =
      p.target.kind === "cell" ? { t: "dig", cell: p.target.cell }
      : p.target.kind === "item" ? { t: "clean", item: p.target.item, progress: 100 }
      : p.target.kind === "button" && p.target.button === "hint" ? { t: "hint" }
      : p.target.kind === "button" && p.target.button === "sieve" ? { t: "sift" }
      : null;
    if (!action) break;
    const step = applySortieAction(save, sortie, action);
    if (!step.result.ok) throw new Error(`действие отклонено: ${JSON.stringify(action)}`);
    ({ save, sortie } = step);
    actions.push(action);
  }
  return { save, sortie, actions, lesson, layout };
}

function playLesson(save: SaveData, id: string) {
  const s = start(save, id);
  const played = followPrompts(s.save);
  const done = accept(s.save, finishSortie(s.save, id, played.actions));
  return { before: s.save, played, done };
}

describe("обучающие вылазки: мир", () => {
  it("новый игрок: единственное место на Кромке прибоя это урок 1, других мест нет", () => {
    const save = newPlayer(T0, "UTC");
    expect(tutorialStep(save)).toBe("l1");
    expect(Object.values(save.sites).map((s) => s.zoneId)).toEqual([ZONE]);
    expect(zoneSite(save)!.eventId).toBe("tutorial_1");
  });

  it("планировщик обычных событий обучающих не выдаёт", () => {
    for (const zone of eventsData.locations.map((l) => l.id)) {
      for (let s = 0; s < 300; s++) {
        const ev = pickEventForZone(zone, s % 2 === 0, () => true, `seed${s}`);
        expect(ev?.scripted ?? false).toBe(false);
      }
    }
  });

  it("игрок без шага обучения (старый) получает обычные места и не видит обучение", () => {
    const old = graduate(newPlayer(T0, "UTC"));
    expect(tutorialStep(old)).toBe("done");
    expect(Object.values(old.sites).every((s) => !getEvent(s.eventId).scripted)).toBe(true);
    expect(Object.keys(old.sites).length).toBeGreaterThan(0);
  });

  it("три обучающие вылазки стоят ровно столько энергии, сколько возвращает подарок", () => {
    const cost = tutorialData.lessons.length * expeditionTravelCost();
    expect(cost).toBe(3);
  });
});

describe("обучающие вылазки: старт", () => {
  it("урок 1: силы и глазики из урока, энергия списывается как за малую вылазку", () => {
    const save = newPlayer(T0, "UTC");
    const r = start(save, "a1");
    expect(r.sortie.stamina).toBe(getEvent("tutorial_1").stamina);
    expect(r.sortie.hints).toBe(0);
    const p = travelEnergyParams({});
    expect(currentEnergy(r.save.travelEnergy, p, T0)).toBe(p.max - 1);
  });

  it("на шагах мастерской и экипировки вылазок нет", () => {
    const save = { ...newPlayer(T0, "UTC"), tutorial: { step: "craft" as const } };
    const caught = catchUp(save, T0);
    expect(caught.sites).toEqual({});
    expect(startSortie(caught, zoneSite(caught)?.id ?? "none", T0, "x")).toEqual({ ok: false, error: "no_site" });
  });
});

describe("обучающие вылазки: прохождение от начала до подарка", () => {
  it("уроки 1, 2, мастерская, экипировка, урок 3, подарок", () => {
    let save = newPlayer(T0, "UTC");

    const l1 = playLesson(save, "s1");
    expect(l1.played.sortie.stamina).toBeGreaterThan(0);
    save = l1.done.save;
    expect(tutorialStep(save)).toBe("l2");
    expect(save.currencies.shells).toBe(tutorialData.lessons[0]!.reward.shells);
    expect(zoneSite(save)!.eventId).toBe("tutorial_2");
    expect(save.sortie).toBeNull();

    const l2 = playLesson(save, "s2");
    save = l2.done.save;
    expect(tutorialStep(save)).toBe("craft");
    expect(save.sites).toEqual({});
    expect(storageCount(save.storage, "spoon")).toBeGreaterThanOrEqual(1);
    expect(storageCount(save.storage, "rope_scrap")).toBeGreaterThanOrEqual(1);

    const other = craftItem(save, T0, "crowbar", 1);
    expect(other.ok ? tutorialStep(other.save) : "craft").toBe("craft");
    save = accept(save, craftItem(save, T0, "spoon_shovel", 1)).save;
    expect(tutorialStep(save)).toBe("equip");
    expect(storageCount(save.storage, TUTORIAL_TOOL)).toBe(1);

    save = accept(save, equipGear(save, 0, TUTORIAL_TOOL)).save;
    expect(tutorialStep(save)).toBe("l3");
    expect(zoneSite(save)!.eventId).toBe("tutorial_3");

    const s3 = start(save, "s3");
    expect(s3.sortie.hints).toBe(1);
    expect(s3.sortie.gear.slots[0]).toBe(TUTORIAL_TOOL);
    const played3 = followPrompts(s3.save);
    save = accept(s3.save, finishSortie(s3.save, "s3", played3.actions)).save;
    expect(tutorialStep(save)).toBe("gift");
    expect(Object.values(save.sites).every((s) => !getEvent(s.eventId).scripted)).toBe(true);
    expect(Object.keys(save.sites).length).toBeGreaterThan(0);

    const p = travelEnergyParams({});
    expect(currentEnergy(save.travelEnergy, p, T0)).toBe(p.max - 3);
    save = accept(save, buyShopOffer(save, T0, "tutorial_gift")).save;
    expect(tutorialStep(save)).toBe("done");
    expect(currentEnergy(save.travelEnergy, p, T0)).toBe(p.max);
    expect(buyShopOffer(save, T0, "tutorial_gift")).toEqual({ ok: false, error: "shop_limit" });
  });

  it("подарок раньше времени взять нельзя", () => {
    const save = newPlayer(T0, "UTC");
    expect(buyShopOffer(save, T0, "tutorial_gift")).toEqual({ ok: false, error: "shop_limit" });
    expect(buyOffer(graduate(save), "tutorial_gift", T0)).toEqual({ ok: false, error: "shop_limit" });
  });
});

describe("обучающие вылазки: честность и страховки", () => {
  it("«Домой» без целей (пустой или подделанный журнал) урок не засчитывает", () => {
    const save = newPlayer(T0, "UTC");
    const s = start(save, "f1");
    const done = accept(s.save, finishSortie(s.save, "f1", []));
    expect(tutorialStep(done.save)).toBe("l1");
    expect(done.save.currencies.shells).toBe(0);
    expect(zoneSite(done.save)!.eventId).toBe("tutorial_1");
  });

  it("клиентская блокировка «Домой» и серверная проверка опираются на одни и те же цели", () => {
    const s = start(newPlayer(T0, "UTC"), "f2");
    const lesson = lessonOfStep("l1")!;
    const layout = siteLayout(zoneSite(s.save)!);
    expect(isHomeBlocked(lesson, layout, zoneSite(s.save)!, s.sortie)).toBe(true);
    const played = followPrompts(s.save);
    expect(lessonGoalsMet(lesson, layout, zoneSite(played.save)!, played.sortie.found)).toBe(true);
    expect(isHomeBlocked(lesson, layout, zoneSite(played.save)!, played.sortie)).toBe(false);
  });

  it("недопройденный урок 3: унесённое остаётся засчитанным, второй заход его заканчивает", () => {
    const save = catchUp({ ...newPlayer(T0, "UTC"), tutorial: { step: "l3" as const }, gear: { slots: [TUTORIAL_TOOL] } }, T0);
    expect(zoneSite(save)!.eventId).toBe("tutorial_3");

    const first = start(save, "p1");
    const half = followPrompts(first.save, (_s, sortie) => sortie.found.length >= 2);
    expect(half.sortie.found.length).toBe(2);
    const afterFirst = accept(first.save, finishSortie(first.save, "p1", half.actions)).save;
    expect(tutorialStep(afterFirst)).toBe("l3");
    expect(zoneSite(afterFirst)!.eventId).toBe("tutorial_3");
    expect(Object.keys(zoneSite(afterFirst)!.carried).length).toBe(2);

    const second = start(afterFirst, "p2");
    const rest = followPrompts(second.save);
    const afterSecond = accept(second.save, finishSortie(second.save, "p2", rest.actions)).save;
    expect(tutorialStep(afterSecond)).toBe("gift");
  });

  it("урок 3: вылазка выдаётся с меньшей порцией сита, и просейка по подсказке проходит на сервере", () => {
    const save = catchUp({ ...newPlayer(T0, "UTC"), tutorial: { step: "l3" as const }, gear: { slots: [TUTORIAL_TOOL] } }, T0);
    const s = start(save, "sv3");
    expect(s.sortie.sieveFill).toBe(tutorialData.lessons.find((l) => l.id === "tutorial_3")!.sieve!.layers_per_fill);
    const played = followPrompts(s.save);
    expect(played.actions.filter((a) => a.t === "sift")).toHaveLength(1);
    expect(s.sortie.sieveFirst).toEqual(tutorialData.lessons.find((l) => l.id === "tutorial_3")!.sieve!.first_loot);
    const loot = storageCount(accept(s.save, finishSortie(s.save, "sv3", played.actions)).save.storage, "sea_glass");
    expect(loot).toBeGreaterThanOrEqual(2);
    const done = accept(s.save, finishSortie(s.save, "sv3", played.actions));
    expect(tutorialStep(done.save)).toBe("gift");
    expect(start(newPlayer(T0, "UTC"), "sv1").sortie.sieveFill).toBeUndefined();
  });

  it("после уроков забытое обучающее место заменяется обычным", () => {
    const save = catchUp({ ...newPlayer(T0, "UTC"), tutorial: { step: "l3" as const } }, T0);
    const lingering = { ...save, tutorial: { step: "gift" as const } };
    const caught = catchUp(lingering, T0);
    expect(getEvent(zoneSite(caught)!.eventId).scripted ?? false).toBe(false);
  });
});
