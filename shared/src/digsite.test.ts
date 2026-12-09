import { describe, expect, it } from "vitest";
import { eventsData, getEvent, getItem } from "./data";
import {
  applyHint, BASE_GROUND, LAYOUT_GEN, CLEAN_DONE, cleanItem, cleanProgress, cleanThreshold, createSiteState, digCell, expeditionStamina, expeditionTravelCost,
  generateLayout, groundDef, hintCandidates, hitsToLayer, isClean, isDusty, isFullyUncovered, isPartlyDug, isRevealed, isShining,
  isSiteActive, isSiteDepleted, isSiteExhausted, findsLeft, findsProgressPercent, dustGround, dustGrounds, layersCleared, layersLeft, markCarried, remainingCount, siteCells, siteShape, shapeOk, tileState, type SiteLayout, type SiteState,
  isCellActive, difficultyDef, difficultyWeights, fixedDifficulty, rollDifficulty, siteLayers,
} from "./digsite";
import { createRng } from "./rng";
import { parseShape } from "./grid-pack";
import { HOUR } from "./clock";
import { siteLayout } from "./sortie";

const T0 = 1_000_000;

it("стопки сохранённых мест до версии 9 не меняются, новые кучки одиночные", () => {
  for (const gen of [1, 7, 8, LAYOUT_GEN]) {
    const caps = Array.from({ length: 10 }, (_, n) => generateLayout("cleanup_day", `single-finds-${n}`, gen))
      .flatMap((layout) => layout.items.filter((it) => it.itemId === "bottle_cap"));
    expect(caps.length).toBeGreaterThan(0);
    for (const cap of caps) {
      if (gen < 9) expect(cap.count).toBeGreaterThanOrEqual(5);
      else expect(cap.count).toBe(1);
    }
  }
});

function digTo(layout: SiteLayout, site: SiteState, cells: number[], layer: number): SiteState {
  return { ...site, hits: site.hits.map((v, i) => (cells.includes(i) ? hitsToLayer(layout, i, layer) : v)) };
}

function layoutWithBigItem(): { layout: SiteLayout; seed: string; idx: number } {
  for (let s = 0; ; s++) {
    const seed = `big${s}`;
    const layout = generateLayout("storm", seed);
    const idx = layout.items.findIndex((i) => i.cells.length >= 3);
    if (idx >= 0) return { layout, seed, idx };
  }
}

describe("сложность места (GDD 5.1.1)", () => {
  it("до 15-го уровня только простые места, с 15-го средние, с 30-го трудные", () => {
    const at = (level: number) => new Set(difficultyWeights(level).map(([id]) => id));
    expect([...at(1)]).toEqual(["easy"]);
    expect([...at(14)]).toEqual(["easy"]);
    expect(at(15).has("medium")).toBe(true);
    expect(at(29).has("hard")).toBe(false);
    expect(at(30).has("hard")).toBe(true);
    expect(at(50).has("easy")).toBe(true);
    const rolled = new Set(Array.from({ length: 200 }, (_, i) => rollDifficulty("storm", 30, createRng(`d${i}`))));
    expect(rolled).toEqual(new Set(["easy", "medium", "hard"]));
  });

  it("служебное и обучающее событие держат свою сложность", () => {
    expect(fixedDifficulty(getEvent("dev_all_grounds"))).toBe("hard");
    expect(fixedDifficulty(getEvent("tutorial_1"))).toBe("easy");
    expect(fixedDifficulty(getEvent("storm"))).toBeNull();
    expect(rollDifficulty("tutorial_1", 40, createRng("t"))).toBe("easy");
  });

  it("слои, клетки, пятна пород и находки места берутся от сложности", () => {
    for (const d of ["easy", "medium", "hard"] as const) {
      const def = difficultyDef(d);
      for (let s = 0; s < 5; s++) {
        const l = generateLayout("storm", `diff${s}`, LAYOUT_GEN, d);
        expect(l.layers).toBe(def.layers);
        expect(l.active!.reduce((n, v) => n + v, 0)).toBe(siteCells(getEvent("storm"), d));
        expect(l.items.length).toBeGreaterThanOrEqual(Math.round(getEvent("storm").items_per_site[0] * def.items_mult));
        expect(l.cells.every((c) => c.ground.length === def.layers)).toBe(true);
        expect(l.items.every((it) => it.layer >= 1 && it.layer <= def.layers)).toBe(true);
      }
    }
    expect(generateLayout("storm", "same8", LAYOUT_GEN, "medium")).toEqual(generateLayout("storm", "same8", LAYOUT_GEN, "medium"));
    expect(generateLayout("storm", "same8", LAYOUT_GEN, "hard").layers).not.toBe(generateLayout("storm", "same8", LAYOUT_GEN, "easy").layers);
  });

  it("старые места (раскладка до 8) живут со слоями, которые тогда задавало событие", () => {
    expect(generateLayout("supermoon", "old", 7).layers).toBe(3);
    expect(generateLayout("fishermen", "old", 7).layers).toBe(2);
    expect(generateLayout("high_tide", "old", 7).layers).toBe(1);
    expect(siteLayers({ eventId: "supermoon", gen: 7 })).toBe(3);
    expect(siteLayers({ eventId: "supermoon", gen: 8, difficulty: "easy" })).toBe(1);
  });

  it("новое место помнит сложность и точку маркера, id различает места одного мгновения", () => {
    const a = createSiteState("storm", "surf_line", "x", T0, { difficulty: "medium", spot: 2, lifetime: 0.5 });
    const b = createSiteState("storm", "surf_line", "y", T0, { difficulty: "easy", spot: 0 });
    expect(a.difficulty).toBe("medium");
    expect(a.spot).toBe(2);
    expect(a.id).not.toBe(b.id);
    expect(a.expiresAt - T0).toBe(Math.round(getEvent("storm").duration_hours * HOUR * 0.5));
    expect(a.hits).toHaveLength(generateLayout("storm", "x", LAYOUT_GEN, "medium").w * generateLayout("storm", "x", LAYOUT_GEN, "medium").h);
  });
});

describe("экспедиции", () => {
  it("любой заход стоит одну энергию путешествий", () => {
    expect(expeditionTravelCost()).toBe(1);
    expect(eventsData.travel_cost).toBe(1);
  });

  it("сил на заход одинаково на месте любого размера: база плюс снаряжение", () => {
    expect(expeditionStamina("sandcastle", 10)).toBe(10);
    expect(expeditionStamina("high_tide", 10)).toBe(10);
    expect(expeditionStamina("storm", 10, 3)).toBe(13);
  });

  it("размер поля в клетках берётся из размера или override, глубокое место меньше", () => {
    expect(siteCells(getEvent("storm"))).toBe(154);
    expect(siteCells(getEvent("message_in_bottle"))).toBe(18);
    expect(siteCells(getEvent("storm"), "medium")).toBe(Math.round(154 * eventsData.difficulties.medium.cells_mult));
    expect(siteCells(getEvent("storm"), "hard")).toBe(Math.round(154 * eventsData.difficulties.hard.cells_mult));
    expect(siteCells(getEvent("message_in_bottle"), "hard")).toBe(18);
    expect(siteCells(getEvent("sandcastle"), "hard")).toBeGreaterThanOrEqual(20);
  });

  const fieldHits = (id: string, d: "easy" | "medium" | "hard") => {
    let sum = 0;
    for (let s = 0; s < 8; s++) {
      const l = generateLayout(id, `hits${s}`, LAYOUT_GEN, d);
      for (let c = 0; c < l.w * l.h; c++) if (isCellActive(l, c)) sum += hitsToLayer(l, c, l.layers);
    }
    return sum / 8;
  };
  const mini = (id: string) => (getEvent(id).cells_override ?? 99) < 20;

  it("обычное место не выкапывается за один заход при базовых силах", () => {
    const base = expeditionStamina("storm");
    for (const ev of eventsData.events.filter((e) => !e.dev && !e.scripted && !mini(e.id))) {
      for (const d of ev.difficulty ? [ev.difficulty] : (["easy", "medium", "hard"] as const)) expect(fieldHits(ev.id, d), `${ev.id} ${d}`).toBeGreaterThan(base);
    }
  });

  it("мини-место выкапывается ровно за один заход: ударов на всё поле почти столько, сколько сил", () => {
    const base = expeditionStamina("storm");
    const minis = eventsData.events.filter((e) => !e.dev && !e.scripted && mini(e.id));
    expect(minis.length).toBeGreaterThan(0);
    for (const ev of minis) {
      const hits = fieldHits(ev.id, "easy");
      expect(hits, ev.id).toBeGreaterThan(base * 0.8);
      expect(hits, ev.id).toBeLessThanOrEqual(base);
    }
  });

  it("поля мини-мест раскладки до 11 заморожены: старые места не поехали", () => {
    const cells = (l: SiteLayout) => l.active!.reduce((a, v) => a + v, 0);
    expect(cells(generateLayout("message_in_bottle", "old", 10))).toBe(12);
    expect(cells(generateLayout("cleanup_day", "old", 10))).toBe(16);
    expect(cells(generateLayout("message_in_bottle", "new", LAYOUT_GEN))).toBe(18);
  });
});

describe("генерация пород v2: крупные пятна", () => {
  const blobs = (l: ReturnType<typeof generateLayout>, layer: number) => {
    const seen = new Set<number>();
    const sizes: number[] = [];
    for (let c = 0; c < l.w * l.h; c++) {
      const g = l.cells[c]!.ground[layer]!;
      if (g === BASE_GROUND || seen.has(c)) continue;
      let size = 0;
      const stack = [c];
      seen.add(c);
      while (stack.length) {
        const cur = stack.pop()!;
        size++;
        const x = cur % l.w;
        const near = [x > 0 ? cur - 1 : -1, x < l.w - 1 ? cur + 1 : -1, cur - l.w, cur + l.w];
        for (const n of near) {
          if (n < 0 || n >= l.w * l.h || seen.has(n) || l.cells[n]!.ground[layer] !== g) continue;
          seen.add(n);
          stack.push(n);
        }
      }
      sizes.push(size);
    }
    return sizes;
  };

  it("новые места создаются с текущей версией генератора, без версии место считается старым", () => {
    expect(createSiteState("storm", "surf_line", "g", T0).gen).toBe(LAYOUT_GEN);
    expect(generateLayout("storm", "abc")).toEqual(generateLayout("storm", "abc", 1));
    expect(generateLayout("storm", "abc", 2)).not.toEqual(generateLayout("storm", "abc", 1));
    expect(generateLayout("storm", "abc", 2)).toEqual(generateLayout("storm", "abc", 2));
  });

  it("породы лежат крупными пятнами: одиночных клеток нет, пятен немного", () => {
    for (const ev of eventsData.events) {
      if (Object.keys(ev.ground).length === 0) continue;
      for (let s = 0; s < 10; s++) {
        const l = generateLayout(ev.id, `seed${s}`, 2);
        for (let layer = 0; layer < l.layers; layer++) {
          const sizes = blobs(l, layer);
          expect(sizes.every((n) => n >= 2), `${ev.id} seed${s}: ${sizes}`).toBe(true);
          expect(sizes.length, `${ev.id} seed${s}`).toBeLessThanOrEqual(Math.ceil((l.w * l.h) / 100 * 4) + 1);
        }
      }
    }
  });
});

describe("генерация места", () => {
  it("детерминирована по seed", () => {
    expect(generateLayout("storm", "abc")).toEqual(generateLayout("storm", "abc"));
    expect(generateLayout("storm", "abc")).not.toEqual(generateLayout("storm", "abd"));
  });

  it("предметы лежат своей фигурой, не пересекаются и лежат в пределах слоёв для всех событий", () => {
    for (const ev of eventsData.events) {
      for (let s = 0; s < 20; s++) {
        const l = generateLayout(ev.id, `seed${s}`, LAYOUT_GEN);
        const { w, h } = l;
        const d = difficultyDef(fixedDifficulty(ev) ?? "easy");
        expect(l.cells).toHaveLength(w * h);
        expect(l.layers).toBe(siteLayers({ eventId: ev.id, gen: LAYOUT_GEN }));
        if (!ev.dev) expect(l.items.length).toBeGreaterThanOrEqual(Math.round(ev.items_per_site[0] * (ev.scripted ? 1 : d.items_mult)));
        expect(l.items.length).toBeLessThanOrEqual(Math.round(ev.items_per_site[1] * (ev.scripted ? 1 : d.items_mult)));
        const all = l.items.flatMap((i) => i.cells);
        expect(new Set(all).size).toBe(all.length);
        const allowed = new Set([...ev.loot.map((x) => x.item), ...(ev.guaranteed ?? [])]);
        l.items.forEach((it, idx) => {
          expect(it.count, `${ev.id}: одна кучка — один предмет`).toBe(1);
          expect(allowed.has(it.itemId), `${ev.id}: ${it.itemId}`).toBe(true);
          expect(it.cells).toHaveLength(parseShape(getItem(it.itemId).shape).length);
          expect(it.layer).toBeGreaterThanOrEqual(1);
          expect(it.layer).toBeLessThanOrEqual(l.layers);
          for (const c of it.cells) {
            expect(c).toBeGreaterThanOrEqual(0);
            expect(c).toBeLessThan(w * h);
            expect(l.itemAt[c]).toBe(idx);
          }
        });
      }
    }
  });

  it("в клетках только песок и породы события, во всех слоях", () => {
    for (const ev of eventsData.events) {
      const allowed = new Set([BASE_GROUND, ...Object.keys(ev.ground)]);
      for (let s = 0; s < 10; s++) {
        for (const cell of generateLayout(ev.id, `g${s}`).cells) {
          expect(cell.ground).toHaveLength(siteLayers({ eventId: ev.id }));
          for (const g of cell.ground) expect(allowed.has(g), `${ev.id}: ${g}`).toBe(true);
        }
      }
    }
  });

  it("породы лежат пятнами, и глубже их больше", () => {
    const hard = [0, 0, 0];
    let patchy = 0;
    for (let s = 0; s < 40; s++) {
      const l = generateLayout("archaeologists", `p${s}`);
      for (let layer = 0; layer < 3; layer++) hard[layer]! += l.cells.filter((c) => c.ground[layer] !== BASE_GROUND).length;
      const top = l.cells.map((c) => c.ground[0] !== BASE_GROUND);
      const lonely = top.filter((v, i) => v && ![i - 1, i + 1, i - l.w, i + l.w].some((n) => top[n] && Math.abs((n % l.w) - (i % l.w)) <= 1)).length;
      if (lonely <= top.filter(Boolean).length * 0.2) patchy++;
    }
    expect(patchy).toBeGreaterThan(30);
    expect(hard[1]!).toBeGreaterThan(hard[0]!);
    expect(hard[2]!).toBeGreaterThan(hard[1]!);
  });

  it("гарантированные предметы всегда есть", () => {
    for (let s = 0; s < 20; s++) {
      expect(generateLayout("message_in_bottle", `g${s}`).items.some((i) => i.itemId === "message_bottle")).toBe(true);
    }
  });
});

describe("копание", () => {
  it("слой пробивается за столько ударов, какова твёрдость породы", () => {
    let seed = "";
    let l = generateLayout("archaeologists", "h0");
    for (let s = 0; !l.cells.some((c) => groundDef(c.ground[0]!).hardness >= 3); s++) l = generateLayout("archaeologists", (seed = `h${s}`));
    const cell = l.cells.findIndex((c) => groundDef(c.ground[0]!).hardness >= 3);
    const hardness = groundDef(l.cells[cell]!.ground[0]!).hardness;
    let site = createSiteState("archaeologists", "dunes", seed || "h0", T0);
    for (let n = 1; n <= hardness; n++) {
      const r = digCell(l, site, cell, 99, l.itemAt[cell]! >= 0 ? [l.itemAt[cell]!] : []);
      if (!r.ok) throw new Error(r.reason);
      expect(r.cost).toBe(1);
      expect(r.brokeLayer).toBe(n === hardness);
      site = r.site;
      expect(tileState(l, site, cell).hitsInLayer).toBe(n === hardness ? 0 : n);
    }
    expect(layersCleared(l, site, cell)).toBe(1);
  });

  it("предмет откапывается, только когда пробиты все его клетки, и остаётся в пыли", () => {
    const { layout, seed, idx } = layoutWithBigItem();
    const item = layout.items[idx]!;
    let site = createSiteState("storm", "surf_line", seed, T0);
    const uncoveredAt: number[] = [];
    item.cells.forEach((cell, n) => {
      for (let d = 0; d < hitsToLayer(layout, cell, item.layer); d++) {
        const r = digCell(layout, site, cell, 99);
        if (!r.ok) throw new Error(r.reason);
        if (r.uncovered.includes(idx)) uncoveredAt.push(n);
        site = r.site;
      }
      if (n < item.cells.length - 1) {
        expect(isFullyUncovered(layout, site, idx)).toBe(false);
        expect(isPartlyDug(layout, site, idx)).toBe(true);
      }
    });
    expect(uncoveredAt).toEqual([item.cells.length - 1]);
    expect(isFullyUncovered(layout, site, idx)).toBe(true);
    expect(isPartlyDug(layout, site, idx)).toBe(false);
    expect(isDusty(layout, site, idx)).toBe(true);
    expect(isRevealed(layout, site, idx)).toBe(false);
  });

  it("расчистка идёт по процентам, бесплатна, и только 100% открывает находку", () => {
    const { layout, seed, idx } = layoutWithBigItem();
    const item = layout.items[idx]!;
    let site = digTo(layout, createSiteState("storm", "surf_line", seed, T0), item.cells, item.layer);
    expect(cleanProgress(site, idx)).toBe(0);
    for (const percent of [30, 60, 99]) {
      const r = cleanItem(layout, site, idx, percent);
      if (!r.ok) throw new Error(r.reason);
      expect(r.done).toBe(false);
      site = r.site;
      expect(isDusty(layout, site, idx)).toBe(true);
      expect(isRevealed(layout, site, idx)).toBe(false);
    }
    const last = cleanItem(layout, site, idx, CLEAN_DONE);
    if (!last.ok) throw new Error(last.reason);
    expect(last.done).toBe(true);
    site = last.site;
    expect(isClean(layout, site, idx)).toBe(true);
    expect(isDusty(layout, site, idx)).toBe(false);
    expect(isRevealed(layout, site, idx)).toBe(true);
    expect(cleanItem(layout, site, idx, CLEAN_DONE)).toEqual({ ok: false, reason: "not_dusty" });
  });

  it("прогресс расчистки не откатывается назад и не выходит за 100%", () => {
    const { layout, seed, idx } = layoutWithBigItem();
    const item = layout.items[idx]!;
    let site = digTo(layout, createSiteState("storm", "surf_line", seed, T0), item.cells, item.layer);
    const first = cleanItem(layout, site, idx, 50);
    if (!first.ok) throw new Error(first.reason);
    site = first.site;
    for (const bad of [50, 10, 0, -5, 101, 50.5, NaN]) {
      expect(cleanItem(layout, site, idx, bad), String(bad)).toEqual({ ok: false, reason: "no_progress" });
    }
  });

  it("прогресс места считается по находкам, а не по пробитым слоям", () => {
    const layout = generateLayout("high_tide", "progress-test");
    const total = layout.items.length;
    expect(total).toBeGreaterThan(1);
    let site = createSiteState("high_tide", "surf_line", "progress-test", T0);
    expect(findsLeft(layout, site)).toBe(total);
    expect(findsProgressPercent(layout, site)).toBe(0);
    site = digTo(layout, site, layout.cells.map((_, c) => c), layout.layers);
    expect(isSiteExhausted(layout, site)).toBe(true);
    expect(findsProgressPercent(layout, site)).toBe(0);
    expect(isSiteDepleted(layout, site)).toBe(false);
    expect(findsLeft(layout, site, [0])).toBe(total - 1);
    expect(findsProgressPercent(layout, site, [0])).toBe(Math.floor((1 / total) * 100));
    site = markCarried(site, { 0: layout.items[0]!.count });
    expect(findsLeft(layout, site)).toBe(total - 1);
    expect(findsLeft(layout, site, [0])).toBe(total - 1);
    const all = Object.fromEntries(layout.items.map((it, idx) => [idx, it.count]));
    site = markCarried(site, { ...all, 0: 0 });
    expect(findsLeft(layout, site)).toBe(0);
    expect(findsProgressPercent(layout, site)).toBe(100);
    expect(isSiteDepleted(layout, site)).toBe(true);
  });

  it("место пустеет, когда унесены все находки, даже если слои не пробиты", () => {
    const layout = generateLayout("high_tide", "depleted-test");
    let site = createSiteState("high_tide", "surf_line", "depleted-test", T0);
    site = markCarried(site, Object.fromEntries(layout.items.map((it, idx) => [idx, it.count])));
    expect(isSiteExhausted(layout, site)).toBe(false);
    expect(isSiteDepleted(layout, site)).toBe(true);
  });

  it("для сыпучего покрытия достаточно убрать 90% площади", () => {
    expect(cleanThreshold()).toBe(0.9);
  });

  it("расчищать можно только откопанный целиком предмет", () => {
    const { layout, seed, idx } = layoutWithBigItem();
    const site = createSiteState("storm", "surf_line", seed, T0);
    expect(cleanItem(layout, site, idx, 50)).toEqual({ ok: false, reason: "not_dusty" });
    expect(cleanItem(layout, site, -1, 50)).toEqual({ ok: false, reason: "not_dusty" });
    expect(cleanItem(layout, site, 9999, 50)).toEqual({ ok: false, reason: "not_dusty" });
  });

  it("под откопанным куском нельзя копать, пока предмет не подобран", () => {
    let found: { seed: string; idx: number } | null = null;
    for (let s = 0; !found; s++) {
      const idx = generateLayout("supermoon", `deep${s}`).items.findIndex((it) => it.layer < 2);
      if (idx >= 0) found = { seed: `deep${s}`, idx };
    }
    const { seed, idx } = found;
    const layout = generateLayout("supermoon", seed);
    const item = layout.items[idx]!;
    const cell = item.cells[0]!;
    const site = digTo(layout, createSiteState("supermoon", "tide_pools", seed, T0), [cell], item.layer);
    expect(layersLeft(layout, site, cell)).toBeGreaterThan(0);
    expect(digCell(layout, site, cell, 99)).toEqual({ ok: false, reason: "item" });
    expect(digCell(layout, site, cell, 99, [idx]).ok).toBe(true);
  });

  it("клетку не копать глубже дна, без сил не копать", () => {
    const layout = generateLayout("high_tide", "dig-test");
    const cell = layout.itemAt.findIndex((i) => i < 0);
    const site = createSiteState("high_tide", "surf_line", "dig-test", T0);
    expect(digCell(layout, site, cell, 0)).toEqual({ ok: false, reason: "no_stamina" });
    const bottom = digTo(layout, site, [cell], layout.layers);
    expect(layersLeft(layout, bottom, cell)).toBe(0);
    expect(tileState(layout, bottom, cell).ground).toBeNull();
    expect(digCell(layout, bottom, cell, 99)).toEqual({ ok: false, reason: "empty" });
  });

  it("унесённое больше не видно", () => {
    const layout = generateLayout("high_tide", "dig-test");
    const it = layout.items[0]!;
    let site = digTo(layout, createSiteState("high_tide", "surf_line", "dig-test", T0), it.cells, it.layer);
    site = { ...site, clean: { 0: CLEAN_DONE } };
    expect(isRevealed(layout, site, 0)).toBe(true);
    site = markCarried(site, { 0: it.count });
    expect(remainingCount(site, layout, 0)).toBe(0);
    expect(isRevealed(layout, site, 0)).toBe(false);
  });

  it("место исчезает по таймеру события", () => {
    const site = createSiteState("high_tide", "surf_line", "x", T0);
    expect(isSiteActive(site, T0 + 3 * HOUR - 1)).toBe(true);
    expect(isSiteActive(site, T0 + 3 * HOUR)).toBe(false);
  });
});

describe("пыль по породам", () => {
  it("пыль берётся от породы, что лежала прямо над предметом", () => {
    const layout = generateLayout("shipwreck_debris", "dust1");
    expect(layout.layers).toBeGreaterThan(1);
    layout.items.forEach((it, idx) => {
      for (const c of it.cells) expect(dustGround(layout, idx, c)).toBe(layout.cells[c]!.ground[it.layer - 1]);
      const kinds = dustGrounds(layout, idx);
      expect(new Set(kinds).size).toBe(kinds.length);
      for (const k of kinds) expect(eventsData.ground[k]).toBeDefined();
    });
  });

  it("у каждой породы есть способ уборки, вид пыли и подсказка", () => {
    for (const [id, g] of Object.entries(eventsData.ground)) {
      expect(eventsData.clean.styles[g.clean_style], id).toBeDefined();
      expect(g.clean_hint.trim(), id).not.toBe("");
    }
  });

  it("место исчерпано, когда пробиты все слои во всех клетках", () => {
    const layout = generateLayout("storm", "dust2");
    let site = createSiteState("storm", "surf_line", "dust2", T0);
    expect(isSiteExhausted(layout, site)).toBe(false);
    site = digTo(layout, site, Array.from({ length: layout.w * layout.h }, (_, i) => i), layout.layers);
    expect(isSiteExhausted(layout, site)).toBe(true);
    site = { ...site, hits: site.hits.map((v, i) => (i === 0 ? 0 : v)) };
    expect(isSiteExhausted(layout, site)).toBe(false);
  });
});

describe("подсказки-глазики", () => {
  it("без глазиков подсказка не срабатывает", () => {
    const layout = generateLayout("storm", "h");
    expect(applyHint(layout, createSiteState("storm", "surf_line", "h", T0), 0)).toEqual({ ok: false, reason: "no_hints" });
  });

  it("блестит ровно одна клетка предмета, повторно на него подсказка не срабатывает", () => {
    const layout = generateLayout("storm", "h");
    let site = createSiteState("storm", "surf_line", "h", T0);
    const shined: number[] = [];
    for (let n = 0; n < layout.items.length; n++) {
      const r = applyHint(layout, site, 1);
      if (!r.ok) throw new Error(r.reason);
      site = r.site;
      const idx = layout.itemAt[r.cell]!;
      expect(shined).not.toContain(idx);
      shined.push(idx);
      expect(isShining(layout, site, r.cell)).toBe(true);
    }
    expect(site.shine).toHaveLength(layout.items.length);
    expect(applyHint(layout, site, 1)).toEqual({ ok: false, reason: "nothing" });
  });

  it("на частично откопанный предмет подсказка не срабатывает", () => {
    const { layout, seed, idx } = layoutWithBigItem();
    const item = layout.items[idx]!;
    const site = digTo(layout, createSiteState("storm", "surf_line", seed, T0), [item.cells[0]!], item.layer);
    const cand = hintCandidates(layout, site);
    for (const c of item.cells) expect(cand).not.toContain(c);
  });

  it("блеск гаснет, когда предмет начали откапывать", () => {
    const { layout, seed, idx } = layoutWithBigItem();
    const item = layout.items[idx]!;
    let site: SiteState = { ...createSiteState("storm", "surf_line", seed, T0), shine: [item.cells[0]!] };
    expect(isShining(layout, site, item.cells[0]!)).toBe(true);
    site = digTo(layout, site, [item.cells[1]!], item.layer);
    expect(isShining(layout, site, item.cells[0]!)).toBe(false);
  });

  it("шанс делится по клеткам, а не по предметам", () => {
    let bigHits = 0, hits = 0, bigCells = 0, allCells = 0;
    for (let s = 0; s < 500; s++) {
      const seed = `share${s}`;
      const layout = generateLayout("storm", seed);
      for (const it of layout.items) {
        allCells += it.cells.length;
        if (it.cells.length >= 3) bigCells += it.cells.length;
      }
      const r = applyHint(layout, createSiteState("storm", "surf_line", seed, T0), 1);
      if (!r.ok) continue;
      hits++;
      if (layout.items[layout.itemAt[r.cell]!]!.cells.length >= 3) bigHits++;
    }
    expect(Math.abs(bigHits / hits - bigCells / allCells)).toBeLessThan(0.07);
  });
});

describe("форма поля (раскладка версии 3)", () => {
  const SEEDS = 40;
  const offCells = (l: SiteLayout) => Array.from({ length: l.w * l.h }, (_, c) => c).filter((c) => !isCellActive(l, c));
  const onEdge = (l: SiteLayout, c: number) => c % l.w === 0 || c % l.w === l.w - 1 || c < l.w || c >= l.w * (l.h - 1);
  const sides = (l: SiteLayout, c: number) => {
    const x = c % l.w;
    return [x > 0 ? c - 1 : -1, x < l.w - 1 ? c + 1 : -1, c - l.w, c + l.w].filter((n) => n >= 0 && n < l.w * l.h);
  };
  const parts = (l: SiteLayout, cells: number[]) => {
    const left = new Set(cells);
    const out: number[][] = [];
    for (const c of cells) {
      if (!left.has(c)) continue;
      const part: number[] = [];
      const stack = [c];
      left.delete(c);
      while (stack.length) {
        const cur = stack.pop()!;
        part.push(cur);
        for (const n of sides(l, cur)) if (left.delete(n)) stack.push(n);
      }
      out.push(part);
    }
    return out;
  };
  const find = (eventId: string, ok: (l: SiteLayout) => boolean) => {
    for (let s = 0; s < 500; s++) {
      const l = generateLayout(eventId, `shape${s}`, 3);
      if (ok(l)) return { l, seed: `shape${s}` };
    }
    throw new Error(`нет подходящего места ${eventId}`);
  };

  it("старые места (версии 1 и 2) без маски: все клетки активны", () => {
    for (const gen of [1, 2]) {
      const l = generateLayout("storm", "old", gen);
      expect(l.active).toBeUndefined();
      expect(offCells(l)).toEqual([]);
    }
    expect(generateLayout("storm", "abc", 3)).not.toEqual(generateLayout("storm", "abc", 2));
  });

  it("isCellActive: номер мимо поля или не целый — клетки нет", () => {
    const l = generateLayout("storm", "range", 1);
    for (const bad of [-1, l.w * l.h, 1.5, NaN]) expect(isCellActive(l, bad), String(bad)).toBe(false);
    expect(isCellActive(l, 0)).toBe(true);
  });

  it("детерминирована по seed, формы бывают разные: прямоугольник, срезанные углы, островки", () => {
    expect(generateLayout("storm", "same", 3)).toEqual(generateLayout("storm", "same", 3));
    let plain = 0, corners = 0, islands = 0;
    for (let s = 0; s < 100; s++) {
      const l = generateLayout("storm", `kind${s}`, 3);
      const off = offCells(l);
      if (off.length === 0) plain++;
      if (off.some((c) => onEdge(l, c))) corners++;
      if (parts(l, off).some((p) => p.every((c) => !onEdge(l, c)))) islands++;
    }
    expect(plain).toBeGreaterThan(15);
    expect(plain).toBeLessThan(55);
    expect(corners).toBeGreaterThan(25);
    expect(islands).toBeGreaterThan(20);
  });

  it("с версии 6 островков нет: всё неактивное, кроме настилов, — срезы от углов", () => {
    let corners = 0;
    for (const ev of eventsData.events) {
      for (let s = 0; s < SEEDS; s++) {
        const l = generateLayout(ev.id, `no-isl${s}`, 6);
        const off = offCells(l).filter((c) => !(l.deck && l.deck[c] === 1));
        for (const p of parts(l, off)) expect(p.some((c) => onEdge(l, c)), `${ev.id} seed${s}: островок`).toBe(true);
        if (off.length > 0) corners++;
      }
    }
    expect(corners).toBeGreaterThan(0);
  });

  it("для всех событий: поле связно, не меньше 75% клеток, островки не у края и мелкие, срезы только из углов", () => {
    for (const ev of eventsData.events.filter((e) => !e.scripted)) {
      for (let s = 0; s < SEEDS; s++) {
        const l = generateLayout(ev.id, `seed${s}`, 3);
        expect(l.active).toHaveLength(l.w * l.h);
        const off = offCells(l);
        const on = Array.from({ length: l.w * l.h }, (_, c) => c).filter((c) => isCellActive(l, c));
        expect(on.length / (l.w * l.h), `${ev.id} seed${s}`).toBeGreaterThanOrEqual(0.75);
        expect(parts(l, on), `${ev.id} seed${s}: поле распалось`).toHaveLength(1);
        if (Math.min(l.w, l.h) < 5) expect(off, ev.id).toEqual([]);
        const corner = (c: number) => [0, l.w - 1, l.w * (l.h - 1), l.w * l.h - 1].includes(c);
        for (const p of parts(l, off)) {
          if (p.some((c) => onEdge(l, c))) {
            expect(p.some(corner), `${ev.id} seed${s}: срез не из угла`).toBe(true);
          } else {
            expect(p.length, `${ev.id} seed${s}: островок`).toBeLessThanOrEqual(4);
          }
        }
      }
    }
  });

  it("для всех событий: предметы целиком на активных клетках, не меньше нижнего порога, породы только на поле", () => {
    for (const ev of eventsData.events.filter((e) => !e.scripted)) {
      for (let s = 0; s < SEEDS; s++) {
        const l = generateLayout(ev.id, `seed${s}`, 3);
        expect(l.items.length, `${ev.id} seed${s}`).toBeGreaterThanOrEqual(ev.items_per_site[0]);
        expect(l.items.length).toBeLessThanOrEqual(ev.items_per_site[1]);
        const all = l.items.flatMap((i) => i.cells);
        expect(new Set(all).size).toBe(all.length);
        l.items.forEach((it, idx) => {
          expect(it.cells).toHaveLength(it.itemId === "conch_shell" ? 3 : parseShape(getItem(it.itemId).shape).length);
          for (const c of it.cells) {
            expect(isCellActive(l, c), `${ev.id} seed${s}: ${it.itemId} в клетке ${c}`).toBe(true);
            expect(l.itemAt[c]).toBe(idx);
          }
        });
        for (const c of offCells(l)) {
          expect(l.itemAt[c]).toBe(-1);
          expect(l.cells[c]!.ground.every((g) => g === BASE_GROUND)).toBe(true);
        }
        if (ev.guaranteed) for (const g of ev.guaranteed) expect(l.items.some((i) => i.itemId === g)).toBe(true);
      }
    }
  });

  it("неактивную клетку копать нельзя: отказ, а не яма", () => {
    const { l, seed } = find("storm", (x) => offCells(x).length > 0);
    const site = createSiteState("storm", "surf_line", seed, T0);
    expect(site.gen).toBe(LAYOUT_GEN);
    const off = offCells(l)[0]!;
    expect(digCell(l, site, off, 99)).toEqual({ ok: false, reason: "inactive" });
    for (const bad of [-1, l.w * l.h, 2.5]) expect(digCell(l, site, bad, 99)).toEqual({ ok: false, reason: "inactive" });
    const forged = { ...site, hits: site.hits.map((v, c) => (c === off ? 99 : v)) };
    expect(tileState(l, forged, off)).toEqual({ cleared: 0, ground: null, hardness: 0, hitsInLayer: 0, inactive: true });
    expect(digCell(l, forged, off, 99)).toEqual({ ok: false, reason: "inactive" });
    expect(tileState(l, site, isCellActive(l, 0) ? 0 : l.cells.findIndex((_, c) => isCellActive(l, c))).inactive).toBeUndefined();
  });

  it("исчерпано считается по активным клеткам", () => {
    const { l, seed } = find("high_tide", (x) => offCells(x).length > 0);
    let site = createSiteState("high_tide", "surf_line", seed, T0);
    const on = l.cells.map((_, c) => c).filter((c) => isCellActive(l, c));
    expect(isSiteExhausted(l, site)).toBe(false);
    site = digTo(l, site, on.filter((_, i) => i % 2 === 0), l.layers);
    expect(isSiteExhausted(l, site)).toBe(false);
    site = digTo(l, site, on, l.layers);
    expect(isSiteExhausted(l, site)).toBe(true);
    for (const c of offCells(l)) expect(site.hits[c]).toBe(0);
  });

  it("подсказка срабатывает только на клетки поля", () => {
    for (let s = 0; s < 30; s++) {
      const l = generateLayout("storm", `hint${s}`, 3);
      const site = createSiteState("storm", "surf_line", `hint${s}`, T0);
      for (const c of hintCandidates(l, site)) expect(isCellActive(l, c)).toBe(true);
    }
  });
});


describe("фигуры находок версии 4", () => {
  it("сохраняет прежние фигуры в старых местах и использует новые в новых", () => {
    for (const id of ["conch_shell", "fallen_star"]) {
      const event = eventsData.events.find((ev) => ev.loot.some((entry) => entry.item === id))!;
      for (const gen of [1, 2, 3, 4]) {
        let found = false;
        for (let s = 0; s < 300 && !found; s++) {
          const layout = generateLayout(event.id, `shape-compat-${s}`, gen);
          const item = layout.items.find((entry) => entry.itemId === id);
          if (!item) continue;
          found = true;
          const xs = item.cells.map((c) => c % layout.w);
          const ys = item.cells.map((c) => Math.floor(c / layout.w));
          const sides = [Math.max(...xs)-Math.min(...xs)+1, Math.max(...ys)-Math.min(...ys)+1].sort();
          if (id === "conch_shell") {
            expect(item.cells).toHaveLength(gen < 4 ? 3 : 2);
            expect(sides).toEqual(gen < 4 ? [2,2] : [1,2]);
          } else {
            expect(item.cells).toHaveLength(4);
            expect(sides).toEqual(gen < 4 ? [2,3] : [2,2]);
          }
        }
        expect(found, `${id}: gen ${gen}`).toBe(true);
      }
    }
  });
});

describe("настилы из досок (раскладка версии 5)", () => {
  it("доски не порода: клетки настилов неактивны, пятен досок нет, поле связно", () => {
    let withDeck = 0;
    for (let n = 0; n < 40; n++) {
      const l = generateLayout("dev_all_grounds", `deck${n}`, LAYOUT_GEN);
      expect(l.cells.every((c) => c.ground.every((g) => g !== "planks"))).toBe(true);
      if (!l.deck) continue;
      withDeck++;
      for (let c = 0; c < l.w * l.h; c++) {
        if (l.deck[c] === 1) {
          expect(l.active![c]).toBe(0);
          expect(l.itemAt[c]).toBe(-1);
        }
      }
    }
    expect(withDeck).toBeGreaterThan(5);
  });

  it("старые версии раскладки не меняются: доски остаются породой", () => {
    const l = generateLayout("dev_all_grounds", "deck-old", 4);
    expect(l.deck).toBeUndefined();
  });
});

describe("живая форма поля (версия 7)", () => {
  const field = (l: SiteLayout) => Uint8Array.from(l.active!, (v, c) => (v === 1 || l.deck?.[c] === 1 ? 1 : 0));

  it("клеток ровно столько, сколько задаёт событие; форма одним куском, без дырок и перешейков в клетку", () => {
    for (const ev of eventsData.events) {
      for (let s = 0; s < 12; s++) {
        const l = generateLayout(ev.id, `organic${s}`, LAYOUT_GEN);
        const f = field(l);
        expect(f.reduce((a, v) => a + v, 0), `${ev.id} organic${s}`).toBe(siteCells(ev, fixedDifficulty(ev) ?? "easy"));
        expect(shapeOk(f, l.w, l.h), `${ev.id} organic${s}`).toBe(true);
        expect([...Array(l.w).keys()].some((x) => f[x] === 1)).toBe(true);
        expect([...Array(l.h).keys()].some((y) => f[y * l.w] === 1)).toBe(true);
      }
    }
  });

  it("мини-поля компактные: 3x4 и 4x4 целиком", () => {
    for (const [id, w, h] of [["message_in_bottle", 3, 4], ["cleanup_day", 4, 4]] as const) {
      const l = generateLayout(id, "mini", 7);
      expect([l.w, l.h]).toEqual([w, h]);
      expect(l.active!.every((v) => v === 1)).toBe(true);
    }
  });

  it("большие поля не прямоугольные: у формы есть срезанные клетки рамки", () => {
    let shaped = 0;
    for (let s = 0; s < 20; s++) {
      const shape = siteShape("storm", `s${s}`);
      if (shape.active.some((v) => v === 0)) shaped++;
    }
    expect(shaped).toBeGreaterThanOrEqual(18);
  });

  it("детерминирована и не трогает старые версии", () => {
    expect(generateLayout("storm", "same7", 7)).toEqual(generateLayout("storm", "same7", 7));
    const old = generateLayout("storm", "same7", 6);
    expect([old.w, old.h]).toEqual([11, 14]);
    expect(createSiteState("storm", "surf_line", "st7", T0).hits).toHaveLength(generateLayout("storm", "st7", LAYOUT_GEN).w * generateLayout("storm", "st7", LAYOUT_GEN).h);
  });
});

describe("мусор не находка (раскладка 10, GDD 10.3)", () => {
  const NOT_FINDS = ["candy_wrapper", "chip_bag", "soda_can", "deflated_balloon", "receipt", "brick_shard"];
  const FROZEN: Record<string, string> = {
    high_tide: "18c2d3dc", sandcastle: "825a6c62", tourist_picnic: "e55d793a", volleyball: "7a20ede0", cleanup_day: "96848bfa", beach_wedding: "8d5e5544",
    beach_party: "c168b954", treasure_hunter: "7f39edfc", gull_heist: "be264ef0", archaeologists: "cc88e904", fishermen: "10d100a0", storm: "e8f19ec", shipwreck_debris: "7b7eb38a",
  };
  const print = (eventId: string) => {
    const parts: string[] = [];
    for (const seed of ["frozen-a", "frozen-b"]) {
      for (const gen of [8, 9]) parts.push(generateLayout(eventId, seed, gen, "easy").items.map((it) => `${it.itemId}@${it.x},${it.y},${it.rot},${it.layer}`).join("|"));
    }
    let h = 2166136261;
    for (const ch of parts.join("#")) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16);
  };

  it("места, созданные до версии 10, лежат как лежали", () => {
    for (const [eventId, hash] of Object.entries(FROZEN)) expect(print(eventId), eventId).toBe(hash);
  });

  it("у каждого события с замороженной добычей она отличается от нынешней", () => {
    for (const [eventId, loot] of Object.entries(eventsData.legacy_loot)) {
      const now = eventsData.events.find((e) => e.id === eventId)!.loot.map((l) => [l.item, l.weight]);
      expect(now, eventId).not.toEqual(loot);
    }
  });

  it("в новых местах мусор не выпадает", () => {
    for (const ev of eventsData.events) {
      for (let s = 0; s < 6; s++) {
        const ids = generateLayout(ev.id, `clean${s}`, LAYOUT_GEN).items.map((it) => it.itemId);
        for (const id of NOT_FINDS) expect(ids, `${ev.id}: ${id}`).not.toContain(id);
      }
    }
  });

  it("старое место с мусором остаётся с мусором", () => {
    const old = Array.from({ length: 6 }, (_, s) => generateLayout("gull_heist", `old${s}`, 9, "easy")).flatMap((l) => l.items.map((it) => it.itemId));
    expect(old.some((id) => NOT_FINDS.includes(id))).toBe(true);
  });
});

describe("удача (rare_chance)", () => {
  const rareShare = (luck: number) => {
    let rare = 0, all = 0;
    for (let n = 0; n < 60; n++) {
      const l = generateLayout("storm", `luck-${n}`, LAYOUT_GEN, "medium", luck);
      for (const it of l.items) {
        all++;
        if (["rare", "epic", "legendary"].includes(getItem(it.itemId).rarity)) rare++;
      }
    }
    return rare / all;
  };

  it("без удачи раскладка та же, что у мест без поля luck", () => {
    expect(generateLayout("storm", "same", LAYOUT_GEN, "medium", 0)).toBe(generateLayout("storm", "same", LAYOUT_GEN, "medium"));
  });

  it("удача делает редкие находки чаще", () => {
    expect(rareShare(1)).toBeGreaterThan(rareShare(0));
  });

  it("место помнит удачу, и его раскладка считается с ней", () => {
    const plain = createSiteState("storm", "surf_line", "luck-site", T0);
    const lucky = createSiteState("storm", "surf_line", "luck-site", T0, { luck: 0.05 });
    expect(plain.luck).toBeUndefined();
    expect(lucky.luck).toBe(0.05);
    expect(siteLayout(lucky)).toBe(generateLayout("storm", "luck-site", LAYOUT_GEN, lucky.difficulty, 0.05));
  });
});
