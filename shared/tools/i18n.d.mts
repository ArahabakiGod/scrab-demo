import type { FlatMessages } from "../src/i18n/messages";
import type { LanguagesFile } from "../src/i18n/languages";

export function loadSource(): {
  cfg: LanguagesFile;
  ui: FlatMessages;
  content: Record<string, string>;
  all: FlatMessages;
};

export function checkI18n(): {
  errors: string[];
  warnings: string[];
  rows: { code: string; ui: string; content: string; stale: number }[];
  stats: { ui: number; content: number };
};
