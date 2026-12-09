import { useEffect, useRef } from "react";

const WINDOW_MS = 500;
const LEVEL = { good: 50, ok: 30 };

export function FpsMeter() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let windowStart = last;
    let frames = 0;
    let worst = 0;
    const tick = (now: number) => {
      frames++;
      worst = Math.max(worst, now - last);
      last = now;
      if (now - windowStart >= WINDOW_MS) {
        const fps = (frames * 1000) / (now - windowStart);
        const el = ref.current;
        if (el) {
          el.textContent = `${Math.round(fps)} FPS  ${Math.round(worst)} ms`;
          el.dataset.level = fps >= LEVEL.good ? "good" : fps >= LEVEL.ok ? "ok" : "bad";
        }
        windowStart = now;
        frames = 0;
        worst = 0;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <div className="fps-meter" ref={ref} aria-hidden="true">-- FPS</div>;
}
