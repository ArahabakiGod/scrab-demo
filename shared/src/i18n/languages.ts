import languagesJson from "../../locales/languages.json";

export interface LanguageDef {
  code: string;
  native: string;
  english: string;
}

export interface LanguagesFile {
  source: string;
  fallback: string;
  languages: LanguageDef[];
  aliases: Record<string, string>;
  planned: string[];
}

export const languagesData = languagesJson as LanguagesFile;
export const SOURCE_LANG = languagesData.source;
export const FALLBACK_LANG = languagesData.fallback;

export function isSupportedLanguage(code: string): boolean {
  return languagesData.languages.some((l) => l.code === code);
}

export function getLanguage(code: string): LanguageDef {
  const l = languagesData.languages.find((x) => x.code === code);
  if (!l) throw new Error(`Unknown language: ${code}`);
  return l;
}

function chineseScript(parts: string[]): "zh-Hans" | "zh-Hant" {
  if (parts.includes("hant")) return "zh-Hant";
  if (parts.includes("hans")) return "zh-Hans";
  return parts.some((p) => p === "tw" || p === "hk" || p === "mo") ? "zh-Hant" : "zh-Hans";
}

export function matchOne(tag: string, cfg: LanguagesFile = languagesData): string | null {
  const parts = tag.trim().replace(/_/g, "-").toLowerCase().split("-").filter(Boolean);
  const base = parts[0];
  if (!base) return null;
  const has = (code: string) => cfg.languages.some((l) => l.code === code);
  if (base === "zh") {
    const code = chineseScript(parts.slice(1));
    return has(code) ? code : null;
  }
  const exact = cfg.languages.find((l) => l.code.toLowerCase() === parts.join("-"));
  if (exact) return exact.code;
  const sameBase = cfg.languages.find((l) => l.code.toLowerCase().split("-")[0] === base);
  if (sameBase) return sameBase.code;
  const alias = cfg.aliases[base];
  return alias && has(alias) ? alias : null;
}

export function matchLanguage(preferred: readonly string[], cfg: LanguagesFile = languagesData): string {
  for (const tag of preferred) {
    const code = matchOne(tag, cfg);
    if (code) return code;
  }
  return cfg.fallback;
}
