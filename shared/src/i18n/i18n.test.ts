import { describe, expect, it } from "vitest";
import { checkI18n, loadSource } from "../../tools/i18n.mjs";
import { eventsData, itemsData } from "../data";
import { ck } from "./content-keys";
import { matchLanguage, matchOne } from "./languages";
import { flattenMessages, placeholders } from "./messages";
import { createTranslator } from "./translator";

describe("переводчик", () => {
  const ru = flattenMessages({
    hello: "Привет, {name}!",
    rock: { one: "нужна {count} сила", few: "нужно {count} силы", many: "нужно {count} сил", other: "нужно {count} силы" },
    only_ru: "только по-русски",
  });
  const en = flattenMessages({ hello: "Hi, {name}!", rock: { one: "needs {count} point", other: "needs {count} points" } });

  it("подставляет параметры", () => {
    expect(createTranslator("ru", [ru]).t("hello", { name: "Жорик" })).toBe("Привет, Жорик!");
  });

  it("выбирает форму множественного числа по правилам языка", () => {
    const t = createTranslator("ru", [ru]).t;
    expect([1, 2, 5, 21, 1.5].map((count) => t("rock", { count }))).toEqual([
      "нужна 1 сила", "нужно 2 силы", "нужно 5 сил", "нужна 21 сила", "нужно 1,5 силы",
    ]);
    const te = createTranslator("en", [en]).t;
    expect([1, 2].map((count) => te("rock", { count }))).toEqual(["needs 1 point", "needs 2 points"]);
  });

  it("берёт ключ из запасного языка, а неизвестный ключ возвращает как есть", () => {
    const t = createTranslator("en", [en, ru]).t;
    expect(t("only_ru")).toBe("только по-русски");
    expect(t("no.such.key")).toBe("no.such.key");
  });

  it("числа и перечисления в формате языка", () => {
    expect(createTranslator("de", []).num(12345)).toBe("12.345");
    expect(createTranslator("zh-Hans", [{ "format.list_separator": "、" }]).list(["贝壳", "珍珠"])).toBe("贝壳、珍珠");
    expect(createTranslator("en", []).list(["a", "b", "c"])).toBe("a, b, c");
  });

  it("находит плейсхолдеры во всех формах", () => {
    expect(placeholders({ one: "{name}: {count}", other: "{count} {extra}" })).toEqual(["count", "extra", "name"]);
  });
});

describe("выбор языка по устройству", () => {
  it("сопоставляет регион и письменность", () => {
    expect(matchOne("en-GB")).toBe("en");
    expect(matchOne("pt-PT")).toBe("pt-BR");
    expect(matchOne("pt_BR")).toBe("pt-BR");
    expect(matchOne("fr-CA")).toBe("fr");
    expect(matchOne("zh-CN")).toBe("zh-Hans");
    expect(matchOne("zh-TW")).toBe("zh-Hant");
    expect(matchOne("zh-HK")).toBe("zh-Hant");
    expect(matchOne("zh-Hant-CN")).toBe("zh-Hant");
    expect(matchOne("zh")).toBe("zh-Hans");
    expect(matchOne("kk-KZ")).toBe("ru");
    expect(matchOne("sw")).toBeNull();
  });

  it("идёт по списку предпочтений и падает в fallback", () => {
    expect(matchLanguage(["sw-KE", "de-AT", "en-US"])).toBe("de");
    expect(matchLanguage(["sw-KE"])).toBe("en");
    expect(matchLanguage([])).toBe("en");
  });
});

describe("игровые тексты", () => {
  const { content } = loadSource();

  it("у каждого предмета и события есть имя и описание под ключами из ck", () => {
    for (const it of itemsData.items) {
      expect(content[ck.item(it.id, "name")]).toBe(it.name);
      expect(content[ck.item(it.id, "desc")]).toBe(it.desc);
    }
    for (const e of eventsData.events) expect(content[ck.event(e.id, "name")]).toBe(e.name);
  });

  it("переводы согласованы (как node tools/i18n.mjs)", () => {
    expect(checkI18n().errors).toEqual([]);
  });
});
