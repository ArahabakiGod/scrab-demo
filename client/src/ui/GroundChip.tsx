import { artUrl, ART_FOLDER } from "../game/artUrl";
import { eventsData } from "@scrab/shared/data";
import manifest from "../game/artManifest.json";

const GROUND_CHIP = { zoom: 260, shape: "42% 58% 46% 54% / 52% 44% 56% 48%" };

const MANIFEST = manifest as Record<string, string[]>;

export function GroundChip({ id, size, className }: { id: string; size: number; className?: string }) {
  const style = ART_FOLDER;
  const has = (MANIFEST[style] ?? []).includes(`ambient_${id}`);
  const color = eventsData.ground[id]?.color ?? "#d9c49a";
  const background = has ? `${color} url(${artUrl(style, `ambient_${id}`)}) center / ${GROUND_CHIP.zoom}% auto` : color;
  return <span className={className ? `ground-chip ${className}` : "ground-chip"} style={{ width: size, height: size, background, borderRadius: GROUND_CHIP.shape }} aria-hidden="true" />;
}
