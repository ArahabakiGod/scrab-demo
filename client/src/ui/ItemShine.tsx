import { useEffect, useRef, type RefObject } from "react";

export const ITEM_SHINE = { durationMs: 650, closeDelayMs: 1000, band: 0.22, strength: 0.65 };

export function paintItemShine(ctx: CanvasRenderingContext2D, source: HTMLCanvasElement, progress: number, reduced = false) {
  const { width: w, height: h } = source;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = "source-in";
  if (reduced) ctx.fillStyle = "rgba(255, 248, 215, 0.18)";
  else {
    const span = w + h * 0.35;
    const band = span * ITEM_SHINE.band;
    const x = -h * 0.35 - band + (span + band * 2) * progress;
    const gradient = ctx.createLinearGradient(x - band, 0, x + band, -band * 0.35);
    gradient.addColorStop(0, "rgba(255, 248, 215, 0)");
    gradient.addColorStop(0.5, `rgba(255, 253, 235, ${ITEM_SHINE.strength})`);
    gradient.addColorStop(1, "rgba(255, 248, 215, 0)");
    ctx.fillStyle = gradient;
  }
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
}

export function ItemShine({ source, active, reduced, width, height, dpr }: {
  source: RefObject<HTMLCanvasElement | null>; active: boolean; reduced: boolean; width: number; height: number; dpr: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!active || !ctx || !source.current) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = (now - start) / ITEM_SHINE.durationMs;
      if (progress >= 1) { ctx.clearRect(0, 0, width * dpr, height * dpr); return; }
      if (source.current) paintItemShine(ctx, source.current, progress, reduced);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [source, active, reduced, width, height, dpr]);
  return <canvas ref={ref} className="clean-shine" aria-hidden="true" width={width * dpr} height={height * dpr} style={{ width, height }} />;
}
