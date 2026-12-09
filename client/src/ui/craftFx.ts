import manifest from "../game/artManifest.json";

export type FxName = "spark4" | "spark8" | "star" | "twinkle" | "impact" | "dots" | "gear" | "shaving" | "chip" | "nail" | "screw" | "cloth";
export type FxKind = "hit" | "done";

const MANIFEST = manifest as Record<string, string[]>;

const HIT = {
  count: 4,
  names: ["spark4", "dots", "twinkle", "spark4"] as FxName[],
  size: [14, 22],
  spread: 80,
  up: [40, 110],
  gravity: 140,
  life: [380, 520],
  flash: { size: 58, life: 240 },
};

const DONE = {
  shine: ["star", "spark8", "spark4", "twinkle", "star", "dots"] as FxName[],
  bits: ["gear", "shaving", "chip", "nail", "screw", "cloth", "gear", "chip"] as FxName[],
  shineSize: [18, 30],
  bitsSize: [22, 32],
  spread: 150,
  up: [150, 260],
  gravity: 420,
  life: [760, 1050],
  spin: 1.4,
};

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;

export function hasCraftFx(style: string): boolean {
  return (MANIFEST[style] ?? []).includes("fx_craft_spark4");
}

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface Flight {
  name: FxName;
  size: number;
  dx: number;
  rise: number;
  gravity: number;
  life: number;
  turns: number;
}

function fly(layer: HTMLElement, origin: { x: number; y: number }, src: (name: FxName) => string, f: Flight): void {
  const img = document.createElement("img");
  img.src = src(f.name);
  img.alt = "";
  img.draggable = false;
  img.className = "craft-fx-bit";
  img.style.width = `${f.size}px`;
  img.style.left = `${origin.x - f.size / 2}px`;
  img.style.top = `${origin.y - f.size / 2}px`;
  layer.appendChild(img);
  const steps = 10;
  const frames: Keyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = f.dx * t;
    const y = -f.rise * t + 0.5 * f.gravity * t * t;
    const scale = t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3 * 0.5;
    frames.push({
      transform: `translate(${x}px, ${y}px) rotate(${f.turns * 360 * t}deg) scale(${scale})`,
      opacity: t < 0.75 ? 1 : 1 - (t - 0.75) / 0.25,
      offset: t,
    });
  }
  const run = img.animate(frames, { duration: f.life, easing: "linear", fill: "forwards" });
  run.onfinish = () => img.remove();
  run.oncancel = () => img.remove();
}

function flash(layer: HTMLElement, origin: { x: number; y: number }, src: (name: FxName) => string): void {
  const { size, life } = HIT.flash;
  const img = document.createElement("img");
  img.src = src("impact");
  img.alt = "";
  img.draggable = false;
  img.className = "craft-fx-bit";
  img.style.width = `${size}px`;
  img.style.left = `${origin.x - size / 2}px`;
  img.style.top = `${origin.y - size / 2}px`;
  layer.appendChild(img);
  const run = img.animate(
    [
      { transform: "scale(0.3) rotate(-8deg)", opacity: 0 },
      { transform: "scale(1.1) rotate(4deg)", opacity: 1, offset: 0.35 },
      { transform: "scale(0.9) rotate(0deg)", opacity: 0 },
    ],
    { duration: life, easing: "ease-out", fill: "forwards" },
  );
  run.onfinish = () => img.remove();
  run.oncancel = () => img.remove();
}

export function emitFx(layer: HTMLElement, origin: { x: number; y: number }, kind: FxKind, src: (name: FxName) => string): void {
  if (reducedMotion()) return;
  if (kind === "hit") {
    flash(layer, origin, src);
    for (let i = 0; i < HIT.count; i++) {
      fly(layer, origin, src, {
        name: HIT.names[i % HIT.names.length]!,
        size: rnd(HIT.size[0]!, HIT.size[1]!),
        dx: rnd(-HIT.spread, HIT.spread),
        rise: rnd(HIT.up[0]!, HIT.up[1]!),
        gravity: HIT.gravity,
        life: rnd(HIT.life[0]!, HIT.life[1]!),
        turns: rnd(-0.3, 0.3),
      });
    }
    return;
  }
  for (const name of [...DONE.shine, ...DONE.bits]) {
    const bit = DONE.bits.includes(name);
    fly(layer, origin, src, {
      name,
      size: bit ? rnd(DONE.bitsSize[0]!, DONE.bitsSize[1]!) : rnd(DONE.shineSize[0]!, DONE.shineSize[1]!),
      dx: rnd(-DONE.spread, DONE.spread),
      rise: rnd(DONE.up[0]!, DONE.up[1]!),
      gravity: DONE.gravity,
      life: rnd(DONE.life[0]!, DONE.life[1]!),
      turns: (pick([-1, 1]) * rnd(0.3, 1) * DONE.spin) / (bit ? 1 : 2),
    });
  }
}
