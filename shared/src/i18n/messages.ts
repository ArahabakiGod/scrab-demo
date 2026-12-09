// Translation file format shared by the game and tools/i18n.mjs. A value is a string with {name} placeholders or an object of CLDR plural forms chosen by {count}.

export const PLURAL_FORMS = ["zero", "one", "two", "few", "many", "other"] as const;
export type PluralForm = (typeof PLURAL_FORMS)[number];
export type PluralMessage = Partial<Record<PluralForm, string>> & { other: string };
export type Message = string | PluralMessage;
export interface MessageTree {
  [key: string]: Message | MessageTree;
}
export type FlatMessages = Record<string, Message>;

export function isPluralMessage(v: unknown): v is PluralMessage {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  return (
    entries.length > 0 &&
    typeof (v as Record<string, unknown>).other === "string" &&
    entries.every(([k, x]) => (PLURAL_FORMS as readonly string[]).includes(k) && typeof x === "string")
  );
}

export function flattenMessages(tree: MessageTree, prefix = "", out: FlatMessages = {}): FlatMessages {
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string" || isPluralMessage(v)) out[key] = v;
    else if (v && typeof v === "object") flattenMessages(v, key, out);
    else throw new Error(`Bad message at "${key}"`);
  }
  return out;
}

export function placeholders(m: Message): string[] {
  const texts = typeof m === "string" ? [m] : Object.values(m);
  const names = new Set<string>();
  for (const t of texts) for (const x of t.matchAll(/\{(\w+)\}/g)) names.add(x[1]!);
  return [...names].sort();
}
