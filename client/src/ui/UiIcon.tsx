import { artUrl, ART_FOLDER } from "../game/artUrl";
import manifest from "../game/artManifest.json";
import { GlyphIcon, type GlyphIconName } from "./GlyphIcon";

export type UiIconName = GlyphIconName | "travel" | "shop" | "crab" | "pencil" | "emote" | WeatherPhaseIcon;

export type WeatherPhaseIcon = `w_${string}_${"dawn" | "dusk" | "night"}`;

const FILE: Partial<Record<UiIconName, string>> = { pack: "backpack", gear: "settings", energy: "travel" };
const BORROW: Partial<Record<UiIconName, UiIconName>> = { shop: "pearl" };
const STUB: Partial<Record<UiIconName, GlyphIconName>> = { travel: "energy", pencil: "friends", emote: "friends", crab: "friends" };

const MANIFEST = manifest as Record<string, string[]>;

function resolve(style: string, name: UiIconName): UiIconName {
  const borrow = BORROW[name];
  return borrow && !(MANIFEST[style] ?? []).includes(`ui_${name}`) ? borrow : name;
}

export function hasUiArt(style: string, icon: UiIconName): boolean {
  const name = resolve(style, icon);
  const file = `ui_${FILE[name] ?? name}`;
  return (MANIFEST.ui ?? []).includes(file) || (MANIFEST[style] ?? []).includes(file);
}

export function UiIcon({ name, size = 40 }: { name: UiIconName; size?: number }) {
  const style = ART_FOLDER;
  name = resolve(style, name);
  if (!hasUiArt(style, name)) return <GlyphIcon name={STUB[name] ?? (name as GlyphIconName)} size={size} />;
  return (
    <img
      className="ui-icon"
      src={artUrl((MANIFEST.ui ?? []).includes(`ui_${FILE[name] ?? name}`) ? "ui" : style, `ui_${FILE[name] ?? name}`)}
      width={size}
      height={size}
      alt=""
      draggable={false}
    />
  );
}
