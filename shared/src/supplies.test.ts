import { describe, expect, it } from "vitest";
import { createNewSave, type SaveData } from "./save";
import { storedSupplyItems, useStoredSupply } from "./supplies";
import { storageCount } from "./inventory";

const NOW = Date.UTC(2026, 9, 17, 12);
function fixture(): SaveData {
  const save = createNewSave(NOW, "UTC");
  return { ...save, storage: [{ itemId: "con_seaweed_snack", count: 3 }, { itemId: "con_travel_tea", count: 2 }],
    sortie: { id: "sortie", zoneId: "dunes", siteId: "site", stamina: 2, maxStamina: 40, baseStamina: 40, hints: 0, gear: save.gear, found: [] } };
}

describe("собственные припасы", () => {
  it("списывает ровно одну штуку и добавляет силы к текущим и максимальным", () => {
    const save = fixture();
    const result = useStoredSupply(save, "sortie", "con_seaweed_snack", "use-1", NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.save.sortie!.stamina).toBe(12);
    expect(result.save.sortie!.maxStamina).toBe(50);
    expect(storageCount(result.save.storage, "con_seaweed_snack")).toBe(2);
    expect(save.sortie!.stamina).toBe(2);
    expect(storageCount(save.storage, "con_seaweed_snack")).toBe(3);
  });
  it("тот же запрос не списывает и не начисляет второй раз", () => {
    const first = useStoredSupply(fixture(), "sortie", "con_seaweed_snack", "use-1", NOW);
    if (!first.ok) throw Error("не удалось применить припас");
    const again = useStoredSupply(first.save, "sortie", "con_seaweed_snack", "use-1", NOW + 1000);
    expect(again).toEqual({ ok: true, save: first.save });
  });
  it("другое использование списывает следующую штуку независимо от рекламного лимита, доля считается от сил на старте", () => {
    const save = fixture(); save.sortie!.ads = ["con_seaweed_snack"];
    const first = useStoredSupply(save, "sortie", "con_seaweed_snack", "use-1", NOW);
    if (!first.ok) throw Error("не удалось применить припас");
    const second = useStoredSupply(first.save, "sortie", "con_seaweed_snack", "use-2", NOW);
    if (!second.ok) throw Error("не удалось применить второй припас");
    expect(second.save.sortie!.stamina).toBe(22);
    expect(storageCount(second.save.storage, "con_seaweed_snack")).toBe(1);
    expect(second.save.sortie!.ads).toEqual(save.sortie!.ads);
  });
  it("чай добавляет энергию путешествий и не меняет силы вылазки", () => {
    const save = fixture();
    const result = useStoredSupply(save, "sortie", "con_travel_tea", "tea-1", NOW);
    if (!result.ok) throw Error("не удалось выпить чай");
    expect(result.save.travelEnergy.value).toBe(save.travelEnergy.value + 1);
    expect(result.save.sortie!.stamina).toBe(save.sortie!.stamina);
    expect(storageCount(result.save.storage, "con_travel_tea")).toBe(1);
  });
  it.each(["missing", "scallop_shell", "con_tide_table"])("не даёт применить неподдерживаемый предмет %s", (id) => {
    expect(useStoredSupply(fixture(), "sortie", id, "use-1", NOW)).toEqual({ ok: false, error: "bad_request" });
  });
  it("отказывает при пустом складе", () => {
    expect(useStoredSupply({ ...fixture(), storage: [] }, "sortie", "con_seaweed_snack", "use-1", NOW)).toEqual({ ok: false, error: "not_enough" });
  });
  it("чужая или закрытая вылазка не принимает припас", () => {
    expect(useStoredSupply(fixture(), "other", "con_seaweed_snack", "use-1", NOW)).toEqual({ ok: false, error: "no_sortie" });
    expect(useStoredSupply({ ...fixture(), sortie: null }, "sortie", "con_seaweed_snack", "use-1", NOW)).toEqual({ ok: false, error: "no_sortie" });
  });
  it("нельзя повторить id с другим предметом", () => {
    const first = useStoredSupply(fixture(), "sortie", "con_seaweed_snack", "use-1", NOW);
    if (!first.ok) throw Error("не удалось применить припас");
    expect(useStoredSupply(first.save, "sortie", "con_travel_tea", "use-1", NOW)).toEqual({ ok: false, error: "bad_request" });
  });
  it("список для интерфейса содержит только поддерживаемые припасы", () => {
    expect(storedSupplyItems()).toContain("con_seaweed_snack");
    expect(storedSupplyItems()).toContain("con_travel_tea");
    expect(storedSupplyItems()).not.toContain("con_tide_table");
  });
});
