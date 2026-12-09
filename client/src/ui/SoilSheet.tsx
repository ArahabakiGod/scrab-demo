import { useLayoutEffect, useRef, useState } from "react";
import { createRng } from "@scrab/shared/rng";
import { artFile, ART_FOLDER } from "../game/artUrl";
import { SOIL, soilTheme } from "../game/soil";
import { cssUrl } from "./assetUrl";

export const SOIL_EDGE = { depth: 7, step: 18, inset: 1, corner: 14 };

export function soilClipPath(w: number, h: number, depth = SOIL_EDGE.depth): string {
  const rng = createRng("scrab-soil-edge");
  const points: [number, number][] = [];
  const { step, inset, corner } = SOIL_EDGE;
  const bite = () => inset + depth * (0.15 + rng.next() * 0.85);
  const stride = () => step * (0.65 + rng.next() * 0.7);
  for (let x = corner; x < w - corner; x += stride()) points.push([x, bite()]);
  points.push([w - corner, bite()]);
  for (let y = corner; y < h - corner; y += stride()) points.push([w - bite(), y]);
  points.push([w - bite(), h - corner]);
  for (let x = w - corner; x > corner; x -= stride()) points.push([x, h - bite()]);
  points.push([corner, h - bite()]);
  for (let y = h - corner; y > corner; y -= stride()) points.push([bite(), y]);
  points.push([bite(), corner]);
  return `polygon(${points.map(([x, y]) => `${(100 * x / w).toFixed(3)}% ${(100 * y / h).toFixed(3)}%`).join(",")})`;
}

export function SoilSheet() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 520 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="soil-sheet" aria-hidden="true">
      <div className="soil-sheet-surface" style={{
        backgroundImage: cssUrl(artFile(ART_FOLDER, soilTheme().art)),
        backgroundSize: `${SOIL.tilePx}px ${SOIL.tilePx}px`,
        clipPath: soilClipPath(size.w, size.h),
      }} />
    </div>
  );
}
