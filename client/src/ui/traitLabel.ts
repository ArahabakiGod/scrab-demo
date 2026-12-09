import type { ItemTraits, PartPiece } from "@scrab/shared/traits";
import { ck } from "../i18n";
import { traitHex } from "../game/itemLook";
import { colorName } from "../game/palette";
import type { useT } from "./useT";

const PARTS_LABEL_MAX = 3;

export function traitLabel(t: ReturnType<typeof useT>, itemId: string, traits: ItemTraits | undefined): string {
  if (!traits) return "";
  if (traits.parts?.length) return partsLabel(t, traits.parts);
  const parts: string[] = [];
  const hex = traits.tone !== undefined ? traitHex(itemId, traits) : undefined;
  if (hex) parts.push(t(ck.trait("color", colorName(hex))));
  if (traits.size) parts.push(t(ck.trait("size", traits.size)));
  if (traits.pattern) parts.push(t(ck.trait("pattern", traits.pattern)));
  return parts.join(" · ");
}

function partsLabel(t: ReturnType<typeof useT>, parts: PartPiece[]): string {
  if (parts.length === 1) return traitLabel(t, parts[0]!.itemId, parts[0]!.traits);
  const names: string[] = [];
  for (const p of parts) {
    const hex = traitHex(p.itemId, p.traits);
    const name = hex ? t(ck.trait("color", colorName(hex))) : t(ck.item(p.itemId, "name"));
    if (!names.includes(name)) names.push(name);
  }
  return names.length > PARTS_LABEL_MAX ? `${names.slice(0, PARTS_LABEL_MAX).join(" · ")} …` : names.join(" · ");
}

export function traitDetails(t: ReturnType<typeof useT>, traits: ItemTraits | undefined): string[] {
  return traits?.tone !== undefined ? [t("storage.tone", { n: traits.tone })] : [];
}
