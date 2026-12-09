// Tutorial sorties: steps, lesson goals and Petros hints. A hint is a function of state, not a timed script, so it restores itself from the save after a restart. The server keeps the tutorial step.

import { tutorialData, type TutorialLesson } from "./data";
import { dustGrounds, hitsToLayer, isCellActive, isDusty, isFullyUncovered, layersCleared, tileState, type SiteLayout, type SiteState } from "./digsite";
import { toolTaps } from "./gear";
import { sieveOf, sieveReady } from "./sieve";
import type { Sortie } from "./sortie";

export type TutorialStep = "l1" | "l2" | "craft" | "equip" | "l3" | "gift" | "done";

export interface TutorialState {
  step: TutorialStep;
}

export const TUTORIAL_RECIPE = "spoon_shovel";
export const TUTORIAL_TOOL = "upg_spoon_shovel";

const LESSON_OF_STEP: Partial<Record<TutorialStep, string>> = { l1: "tutorial_1", l2: "tutorial_2", l3: "tutorial_3" };

export function tutorialStep(save: { tutorial?: TutorialState }): TutorialStep {
  return save.tutorial?.step ?? "done";
}

export function isTutorialActive(save: { tutorial?: TutorialState }): boolean {
  return tutorialStep(save) !== "done";
}

export function tutorialRestrictsMap(step: TutorialStep): boolean {
  return step !== "gift" && step !== "done";
}

export function tutorialHubNode(step: TutorialStep): string | null {
  if (step === "l1" || step === "l2" || step === "l3") return "surf_line";
  return step === "craft" ? "workshop" : null;
}

export function lessonOfStep(step: TutorialStep): TutorialLesson | null {
  const id = LESSON_OF_STEP[step];
  return id ? tutorialData.lessons.find((l) => l.id === id) ?? null : null;
}

export function lessonOfEvent(eventId: string): TutorialLesson | null {
  return tutorialData.lessons.find((l) => l.event === eventId) ?? null;
}

export function stepAfterLesson(step: TutorialStep): TutorialStep {
  if (step === "l1") return "l2";
  if (step === "l2") return "craft";
  if (step === "l3") return "gift";
  return step;
}

export function stepAfterCraft(step: TutorialStep, recipeId: string): TutorialStep {
  return step === "craft" && recipeId === TUTORIAL_RECIPE ? "equip" : step;
}

export function stepAfterEquip(step: TutorialStep, toolId: string | null): TutorialStep {
  return step === "equip" && toolId === TUTORIAL_TOOL ? "l3" : step;
}

export function stepAfterGift(step: TutorialStep): TutorialStep {
  return step === "gift" ? "done" : step;
}


function isDone(site: SiteState, found: readonly number[], idx: number): boolean {
  return found.includes(idx) || (site.carried[idx] ?? 0) > 0;
}

function isNeeded(lesson: TutorialLesson, layout: SiteLayout, idx: number): boolean {
  return lesson.goals.found ? lesson.goals.found[layout.items[idx]!.itemId] !== undefined : true;
}

export function lessonGoalsMet(lesson: TutorialLesson, layout: SiteLayout, site: SiteState, found: readonly number[]): boolean {
  const pieces = new Map<string, number>();
  let cleaned = 0;
  layout.items.forEach((it, idx) => {
    if (!isDone(site, found, idx)) return;
    cleaned++;
    pieces.set(it.itemId, (pieces.get(it.itemId) ?? 0) + it.count);
  });
  if (lesson.goals.cleaned !== undefined && cleaned < lesson.goals.cleaned) return false;
  return Object.entries(lesson.goals.found ?? {}).every(([id, n]) => (pieces.get(id) ?? 0) >= n);
}

function hitsLeft(layout: SiteLayout, site: SiteState, cell: number, layer: number): number {
  return Math.max(0, hitsToLayer(layout, cell, layer) - (site.hits[cell] ?? 0));
}

export function staminaNeeded(lesson: TutorialLesson, layout: SiteLayout, site: SiteState, found: readonly number[]): number {
  let need = 0;
  layout.items.forEach((it, idx) => {
    if (!isNeeded(lesson, layout, idx) || isDone(site, found, idx)) return;
    for (const cell of it.cells) need += hitsLeft(layout, site, cell, it.layer);
  });
  return need;
}

export function isHomeBlocked(lesson: TutorialLesson, layout: SiteLayout, site: SiteState, sortie: Sortie): boolean {
  if (!lesson.block_home || lessonGoalsMet(lesson, layout, site, sortie.found)) return false;
  return sortie.stamina >= staminaNeeded(lesson, layout, site, sortie.found);
}


export type TutorialTarget =
  | { kind: "cell"; cell: number }
  | { kind: "item"; item: number }
  | { kind: "button"; button: "home" | "hint" | "sieve" }
  | { kind: "none" };

export interface TutorialPrompt {
  id: string;
  target: TutorialTarget;
}

export interface TutorialUi {
  cleanOpen?: boolean;
  sieveOpen?: boolean;
}

function prompt(id: string, target: TutorialTarget = { kind: "none" }): TutorialPrompt {
  return { id, target };
}

function nextCell(layout: SiteLayout, site: SiteState, idx: number): number | null {
  const it = layout.items[idx]!;
  const open = it.cells.filter((c) => isCellActive(layout, c) && layersCleared(layout, site, c) < it.layer);
  return open.find((c) => (site.hits[c] ?? 0) > 0) ?? open[0] ?? null;
}

export function tutorialPrompt(lesson: TutorialLesson, layout: SiteLayout, site: SiteState, sortie: Sortie, ui: TutorialUi = {}): TutorialPrompt | null {
  if (lesson.sieve) {
    if (ui.sieveOpen) return null;
    if (!ui.cleanOpen && sieveReady(sortie) > 0 && sieveOf(sortie).sifts === 0) return prompt("sieve_full", { kind: "button", button: "sieve" });
  }
  if (lessonGoalsMet(lesson, layout, site, sortie.found)) return prompt("go_home", { kind: "button", button: "home" });

  const untouched = site.hits.every((h) => h === 0);
  if (untouched && lesson.hints > 0 && sortie.hints > 0 && site.shine.length === 0) return prompt("use_hint", { kind: "button", button: "hint" });

  const idx = layout.items.findIndex((_, i) => isNeeded(lesson, layout, i) && !isDone(site, sortie.found, i));
  if (idx < 0) return null;

  if (isDusty(layout, site, idx)) {
    if (!ui.cleanOpen) return prompt("tap_heap", { kind: "item", item: idx });
    const grounds = dustGrounds(layout, idx);
    return prompt(grounds.includes("clay") ? "clean_clay" : grounds.every((g) => g === "sand") ? "clean_sand" : "clean_generic");
  }
  if (isFullyUncovered(layout, site, idx)) return null;

  const cell = nextCell(layout, site, idx);
  if (cell === null) return null;
  const target: TutorialTarget = { kind: "cell", cell };
  if (sortie.stamina <= 0) return prompt("no_stamina");
  if (untouched) return prompt(lesson.id === "tutorial_2" ? "dig_first_materials" : "dig_first", target);
  const tile = tileState(layout, site, cell);
  if (tile.hitsInLayer > 0) return prompt("dig_more", target);
  if (tile.ground === "clay") return prompt(toolTaps(sortie.gear, "clay") ? "dig_clay_tool" : "dig_clay", target);
  return prompt("dig_next", target);
}
