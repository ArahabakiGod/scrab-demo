import enContent from "../../../shared/locales/en/content.json";
import enUi from "../../../shared/locales/en/ui.json";
import ruUi from "../../../shared/locales/ru/ui.json";
import { eventsData, homePresetsData, hubData, itemsData, merchantsData, postcardData, progressionData, shopData, socialData, upgradesData, worldData } from "@scrab/shared/data";
import { contentStrings, type ContentKey, type ContentSource } from "@scrab/shared/i18n/content-keys";
import { FALLBACK_LANG, SOURCE_LANG, isSupportedLanguage, matchLanguage } from "@scrab/shared/i18n/languages";
import { flattenMessages, type FlatMessages, type MessageTree } from "@scrab/shared/i18n/messages";
import { createTranslator, type Params, type Translator } from "@scrab/shared/i18n/translator";
import { deviceLanguages } from "../platform/locale";

export { ck } from "@scrab/shared/i18n/content-keys";
export { getLanguage, languagesData } from "@scrab/shared/i18n/languages";

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string | { other: string } ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

export type UiKey = Leaves<typeof ruUi>;
export type TextKey = UiKey | ContentKey;

const contentSource = {
  items: itemsData,
  events: eventsData,
  merchants: merchantsData,
  hub: hubData,
  progression: progressionData,
  social: socialData,
  upgrades: upgradesData,
  world: worldData,
  shop: shopData,
  home_presets: homePresetsData,
  postcard: postcardData,
} as unknown as ContentSource;

const sourceMessages: FlatMessages = { ...flattenMessages(ruUi as MessageTree), ...contentStrings(contentSource) };
const fallbackMessages: FlatMessages = { ...flattenMessages(enUi as MessageTree), ...(enContent as FlatMessages) };

const lazyFiles = import.meta.glob<MessageTree>(
  ["../../../shared/locales/*/ui.json", "../../../shared/locales/*/content.json", "!../../../shared/locales/ru/*", "!../../../shared/locales/en/*"],
  { import: "default" },
);
const loaded = new Map<string, FlatMessages>([
  [SOURCE_LANG, sourceMessages],
  [FALLBACK_LANG, fallbackMessages],
]);

async function loadMessages(code: string): Promise<FlatMessages> {
  const cached = loaded.get(code);
  if (cached) return cached;
  const parts = await Promise.all(
    ["ui", "content"].map((f) => lazyFiles[`../../../shared/locales/${code}/${f}.json`]?.() ?? Promise.resolve({})),
  );
  const messages = Object.assign({}, ...parts.map((p) => flattenMessages(p))) as FlatMessages;
  loaded.set(code, messages);
  return messages;
}

function chainFor(code: string, own: FlatMessages): FlatMessages[] {
  if (code === SOURCE_LANG) return [sourceMessages];
  if (code === FALLBACK_LANG) return [fallbackMessages, sourceMessages];
  return [own, fallbackMessages, sourceMessages];
}

let current: Translator = createTranslator(FALLBACK_LANG, chainFor(FALLBACK_LANG, fallbackMessages));

export function t(key: TextKey, params?: Params): string {
  return current.t(key, params);
}

export function num(n: number): string {
  return current.num(n);
}

export function compact(n: number): string {
  if (n < 1000) return String(n);
  const short = (v: number) => String(v < 100 ? Math.floor(v * 10) / 10 : Math.floor(v));
  if (n < 1_000_000) return t("format.thousands", { n: short(n / 1000) });
  return t("format.millions", { n: short(n / 1_000_000) });
}

export function list(items: string[]): string {
  return current.list(items);
}

export function currentLanguage(): string {
  return current.lang;
}

export function resolveLanguage(choice: string | null): string {
  return choice && isSupportedLanguage(choice) ? choice : matchLanguage(deviceLanguages());
}

export async function switchLanguage(code: string): Promise<void> {
  const own = await loadMessages(code);
  current = createTranslator(code, chainFor(code, own));
  if (typeof document !== "undefined") document.documentElement.lang = code;
}
