import { useEffect, useRef, useState } from "react";
import type { CrabAppearance } from "@scrab/shared/appearance";
import { CRAB_FRAME } from "../game/crabFrame";
import { renderCrab } from "../game/crabLook";
import { useT } from "./useT";

export function CrabPortrait({ appearance, onReady }: { appearance: CrabAppearance; onReady?: (ready: boolean) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const t = useT();
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const key = JSON.stringify(appearance);
  useEffect(() => {
    let active = true;
    setStatus("loading"); onReady?.(false);
    void renderCrab(JSON.parse(key) as CrabAppearance).then(({ canvas }) => {
      if (!active || !ref.current) return;
      const ctx = ref.current.getContext("2d")!;
      ctx.clearRect(0, 0, CRAB_FRAME.width, CRAB_FRAME.height); ctx.drawImage(canvas, 0, 0);
      setStatus("ready"); onReady?.(true);
    }).catch(() => { if (active) { setStatus("error"); onReady?.(false); } });
    return () => { active = false; };
  }, [key, onReady]);
  return <span className="crab-portrait">
    <canvas ref={ref} width={CRAB_FRAME.width} height={CRAB_FRAME.height} role="img" aria-label={t("character.preview")} />
    {status !== "ready" && <small role="status">{t(status === "error" ? "character.preview_error" : "character.loading")}</small>}
  </span>;
}
