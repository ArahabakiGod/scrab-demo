import { artUrl, ART_FOLDER } from "../game/artUrl";
import manifest from "../game/artManifest.json";
import { usePetros } from "../state/petros";

const MANIFEST = manifest as Record<string, string[]>;

export function PetrosFlight() {
  const phase = usePetros((s) => s.phase);
  const style = ART_FOLDER;
  const file = phase === "land" ? "npc_petros_land" : "npc_petros_carry";
  if (phase === "off" || !(MANIFEST[style] ?? []).includes(file)) return null;
  return (
    <div className="petros-flight" aria-hidden>
      <img
        key={phase}
        className={`petros-bird ${phase}`}
        src={artUrl(style, file)}
        alt=""
        draggable={false}
        onAnimationEnd={() => phase === "carry" && usePetros.getState().set("off")}
      />
    </div>
  );
}
