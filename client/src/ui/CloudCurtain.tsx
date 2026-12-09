import { useEffect, type CSSProperties } from "react";
import { ART_FOLDER, artUrl } from "../game/artUrl";
import { CLOUD_TIME, useCloudCurtain } from "../state/cloudCurtain";

const LAYOUT = { rows: 10, top: -4, bottom: 100, side: 18, jitter: 7, width: 82, widthJitter: 14, away: 1.5, lift: 0.25, shrink: 0.85 };

interface Cloud { id: number; art: number; x: number; y: number; w: number; side: -1 | 1; flip: boolean; delayIn: number; delayOut: number }

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const CLOUDS: Cloud[] = (() => {
  const out: Cloud[] = [];
  const L = LAYOUT;
  for (let r = 0; r < L.rows; r++) {
    const y = L.top + ((L.bottom - L.top) * r) / (L.rows - 1);
    const xs: [number, -1 | 1][] = [[L.side, -1], [100 - L.side, 1]];
    if (r % 2 === 1) xs.push([50, r % 4 === 1 ? -1 : 1]);
    for (const [cx, side] of xs) {
      const id = out.length;
      out.push({
        id, side,
        art: 1 + Math.floor(hash(id * 3 + 1) * 4),
        x: cx + (hash(id * 5 + 2) * 2 - 1) * L.jitter,
        y: y + (hash(id * 7 + 3) * 2 - 1) * 2,
        w: L.width + (hash(id * 11 + 4) * 2 - 1) * L.widthJitter,
        flip: hash(id * 13 + 5) < 0.5,
        delayIn: Math.round(hash(id * 17 + 6) * CLOUD_TIME.stagger),
        delayOut: Math.round(hash(id * 19 + 7) * CLOUD_TIME.stagger),
      });
    }
  }
  return out.sort((a, b) => a.y - b.y);
})();

export function CloudTapBlock() {
  const phase = useCloudCurtain((s) => s.phase);
  if (phase !== "away" && phase !== "closed") return null;
  return <div className="cloud-tap-block" aria-hidden="true" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} />;
}

export function CloudCurtain() {
  const phase = useCloudCurtain((s) => s.phase);
  useEffect(() => {
    for (let n = 1; n <= 4; n++) new Image().src = artUrl(ART_FOLDER, `map_cloud_${n}`);
  }, []);
  if (phase === "idle") return null;
  const covering = phase === "closed";
  const ms = phase === "open" ? CLOUD_TIME.openMs : CLOUD_TIME.closeMs;
  return (
    <div className="cloud-curtain" data-phase={phase} aria-hidden="true">
      <div
        className="cloud-curtain-fill"
        style={{
          opacity: covering ? 1 : 0,
          transition: phase === "away" ? "none" : `opacity ${covering ? ms * 0.45 : ms * 0.3}ms ease ${covering ? ms * 0.55 : 0}ms`,
        }}
      />
      {CLOUDS.map((c) => {
        const away = `translate(-50%, -50%) translate(${c.side * LAYOUT.away * 100}%, ${(c.y < 50 ? -1 : 1) * LAYOUT.lift * 100}%) scale(${LAYOUT.shrink}) scaleX(${c.flip ? -1 : 1})`;
        const home = `translate(-50%, -50%) scaleX(${c.flip ? -1 : 1})`;
        const style: CSSProperties = {
          left: `${c.x}%`,
          top: `${c.y}%`,
          width: `${c.w}%`,
          transform: covering ? home : away,
          transition: phase === "away" ? "none" : `transform ${ms}ms ${covering ? "cubic-bezier(.2,.7,.3,1)" : "cubic-bezier(.55,0,.7,.4)"} ${covering ? c.delayIn : c.delayOut}ms`,
        };
        return <img key={c.id} className="cloud-curtain-cloud" src={artUrl(ART_FOLDER, `map_cloud_${c.art}`)} alt="" draggable={false} style={style} />;
      })}
    </div>
  );
}
