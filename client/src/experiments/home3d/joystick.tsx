import { useEffect, useRef, useState, type PointerEvent } from "react";
import { t } from "../../i18n";

const RADIUS = 36;
export function HomeJoystick({
  onMove,
}: {
  onMove: (x: number, z: number) => void;
}) {
  const pointer = useRef<number | null>(null),
    move = useRef(onMove);
  move.current = onMove;
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const stop = () => {
    pointer.current = null;
    setKnob({ x: 0, y: 0 });
    move.current(0, 0);
  };
  useEffect(() => {
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", stop);
    return () => {
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", stop);
      move.current(0, 0);
    };
  }, []);
  const update = (e: PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== e.pointerId) return;
    const r = e.currentTarget.getBoundingClientRect(),
      x = e.clientX - r.x - r.width / 2,
      y = e.clientY - r.y - r.height / 2;
    const k = Math.max(RADIUS, Math.hypot(x, y));
    setKnob({ x: (x / k) * RADIUS, y: (y / k) * RADIUS });
    move.current(x / k, y / k);
  };
  return (
    <div
      className="home-lab__joystick"
      role="group"
      aria-label={t("home_lab.joystick")}
      onPointerDown={(e) => {
        if (!e.isPrimary) return;
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e);
      }}
      onPointerMove={update}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
    >
      <span style={{ transform: `translate(${knob.x}px,${knob.y}px)` }} />
    </div>
  );
}
