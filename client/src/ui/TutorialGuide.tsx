import { artUrl, ART_FOLDER } from "../game/artUrl";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { siteLayout } from "@scrab/shared/sortie";
import { lessonOfEvent, tutorialHubNode, tutorialPrompt, tutorialStep } from "@scrab/shared/tutorial";
import type { SaveData } from "@scrab/shared/save";
import type { Sortie } from "@scrab/shared/sortie";
import manifest from "../game/artManifest.json";
import { useGame } from "../state/store";
import { anchors } from "../state/tutorialAnchors";
import { useCloudCurtain } from "../state/cloudCurtain";
import { useT } from "./useT";

type Target = { sel: string } | { dig: { kind: "cell" | "item"; n: number } } | { hub: string } | null;

interface Candidate {
  text: string;
  target: Target;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface GuideShape {
  h: number;
  bubbleTop: number;
  headRight: number;
}

interface View {
  key: string;
  text: string;
  rect: Box | null;
  round: boolean;
  ground: boolean;
  modal: Box | null;
  dock: { top: number; bottom: number; edge: number; floor: number };
  appH: number;
}

const MANIFEST = manifest as Record<string, string[]>;


type MarkLook = "old" | "ring" | "dash" | "arrow" | "dash-arrow" | "corners";

const MARK_LOOK: MarkLook = "dash-arrow";

const MARK_PAD = 7;
const MARK_MIN = 46;
const MARK_RADIUS = 18;
const GROUND_SQUASH = 0.8;
const DASH = { on: 11, off: 8 };
const ARROW = { size: 30, gap: 6 };
const ARROW_MAX_TARGET = 220;
const ARROW_FLIP_COST = 40;
const HUD_COST = 5;
const CLEAR_COST = 20;
const HEAD_ON_TARGET_COST = 8;
const GUIDE_SHAPE: GuideShape = { h: 82, bubbleTop: 28, headRight: 80 };
const KEEP_CLEAR = 10;

const TALK_MS = 1600;
const TALK_STEP_MS = 240;

function devMark(): MarkLook {
  if (import.meta.env.DEV) {
    try {
      const m = localStorage.getItem("scrab.tutMark");
      if (m) return m as MarkLook;
    } catch {
    }
  }
  return MARK_LOOK;
}

function PetrosPortrait({ happy, talkKey }: { happy: boolean; talkKey: string }) {
  const t = useT();
  const has = (name: string) => (MANIFEST.ui ?? []).includes(name);
  const talks = !happy && has("portrait_petros_rest");
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!talks) return;
    setOpen(true);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - started > TALK_MS) {
        window.clearInterval(timer);
        setOpen(false);
      } else setOpen((v) => !v);
    }, TALK_STEP_MS);
    return () => window.clearInterval(timer);
  }, [talks, talkKey]);
  if (!has("portrait_petros")) return <span className="tut-face" aria-hidden>{t("tutorial_ui.guide_name").charAt(0)}</span>;
  const file = happy && has("portrait_petros_happy") ? "portrait_petros_happy" : talks && !open ? "portrait_petros_rest" : "portrait_petros";
  return (
    <span className="tut-bust">
      <img className="tut-portrait" src={artUrl("ui", file)} alt="" draggable={false} />
    </span>
  );
}

function Mark({ view, arrow }: { view: View; arrow: "down" | "up" | null }) {
  const r = view.rect!;
  const squash = view.ground ? GROUND_SQUASH : 1;
  const w = Math.max(MARK_MIN, r.w + MARK_PAD * 2);
  const full = Math.max(MARK_MIN, r.h + MARK_PAD * 2);
  const h = full * squash;
  const left = r.x + r.w / 2 - w / 2;
  const top = r.y + r.h / 2 - h / 2;
  const inset = 4;
  const shape = view.round ? (
    <>
      <ellipse className="tut-dash-ink" cx={w / 2} cy={full / 2} rx={w / 2 - inset} ry={full / 2 - inset} />
      <ellipse className="tut-dash-chalk" cx={w / 2} cy={full / 2} rx={w / 2 - inset} ry={full / 2 - inset} />
    </>
  ) : (
    <>
      <rect className="tut-dash-ink" x={inset} y={inset} width={w - inset * 2} height={full - inset * 2} rx={MARK_RADIUS - inset} />
      <rect className="tut-dash-chalk" x={inset} y={inset} width={w - inset * 2} height={full - inset * 2} rx={MARK_RADIUS - inset} />
    </>
  );
  const hasArt = (MANIFEST[ART_FOLDER] ?? []).includes("ui_tut_arrow");
  const cls = ["tut-mark", view.round && "round", arrow === "up" && "arrow-up", !arrow && "no-arrow"].filter(Boolean).join(" ");
  return (
    <div className={cls} style={{ left, top, width: w, height: h, ["--tut-arrow" as string]: `${ARROW.size}px`, ["--tut-arrow-gap" as string]: `${ARROW.gap}px` }}>
      <span className="tut-squash" style={{ top: (h - full) / 2, height: full, transform: squash === 1 ? undefined : `scaleY(${squash})` }}>
        <span className="tut-shape">
          <span className="tut-ring" />
          <svg className="tut-dash" width={w} height={full} viewBox={`0 0 ${w} ${full}`} style={{ strokeDasharray: `${DASH.on} ${DASH.off}` }} aria-hidden>
            {shape}
          </svg>
          <span className="tut-corners" aria-hidden>
            <i /><i /><i /><i />
          </span>
        </span>
      </span>
      <span className="tut-arrow" aria-hidden>
        {hasArt ? (
          <img src={artUrl(ART_FOLDER, "ui_tut_arrow")} alt="" draggable={false} />
        ) : (
          <svg viewBox="0 0 30 30" width={ARROW.size} height={ARROW.size}>
            <path d="M11 3.5h8a1.5 1.5 0 0 1 1.5 1.5v9h4.2a1.2 1.2 0 0 1 .9 2l-9.7 10.6a1.2 1.2 0 0 1-1.8 0L4.4 16a1.2 1.2 0 0 1 .9-2h4.2V5A1.5 1.5 0 0 1 11 3.5z" />
          </svg>
        )}
      </span>
    </div>
  );
}

const bySel = (name: string): Candidate["target"] => ({ sel: `[data-tut="${name}"]` });

function candidatesFor(save: SaveData, sortie: Sortie | null, cleaning: number | null, screen: string, workshopOpen: boolean, shopOpen: boolean): Candidate[] {
  const step = tutorialStep(save);
  if (step === "done") return [];
  if ((workshopOpen && step !== "craft") || (shopOpen && step !== "gift")) return [];
  if (sortie) {
    const site = save.sites[sortie.siteId];
    const lesson = site && lessonOfEvent(site.eventId);
    if (!site || !lesson) return [];
    const p = tutorialPrompt(lesson, siteLayout(site), site, sortie, { cleanOpen: cleaning !== null });
    if (!p) return [];
    if (cleaning !== null && p.target.kind === "cell") return [];
    const target: Target =
      p.target.kind === "cell" ? { dig: { kind: "cell", n: p.target.cell } }
      : p.target.kind === "item" ? { dig: { kind: "item", n: p.target.item } }
      : p.target.kind === "button" ? bySel(p.target.button)
      : null;
    return [{ text: p.id, target }];
  }
  const node = tutorialHubNode(step);
  const onHub = screen === "hub";
  const toNode: Candidate = onHub && node ? { text: step === "craft" ? "go_workshop" : "go_site", target: { hub: node } } : { text: step === "craft" ? "go_workshop_map" : "go_map", target: bySel("map") };
  switch (step) {
    case "l1":
    case "l2":
    case "l3":
      return [{ text: "preview_go", target: bySel("preview-go") }, { text: "go_zone_action", target: bySel("hub-action") }, toNode];
    case "craft":
      return [{ text: "craft_spoon", target: bySel("recipe-spoon_shovel") }, { text: "workshop_enter", target: bySel("hub-action") }, toNode];
    case "equip":
      return [
        { text: "equip_wear", target: bySel("equip") },
        { text: "equip_wear", target: bySel("gear-open") },
        { text: "equip_open_gear", target: bySel("gear") },
        { text: "equip_open_storage", target: bySel("storage") },
      ];
    case "gift":
      return [{ text: "gift_take", target: bySel("gift") }, { text: "gift_hint", target: bySel("energy-plus") }];
    default:
      return [];
  }
}

const boxOf = (r: DOMRect, app: DOMRect): Box => ({ x: r.left - app.left, y: r.top - app.top, w: r.width, h: r.height });

function resolve(target: Target, app: DOMRect): Pick<View, "rect" | "round" | "ground" | "modal"> | null {
  if (!target) return { rect: null, round: false, ground: false, modal: null };
  const modals = document.querySelectorAll(".modal-backdrop");
  const modal = modals.length > 0 ? modals[modals.length - 1]! : null;
  if ("sel" in target) {
    const el = document.querySelector(target.sel);
    if (!el || (modal && !modal.contains(el))) return null;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    const frame = modal?.querySelector(".modal-frame")?.getBoundingClientRect();
    return { rect: boxOf(r, app), round: false, ground: false, modal: frame ? boxOf(frame, app) : null };
  }
  if (modal) return null;
  if ("hub" in target && useCloudCurtain.getState().phase !== "idle") return { rect: null, round: true, ground: false, modal: null };
  const a = "dig" in target ? anchors.dig?.(target.dig) : anchors.hub?.(target.hub);
  return a ? { rect: { x: a.x - a.r, y: a.y - a.r, w: a.r * 2, h: a.r * 2 }, round: true, ground: "dig" in target && target.dig.kind === "cell", modal: null } : null;
}

const near = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && (["x", "y", "w", "h"] as const).every((k) => Math.abs(a[k] - b[k]) < 0.5));

const same = (a: View | null, b: View | null) =>
  a === b ||
  (!!a && !!b && a.key === b.key && a.round === b.round && a.ground === b.ground && a.appH === b.appH &&
    Math.abs(a.dock.top - b.dock.top) < 0.5 && Math.abs(a.dock.bottom - b.dock.bottom) < 0.5 && Math.abs(a.dock.edge - b.dock.edge) < 0.5 && Math.abs(a.dock.floor - b.dock.floor) < 0.5 && near(a.rect, b.rect) && near(a.modal, b.modal));

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

const wantsArrow = (rect: Box) => rect.w <= ARROW_MAX_TARGET;

const ARROW_ROOM = ARROW.size + ARROW.gap + MARK_PAD + KEEP_CLEAR;

function arrowSide(view: View, place: { y: number; top: boolean }, g: GuideShape): "up" | "down" | null {
  const r = view.rect;
  if (!r || !wantsArrow(r)) return null;
  const below = (place.top ? view.appH : place.y + g.bubbleTop) - (r.y + r.h);
  const above = r.y - (place.top ? place.y + g.h : 0);
  if (place.top) return above >= ARROW_ROOM || below < ARROW_ROOM ? "down" : "up";
  return below >= ARROW_ROOM || above < ARROW_ROOM ? "up" : "down";
}

function placeGuide(view: View, g: GuideShape): { y: number; top: boolean } {
  const m = view.modal;
  const h = g.h;
  const slots = [
    { y: m ? Math.max(view.dock.bottom - h, Math.min(m.y + m.h, view.dock.floor - h)) : view.dock.bottom - h, top: false },
    { y: m ? Math.max(view.dock.edge, Math.min(view.dock.top, m.y - h)) : view.dock.top, top: true },
  ];
  const r = view.rect;
  if (!r) return slots[0]!;
  const pad = KEEP_CLEAR + MARK_PAD;
  const headOver = r.x - MARK_PAD < g.headRight;
  const score = (s: { y: number; top: boolean }) => {
    const side = arrowSide(view, s, g);
    const flipped = side !== null && (side === "up") === s.top ? ARROW_FLIP_COST : 0;
    const arrowIn = side === "up" && !s.top && s.y + g.bubbleTop - (r.y + r.h) < ARROW_ROOM ? ARROW_ROOM - pad : side === "down" && s.top && r.y - (s.y + h) < ARROW_ROOM ? ARROW_ROOM - pad : 0;
    const t0 = r.y - MARK_PAD - (s.top ? arrowIn : 0);
    const t1 = r.y + r.h + MARK_PAD + (s.top ? 0 : arrowIn);
    const b0 = s.y + g.bubbleTop;
    const onTarget = overlap(b0, s.y + h, t0, t1) * 1000 + overlap(b0, s.y + h, t0 - KEEP_CLEAR, t1 + KEEP_CLEAR) * CLEAR_COST +
      (headOver ? overlap(s.y, b0, r.y, r.y + r.h) * HEAD_ON_TARGET_COST : 0);
    const onModal = m ? overlap(s.y, s.y + h, m.y, m.y + m.h) : 0;
    const onHud = Math.max(0, view.dock.top - s.y) * HUD_COST;
    return onTarget + flipped + onModal + onHud + (s.top ? 1 : 0);
  };
  return score(slots[1]!) < score(slots[0]!) ? slots[1]! : slots[0]!;
}

export function TutorialGuide() {
  const t = useT();
  const save = useGame((s) => s.save);
  const sortie = useGame((s) => s.sortie);
  const cleaning = useGame((s) => s.cleaning);
  const screen = useGame((s) => s.screen);
  const hintsOn = useGame((s) => s.settings.tutorialHints);
  const covered = useGame((s) => s.settingsOpen || s.journalOpen || s.crabOpen || s.friendsOpen || s.tradeOpen || s.lastSortieOpen || s.foundOpen || s.exitAsk);
  const workshopOpen = useGame((s) => s.workshopOpen);
  const shopOpen = useGame((s) => s.shopSection !== null);
  const list = useMemo(() => (save && hintsOn && !covered ? candidatesFor(save, sortie, cleaning, screen, workshopOpen, shopOpen) : []), [save, sortie, cleaning, screen, workshopOpen, shopOpen, hintsOn, covered]);
  const [view, setView] = useState<View | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [shape, setShape] = useState<GuideShape>(GUIDE_SHAPE);
  const layerRef = useRef<HTMLDivElement>(null);
  const topDockRef = useRef<HTMLSpanElement>(null);
  const bottomDockRef = useRef<HTMLSpanElement>(null);
  const edgeDockRef = useRef<HTMLSpanElement>(null);
  const floorDockRef = useRef<HTMLSpanElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const mark = useMemo(devMark, []);

  useEffect(() => {
    if (list.length === 0) {
      setView(null);
      return;
    }
    let raf = 0;
    const tick = () => {
      const app = layerRef.current?.parentElement?.getBoundingClientRect();
      const topDock = topDockRef.current?.getBoundingClientRect();
      const bottomDock = bottomDockRef.current?.getBoundingClientRect();
      const edgeDock = edgeDockRef.current?.getBoundingClientRect();
      const floorDock = floorDockRef.current?.getBoundingClientRect();
      let next: View | null = null;
      if (app && topDock && bottomDock && edgeDock && floorDock) {
        for (const c of list) {
          const found = resolve(c.target, app);
          if (found) {
            next = { key: `${c.text}|${JSON.stringify(c.target)}`, text: c.text, appH: app.height, dock: { top: topDock.top - app.top, bottom: bottomDock.top - app.top, edge: edgeDock.top - app.top, floor: floorDock.top - app.top }, ...found };
            break;
          }
        }
      }
      setView((prev) => (same(prev, next) ? prev : next));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [list]);

  const shown = view && view.key !== dismissed ? view : null;
  useLayoutEffect(() => {
    const el = guideRef.current;
    const bubble = el?.querySelector<HTMLElement>(".tut-bubble");
    const bird = el?.querySelector<HTMLElement>(".tut-bird");
    if (!el || !bubble || !bird) return;
    const next = { h: el.offsetHeight, bubbleTop: bubble.offsetTop, headRight: el.offsetLeft + bird.offsetLeft + bird.offsetWidth };
    if ((["h", "bubbleTop", "headRight"] as const).some((k) => Math.abs(next[k] - shape[k]) > 0.5)) setShape(next);
  });

  const place = shown ? placeGuide(shown, shape) : null;
  const arrow = shown && place ? arrowSide(shown, place, shape) : null;
  const happy = shown?.text === "go_home" || shown?.text === "gift_take";
  return (
    <div className="tut-layer" ref={layerRef} data-mark={mark}>
      <span className="tut-dock at-top" ref={topDockRef} />
      <span className="tut-dock at-bottom" ref={bottomDockRef} />
      <span className="tut-dock at-edge" ref={edgeDockRef} />
      <span className="tut-dock at-floor" ref={floorDockRef} />
      {shown?.rect && <Mark key={shown.key} view={shown} arrow={arrow} />}
      {shown && place && (
        <div className={place.top ? "tut-guide at-top" : "tut-guide"} ref={guideRef} style={{ top: place.y }}>
          {/* ключ по реплике: на каждую новую подсказку портрет кивает заново */}
          <span className={happy ? "tut-bird happy" : "tut-bird"} key={shown.key}>
            <span className="tut-medal" />
            <PetrosPortrait happy={happy} talkKey={shown.key} />
          </span>
          <button type="button" className="tut-bubble" aria-label={`${t("tutorial_ui.guide_name")}: ${t(`tutorial_ui.${shown.text}` as never)}. ${t("tutorial_ui.dismiss")}`} onClick={() => setDismissed(shown.key)}>
            <b className="tut-name">{t("tutorial_ui.guide_name")}</b>
            <span className="tut-text" key={shown.text}>{t(`tutorial_ui.${shown.text}` as never)}</span>
          </button>
        </div>
      )}
    </div>
  );
}
