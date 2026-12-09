import { describe, expect, it } from "vitest";
import { appearanceOf, defaultAppearance, validAppearance } from "./appearance";
import { createNewSave, migrateSave, SAVE_VERSION } from "./save";
import { freeCount } from "./inventory";

describe("образ краба", () => {
  const fresh = () => createNewSave(123, "UTC");
  it("миграция v25 сохраняет прогресс и назначает исходный образ", () => {
    const old = { ...fresh(), version: 25, crab: { name: "Клешня", level: 7, xp: 90 }, currencies: { shells: 17, pearls: 3 } };
    const migrated = migrateSave(old);
    expect(migrated.crab).toEqual({ ...old.crab, appearance: defaultAppearance() });
    expect(migrated.currencies).toEqual(old.currencies);
    expect(migrated.sites).toEqual(old.sites);
  });
  it("неизвестные и перепутанные слоты безопасно отображаются без косметики", () => {
    expect(appearanceOf({ appearance: { color: "missing", face: "cos_straw_hat" } })).toEqual(defaultAppearance());
    expect(appearanceOf({ appearance: { colors: { shell: "missing", legs: "mint" } } }).colors).toEqual({ ...defaultAppearance().colors, legs: "mint" });
  });
  it("миграция v26: прежний единый цвет ложится на панцирь, лапки и клешни, рюкзак остаётся исходным", () => {
    const old = { ...fresh(), version: 26, crab: { name: "Клешня", level: 3, xp: 5, appearance: { color: "mint", head: null, face: null, claws: null, shell: null } } };
    const migrated = migrateSave(old);
    expect(migrated.version).toBe(SAVE_VERSION);
    expect(migrated.crab.appearance).toEqual({ ...defaultAppearance(), colors: { shell: "mint", legs: "mint", claws: "mint", pack: defaultAppearance().colors.pack } });
  });
  it("цвет каждой части свободен, но надеть можно только вещь со склада и в её слот", () => {
    const save = { ...fresh(), storage: [{ itemId: "cos_straw_hat", count: 1 }] };
    const look = { ...defaultAppearance(), colors: { shell: "mint", legs: "rose", claws: "sea", pack: "coral" }, head: "cos_straw_hat" };
    expect(validAppearance(save, look)).toBe(true);
    expect(validAppearance(fresh(), look)).toBe(false);
    expect(validAppearance(save, { ...look, face: look.head })).toBe(false);
    expect(validAppearance(save, { ...look, colors: { ...look.colors, legs: "red" } })).toBe(false);
    expect(validAppearance(save, { ...look, colors: { shell: "mint" } as never })).toBe(false);
    expect(validAppearance(save, { ...look, colors: { ...look.colors, wings: "mint" } as never })).toBe(false);
    expect(validAppearance(save, { ...look, color: "mint" } as never)).toBe(false);
  });
  it("надетая штука защищена, лишние экземпляры можно продать, снятую — тоже", () => {
    const save = fresh();
    save.storage = [{ itemId: "cos_straw_hat", count: 1 }, { itemId: "cos_straw_hat", count: 1, traits: { tone: 42 } }];
    save.crab.appearance = { ...defaultAppearance(), head: "cos_straw_hat" };
    expect(freeCount(save, "cos_straw_hat")).toBe(1);
    save.storage = save.storage.slice(0, 1);
    expect(freeCount(save, "cos_straw_hat")).toBe(0);
    save.crab.appearance = defaultAppearance();
    expect(freeCount(save, "cos_straw_hat")).toBe(1);
  });
});
