import { describe, expect, it } from "vitest";
import { eventsData, itemsData } from "./data";
import { createSiteState, digCell, generateLayout, groundDef, tileState } from "./digsite";
import {
  activeGear, cleanDefOf, emptyGear, equipSlot, GEAR_SLOT_COUNT, GEAR_SLOT_LEVELS, gearShine, gearStamina, isGearItem, openSlots, toolGrounds,
  toolTaps, type Gear,
} from "./gear";

const withTool = (tool: string): Gear => ({ slots: [tool] });
const withGadgets = (...gadgets: (string | null)[]): Gear => ({ slots: gadgets });
const have = () => true;

describe("экипировка краба", () => {
  it("каждый предмет категории upgrade указывает свой вид, и только они", () => {
    for (const it of itemsData.items) {
      if (it.category === "upgrade") expect(["tool", "gadget"], it.id).toContain(it.claw);
      else expect(it.claw, it.id).toBeUndefined();
    }
  });

  it("в экипировку идёт любой инструмент и спутник, прочее нет", () => {
    expect(isGearItem("upg_spoon_shovel")).toBe(true);
    expect(isGearItem("upg_magnifier")).toBe(true);
    expect(isGearItem("bottle_cap")).toBe(false);
    expect(isGearItem("нет_такого")).toBe(false);
  });

  it("без снаряжения ничего не меняется", () => {
    const gear = emptyGear();
    expect(toolTaps(gear, "clay")).toBeUndefined();
    expect(cleanDefOf(gear, "sand")).toEqual(eventsData.clean.styles.sweep);
    expect(gearStamina(gear)).toBe(0);
    expect(gearShine(gear)).toBe(0);
  });

  it("четыре слота открываются по возрастанию уровня краба, первый с самого начала", () => {
    expect(GEAR_SLOT_COUNT).toBe(4);
    expect(GEAR_SLOT_LEVELS[0]).toBe(1);
    expect(openSlots(1)).toBe(1);
    expect(openSlots(GEAR_SLOT_LEVELS[1]! - 1)).toBe(1);
    expect(openSlots(GEAR_SLOT_LEVELS[1]!)).toBe(2);
    expect(openSlots(99)).toBe(4);
  });

  it("на вылазку едет только надетое в открытых слотах", () => {
    const gear: Gear = { slots: ["upg_spoon_shovel", null, "upg_magnifier"] };
    expect(activeGear(gear, 1).slots).toEqual(["upg_spoon_shovel"]);
    expect(activeGear(gear, 99).slots).toEqual(["upg_spoon_shovel", null, "upg_magnifier"]);
  });

  it("замена сразу: слот закрыт — отказ, предмета нет на складе — отказ, обычная замена и снятие", () => {
    const g0 = emptyGear();
    expect(equipSlot(g0, 1, 1, "upg_magnifier", have)).toEqual({ ok: false, error: "bad_request" });
    expect(equipSlot(g0, 1, 0, "upg_magnifier", () => false)).toEqual({ ok: false, error: "bad_request" });
    expect(equipSlot(g0, 1, 0, "bottle_cap", have)).toEqual({ ok: false, error: "bad_request" });
    const a = equipSlot(g0, 99, 2, "upg_magnifier", have);
    expect(a).toEqual({ ok: true, gear: { slots: [null, null, "upg_magnifier"] } });
    if (!a.ok) return;
    const b = equipSlot(a.gear, 99, 2, "upg_spoon_shovel", have);
    expect(b).toEqual({ ok: true, gear: { slots: [null, null, "upg_spoon_shovel"] } });
    const c = equipSlot(a.gear, 99, 2, null, have);
    expect(c).toEqual({ ok: true, gear: { slots: [] } });
  });

  it("один предмет в одном слоте: надетый переезжает, а вытесненный занимает освободившийся слот", () => {
    const gear: Gear = { slots: ["upg_spoon_shovel", "upg_magnifier"] };
    const r = equipSlot(gear, 99, 1, "upg_spoon_shovel", have);
    expect(r).toEqual({ ok: true, gear: { slots: ["upg_magnifier", "upg_spoon_shovel"] } });
    const same = equipSlot(gear, 99, 0, "upg_spoon_shovel", have);
    expect(same).toEqual({ ok: true, gear });
  });
});

describe("несколько инструментов", () => {
  it("на породу работает лучший из надетых", () => {
    const both: Gear = { slots: ["upg_spoon_shovel", "upg_pickaxe"] };
    expect(toolTaps(both, "clay")).toBe(1);
    expect(toolTaps(both, "limestone")).toBe(1);
    expect(Object.keys(toolGrounds(both)).length).toBeGreaterThan(Object.keys(toolGrounds(withTool("upg_pickaxe"))).length);
  });
});

describe("инструмент: и копает, и убирает пыль своей породы", () => {
  it("каждый инструмент заточен хотя бы под одну породу с экономией ударов", () => {
    for (const it of itemsData.items.filter((i) => i.claw === "tool")) {
      const entries = Object.values(toolGrounds(withTool(it.id)));
      expect(entries.some((e) => e.hits !== undefined), it.id).toBe(true);
    }
  });

  it("ложка: глина за один удар и вязкость ниже, песок смахивается шире, чужая порода без изменений", () => {
    const gear = withTool("upg_spoon_shovel");
    expect(toolTaps(gear, "clay")).toBe(1);
    expect(toolTaps(gear, "sand")).toBeUndefined();
    expect(cleanDefOf(gear, "clay").strength).toBeGreaterThan(eventsData.clean.styles.scrape.strength);
    expect(cleanDefOf(gear, "sand").brush).toBeGreaterThan(eventsData.clean.styles.sweep.brush);
    expect(toolTaps(gear, "limestone")).toBeUndefined();
    expect(cleanDefOf(gear, "limestone")).toEqual(eventsData.clean.styles.remove);
  });

  it("кирка одним ударом берёт известняк и ракушечник", () => {
    const gear = withTool("upg_pickaxe");
    expect(toolTaps(gear, "limestone")).toBe(1);
    expect(toolTaps(gear, "shell_grit")).toBe(1);
  });
});

describe("спутники", () => {
  it("фляга, лупа: энергия и блеск суммируются по слотам", () => {
    expect(gearStamina(withGadgets("upg_bottle_canteen"))).toBe(5);
    expect(gearShine(withGadgets(null, "upg_magnifier"))).toBe(2);
    expect(gearShine(withGadgets("upg_magnifier", "upg_magnifier"))).toBe(4);
  });

  it("предмет в слоте не того вида ничего не даёт", () => {
    expect(gearShine(withTool("upg_spoon_shovel"))).toBe(0);
    expect(gearStamina(withGadgets("upg_spoon_shovel"))).toBe(0);
  });
});

describe("удар заточенного инструмента", () => {
  function clayCell() {
    for (let s = 0; s < 200; s++) {
      const layout = generateLayout("tourist_picnic", `tool${s}`);
      const cell = layout.cells.findIndex((c, i) => c.ground[0] === "clay" && layout.itemAt[i] === -1);
      if (cell >= 0) return { layout, cell, seed: `tool${s}` };
    }
    throw new Error("нет места с глиной");
  }

  it("глина с ложкой пробивается за один удар, без неё за твёрдость породы", () => {
    const { layout, cell, seed } = clayCell();
    const site = createSiteState("tourist_picnic", "surf_line", seed, 0);
    const taps = (g: string) => toolTaps(withTool("upg_spoon_shovel"), g);

    const spoon = digCell(layout, site, cell, 10, [], taps);
    expect(spoon.ok && spoon.brokeLayer).toBe(true);

    let plain = site;
    for (let i = 0; i < groundDef("clay").hardness - 1; i++) {
      const r = digCell(layout, plain, cell, 10);
      expect(r.ok && r.brokeLayer).toBe(false);
      if (r.ok) plain = r.site;
    }
    const last = digCell(layout, plain, cell, 10);
    expect(last.ok && last.brokeLayer).toBe(true);
  });

  it("удар по уже начатому слою не уходит в следующий слой", () => {
    const { layout, cell, seed } = clayCell();
    let site = createSiteState("tourist_picnic", "surf_line", seed, 0);
    const first = digCell(layout, site, cell, 10);
    if (first.ok) site = first.site;
    const r = digCell(layout, site, cell, 10, [], () => 1);
    expect(r.ok).toBe(true);
    if (r.ok) expect(tileState(layout, r.site, cell).cleared).toBe(1);
  });
});
