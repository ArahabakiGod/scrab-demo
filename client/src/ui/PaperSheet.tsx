import { assetHref } from "./assetUrl";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

export const PAPER = {
  sheets: [
    { img: "paper_letter", aspect: 1.49 },
    { img: "paper_letter_square", aspect: 0.97 },
    { img: "paper_letter_wide", aspect: 0.61 },
  ],
  chance: 0.5,
  count: [1, 2] as const,
  marks: [
    { img: "paper_mark_blot_1" },
    { img: "paper_mark_blot_2" },
    { img: "paper_mark_blot_3" },
    { img: "paper_mark_ring_1", scale: 1.3 },
    { img: "paper_mark_ring_2", scale: 1.3 },
    { img: "paper_mark_scorch_1" },
    { img: "paper_mark_scorch_2" },
  ] as { img: string; scale?: number }[],
  size: [30, 54] as const,
  opacity: 0.85,
  edge: 6,
  drift: 10,
  tries: 40,
  gap: 3,
};

if (import.meta.env.DEV) Object.assign(window, { __scrabPaper: PAPER });

const url = (name: string) => assetHref(`art/ui/${name}.webp`);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

interface Wanted {
  img: string;
  size: number;
  turn: number;
}

type Placed = Wanted & { x: number; y: number };

interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

function rollMarks(): Wanted[] {
  if (!PAPER.marks.length || Math.random() >= PAPER.chance) return [];
  const n = Math.round(rand(PAPER.count[0], PAPER.count[1]));
  return Array.from({ length: n }, () => {
    const m = pick(PAPER.marks);
    return { img: m.img, size: rand(...PAPER.size) * (m.scale ?? 1), turn: rand(0, 360) };
  });
}

function obstacles(sheet: HTMLElement): Box[] {
  const frame = sheet.parentElement;
  if (!frame) return [];
  const o = sheet.getBoundingClientRect();
  const out: Box[] = [];
  const add = (r: DOMRect) => r.width > 0 && r.height > 0 && out.push({ l: r.left - o.left, t: r.top - o.top, r: r.right - o.left, b: r.bottom - o.top });
  const walker = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim() || sheet.contains(n)) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) add(r);
  }
  for (const el of frame.querySelectorAll("button, input, select, textarea, img, canvas, svg, [role=button]")) if (!sheet.contains(el)) add(el.getBoundingClientRect());
  return out;
}

function atRest<T>(frame: Element | null, measure: () => T): T {
  const anims = frame?.getAnimations?.() ?? [];
  const saved = anims.map((a) => a.currentTime);
  for (const a of anims) {
    const end = a.effect?.getComputedTiming().endTime;
    if (typeof end === "number" && Number.isFinite(end)) a.currentTime = end;
  }
  try {
    return measure();
  } finally {
    anims.forEach((a, i) => (a.currentTime = saved[i] ?? null));
  }
}

const overlap = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

function reachBox(x: number, y: number, size: number): Box {
  const r = (size / 2) * Math.SQRT2 + PAPER.gap;
  return { l: x - r, t: y - r, r: x + r, b: y + r };
}

function placeMarks(sheet: HTMLElement, wanted: Wanted[], current: (Placed | null)[]): (Placed | null)[] {
  const w = sheet.clientWidth;
  const h = sheet.clientHeight;
  const busy = atRest(sheet.parentElement, () => obstacles(sheet));
  const taken: Box[] = [];
  const free = (box: Box) => !busy.some((q) => overlap(q, box)) && !taken.some((q) => overlap(q, box));
  return wanted.map((m, i) => {
    const half = m.size / 2;
    const now = current[i];
    if (now && now.x - half >= 0 && now.x + half <= w && now.y - half >= 0 && now.y + half <= h && free(reachBox(now.x, now.y, m.size))) {
      taken.push(reachBox(now.x, now.y, m.size));
      return now;
    }
    for (let k = 0; k < PAPER.tries; k++) {
      const side = Math.floor(Math.random() * 4);
      const inset = half + PAPER.edge + rand(0, PAPER.drift);
      const along = rand(inset, (side % 2 === 0 ? w : h) - inset);
      const x = side === 1 ? w - inset : side === 3 ? inset : along;
      const y = side === 0 ? inset : side === 2 ? h - inset : along;
      const box = reachBox(x, y, m.size);
      if (!free(box)) continue;
      taken.push(box);
      return { ...m, x, y };
    }
    return null;
  });
}

export function PaperSheet() {
  const ref = useRef<HTMLDivElement>(null);
  const [sheet, setSheet] = useState(PAPER.sheets[0]!.img);
  const [wanted] = useState(rollMarks);
  const [slots, setSlots] = useState<(Placed | null)[]>([]);
  const marks = slots.filter((m): m is Placed => !!m);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const refit = () => {
      if (!wanted.length) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setSlots((cur) => placeMarks(el, wanted, cur)));
    };
    const onResize = () => {
      const aspect = el.clientHeight / Math.max(1, el.clientWidth);
      let best = PAPER.sheets[0]!;
      for (const s of PAPER.sheets) if (Math.abs(Math.log(s.aspect / aspect)) < Math.abs(Math.log(best.aspect / aspect))) best = s;
      setSheet(best.img);
      refit();
    };
    onResize();
    const ro = new ResizeObserver(onResize);
    ro.observe(el);
    const mo = new MutationObserver((list) => list.some((r) => !el.contains(r.target)) && refit());
    if (wanted.length && el.parentElement) mo.observe(el.parentElement, { childList: true, subtree: true, characterData: true });
    const frame = el.parentElement;
    const onUnfolded = (e: AnimationEvent) => e.target === frame && refit();
    if (frame && !frame.getAnimations) frame.addEventListener("animationend", onUnfolded);
    return () => {
      ro.disconnect();
      mo.disconnect();
      frame?.removeEventListener("animationend", onUnfolded);
      cancelAnimationFrame(raf);
    };
  }, [wanted]);

  const style: CSSProperties = { borderImageSource: `url(${url(sheet)})` };

  return (
    <div ref={ref} className="paper" aria-hidden="true">
      <div className="paper-sheet" style={style} />
      {marks.map((m, i) => {
        return (
          <img
            key={i}
            className="paper-mark"
            src={url(m.img)}
            alt=""
            draggable={false}
            style={{ left: m.x, top: m.y, width: m.size, height: m.size, transform: `translate(-50%, -50%) rotate(${m.turn}deg)`, opacity: PAPER.opacity }}
          />
        );
      })}
    </div>
  );
}

const STROKES = ["paper_stroke_1", "paper_stroke_2", "paper_stroke_3", "paper_stroke_4"];

export function paperStroke(color: string, index: number): CSSProperties {
  return { ["--rarity" as string]: color, ["--stroke" as string]: `url(${url(STROKES[index % STROKES.length]!)})` } as CSSProperties;
}
