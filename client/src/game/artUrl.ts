import paths from "./artPaths.json";

const PATHS = paths as Record<string, Record<string, string>>;

export const ART_FOLDER = "flat";

export function artFile(style: string, name: string): string {
  return `art/${style}/${PATHS[style]?.[name] ?? `${name}.webp`}`;
}

export function artUrl(style: string, name: string): string {
  return `${import.meta.env.BASE_URL}${artFile(style, name)}`;
}
