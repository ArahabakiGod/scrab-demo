import { useState } from "react";
import { progressionData } from "@scrab/shared/data";
import { levelTier } from "@scrab/shared/crab";
import manifest from "../game/artManifest.json";
import { assetHref } from "./assetUrl";

const FRAME_WIDTH = 0.92;
const SPRIG_HEIGHT = 1.05;
const SPRIG_LIFT = 0;
const SPRIG_INSET = 0;

const nameOf = (id: string) => `ui_levelframe_${id}`;
const drawn = (name: string) => ((manifest as Record<string, string[]>).ui ?? []).includes(name);

function frameFor(level: number, broken: ReadonlySet<string>): string | null {
  const tiers = progressionData.crab_level.tiers;
  for (let i = levelTier(level).index; i >= 0; i--) {
    const name = nameOf(tiers[i]!.id);
    if (drawn(name) && !broken.has(name)) return name;
  }
  return null;
}

export function LevelCoral({ level, size, label }: { level: number; size: "big" | "small"; label: string }) {
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const frame = frameFor(level, broken);
  if (!frame) {
    return (
      <span className={`level-coral level-coral-${size}`} role="img" aria-label={label}>
        <b aria-hidden="true">{level}</b>
      </span>
    );
  }
  const src = assetHref(`art/ui/${frame}.webp`);
  const vars = { "--frame-w": FRAME_WIDTH, "--sprig-h": SPRIG_HEIGHT, "--sprig-lift": SPRIG_LIFT, "--sprig-inset": SPRIG_INSET } as React.CSSProperties;
  const onError = () => setBroken(new Set([...broken, frame]));
  return (
    <span className={`level-coral level-coral-${size} level-coral-art`} style={vars} role="img" aria-label={label}>
      <img className="lc-sprig lc-sprig-left" src={src} alt="" draggable={false} onError={onError} />
      <img className="lc-sprig lc-sprig-right" src={src} alt="" draggable={false} />
      <b aria-hidden="true">{level}</b>
    </span>
  );
}
