import type { HomeState, Placement } from "@scrab/shared/home";
import { useGame } from "../state/store";
import { useHomeEdit } from "../state/homeEdit";
import { useHub } from "../state/hub";
import { useCloudCurtain } from "../state/cloudCurtain";
import { cueAge, markCue } from "./audioCore";
import {
  bookOpen, cloudsClose, cloudsOpen, drop, editDone, editOpen, flip, layer, levelUp, lift, mapUnroll, pinTap, rotate, gemChime, selectTick, shopBell, stash, tap, workshopKnock,
  volumePreview, type DropSurface, type TapKind,
} from "./uiSfx";

const SILENT = ".dig-ui, .trade-btn, .shop-price, .j-claim, .merchant-btn, .home-card, .home-editor-done, .home-mode-chips, .home-layers-menu, [data-sfx='off']";
const BUTTON_SOUNDS: [string, TapKind][] = [
  [".close-x, .trade-close, .journal-close", "close"],
  ["[role='tab'], .journal-tab, .j-card, .j-back", "tab"],
  [".btn-primary", "confirm"],
  [".btn-danger", "danger"],
];
const CUE_COVERS_MS = 120;
const LEVEL_UP_DELAY_MS = 900;

const cue = (play: () => void) => {
  markCue();
  play();
};

function buttonSound(el: HTMLElement): TapKind | null {
  const own = el.dataset.sfx;
  if (own) return own === "off" ? null : (own as TapKind);
  if (el.closest(SILENT)) return null;
  if (el.classList.contains("toggle-btn") && el.getAttribute("role") !== "tab") return el.getAttribute("aria-pressed") === "true" ? "off" : "on";
  for (const [selector, kind] of BUTTON_SOUNDS) if (el.matches(selector)) return kind;
  return "soft";
}

function installButtonSounds() {
  document.addEventListener(
    "click",
    (e) => {
      const el = (e.target as Element | null)?.closest?.("button, [role='button']") as HTMLElement | null;
      if (!el || (el as HTMLButtonElement).disabled) return;
      const kind = buttonSound(el);
      if (!kind) return;
      window.setTimeout(() => {
        if (cueAge() > CUE_COVERS_MS) tap(kind);
      }, 0);
    },
    true,
  );
}

function surfaceOf(p: Placement): DropSurface {
  switch (p.on.kind) {
    case "slot":
      return "slot";
    case "wall":
      return "wall";
    case "shelf":
    case "item":
      return "wood";
    default:
      return "floor";
  }
}

function placements(home: HomeState | undefined): Map<string, Placement> {
  const map = new Map<string, Placement>();
  if (!home) return map;
  for (const [homeId, layout] of Object.entries(home.layouts)) for (const p of layout.items) map.set(`${homeId}/${p.uid}`, p);
  return map;
}

function homeChanged(prev: Map<string, Placement>, next: Map<string, Placement>) {
  const added = [...next.keys()].filter((k) => !prev.has(k));
  if (added.length > 0) return cue(() => drop(surfaceOf(next.get(added[0]!)!)));
  if ([...prev.keys()].some((k) => !next.has(k))) return cue(stash);
  for (const [k, p] of next) {
    const was = prev.get(k);
    if (!was || was === p) continue;
    if (JSON.stringify(was.on) !== JSON.stringify(p.on) || was.x !== p.x || was.y !== p.y || was.mode !== p.mode) return cue(() => drop(surfaceOf(p)));
    if (was.angle !== p.angle || was.scale !== p.scale) return cue(rotate);
    if (was.lit !== p.lit) return cue(() => tap(p.lit === false ? "off" : "on"));
    if (was.flip !== p.flip) return cue(flip);
    if (was.z !== p.z) return cue(() => layer(p.z > was.z));
  }
}

let installed = false;

export function installSoundCues(): void {
  if (installed) return;
  installed = true;
  installButtonSounds();

  useGame.subscribe((s, prev) => {
    if (s.journalOpen && !prev.journalOpen) cue(bookOpen);
    if (s.tradeOpen && !prev.tradeOpen) cue(shopBell);
    if (s.workshopOpen && !prev.workshopOpen) cue(workshopKnock);
    if (s.shopSection && !prev.shopSection) cue(gemChime);
    if (s.screen === "hub" && prev.screen === "home") cue(mapUnroll);
    const level = s.save?.crab.level;
    const was = prev.save?.crab.level;
    if (level !== undefined && was !== undefined && level > was && s.save?.player.uuid === prev.save?.player.uuid) window.setTimeout(levelUp, LEVEL_UP_DELAY_MS);
    if (s.settings !== prev.settings) {
      if (s.settings.sound && !prev.settings.sound) tap("on");
      else if (s.settings.soundVolume !== prev.settings.soundVolume) volumePreview();
    }
  });

  useHub.subscribe((s, prev) => {
    if (s.selected && s.selected !== prev.selected) cue(pinTap);
  });

  useCloudCurtain.subscribe((s, prev) => {
    if (s.phase === "closed" && prev.phase !== "closed") cue(cloudsClose);
    if (s.phase === "open" && prev.phase !== "open") cue(cloudsOpen);
  });

  useHomeEdit.subscribe((s, prev) => {
    if (s.editing !== prev.editing) return cue(s.editing ? editOpen : editDone);
    if (s.draft && prev.draft && s.draft.home !== prev.draft.home) return homeChanged(placements(prev.draft.home), placements(s.draft.home));
    if ((s.picked && s.picked !== prev.picked) || (s.drag && !prev.drag)) return cue(lift);
    if (s.selected && s.selected !== prev.selected && cueAge() > CUE_COVERS_MS * 2) cue(selectTick);
  });
}
