// Translation by key: {param} substitution, plural forms through Intl.PluralRules and a fallback chain.

import { isPluralMessage, type FlatMessages } from "./messages";

export type Params = Record<string, string | number>;

export interface Translator {
  readonly lang: string;
  t(key: string, params?: Params): string;
  has(key: string): boolean;
  num(n: number): string;
  list(items: string[]): string;
}

export function createTranslator(lang: string, chain: FlatMessages[]): Translator {
  const plural = new Intl.PluralRules(lang);
  const numberFormat = new Intl.NumberFormat(lang);
  const num = (n: number) => numberFormat.format(n);

  const find = (key: string) => {
    for (const messages of chain) {
      const m = messages[key];
      if (m !== undefined) return m;
    }
    return undefined;
  };

  return {
    lang,
    num,
    list(items) {
      const sep = find("format.list_separator");
      return items.join(typeof sep === "string" ? sep : ", ");
    },
    has: (key) => find(key) !== undefined,
    t(key, params) {
      const m = find(key);
      if (m === undefined) return key;
      let text: string;
      if (isPluralMessage(m)) {
        const count = params?.count;
        const form = typeof count === "number" ? plural.select(count) : "other";
        text = m[form] ?? m.other;
      } else text = m;
      if (!params) return text;
      return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
        const v = params[name];
        return v === undefined ? whole : typeof v === "number" ? num(v) : v;
      });
    },
  };
}
