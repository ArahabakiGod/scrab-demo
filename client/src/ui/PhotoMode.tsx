import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { progressionData } from "@scrab/shared/data";
import { currentGame } from "../game/lifecycle";
import { uiTap } from "../game/sfx";
import { shutter } from "../game/uiSfx";
import { seedPhoto, myUuid } from "../state/photos";
import { usePhotoMode } from "../state/photoMode";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { CloseButton } from "./CloseButton";
import { IconButton } from "./IconButton";
import { toast, toastOutcome } from "./outcome";
import { PhotoAlbum } from "./PhotoAlbum";
import { PhotoViewer } from "./PhotoViewer";
import { blobToBase64, encodePhoto, shootFrame } from "./photoCapture";
import { FRAME_FULL, moveBox, scaleBox, type FrameBox, type Handle } from "./photoFrame";
import "./photo.css";
import { UiIcon } from "./UiIcon";
import { useT } from "./useT";

const POLAROID = {
  eject: 450,
  develop: 800,
  developAt: 0.6,
  hold: 1000,
  fly: 550,
  flyScale: 0.18,
  flyTurn: 3,
  pulse: 420,
  pulseScale: 1.22,
  reducedHold: 1600,
};
const POLAROID_TILT = -3;
const POLAROID_FROM = 60;
const HINT_MS = 6000;
const CORNERS: Handle[] = ["tl", "tr", "bl", "br"];
const EDGES: Handle[] = ["t", "b", "l", "r"];

function reducedMotion(): boolean {
  if (useGame.getState().settings.itemAnims === false) return true;
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

export function PhotoButton({ size = 30 }: { size?: number }) {
  const t = useT();
  return (
    <IconButton
      icon="camera"
      label={t("photo_ui.camera")}
      size={size}
      onClick={() => {
        uiTap();
        usePhotoMode.getState().enter();
      }}
    />
  );
}

export function PhotoStatusButton({ size = 24 }: { size?: number }) {
  const t = useT();
  return (
    <button
      type="button"
      className="hud-status-gear hud-status-camera"
      aria-label={t("photo_ui.camera")}
      title={t("photo_ui.camera")}
      onClick={() => {
        uiTap();
        usePhotoMode.getState().enter();
      }}
    >
      <UiIcon name="camera" size={size} />
    </button>
  );
}

function Polaroid({ blob, label, albumRef, onOpen, onDone }: { blob: Blob; label: string; albumRef: RefObject<HTMLElement | null>; onOpen: () => void; onDone: () => void }) {
  const root = useRef<HTMLButtonElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const fog = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  useLayoutEffect(() => {
    const el = root.current;
    if (!url || !el) return;
    if (reducedMotion()) {
      el.style.opacity = "1";
      if (fog.current) fog.current.style.display = "none";
      const id = window.setTimeout(() => done.current(), POLAROID.reducedHold);
      return () => window.clearTimeout(id);
    }
    const P = POLAROID;
    const developEnd = Math.max(P.eject, P.eject * P.developAt + P.develop);
    const holdEnd = developEnd + P.hold;
    const total = holdEnd + P.fly;
    const a = el.getBoundingClientRect();
    const b = albumRef.current?.getBoundingClientRect();
    const dx = b ? b.left + b.width / 2 - (a.left + a.width / 2) : 0;
    const dy = b ? b.top + b.height / 2 - (a.top + a.height / 2) : 200;
    const rest = `translate(0px, 0px) rotate(${POLAROID_TILT}deg) scale(1)`;
    const fly = el.animate(
      [
        { offset: 0, opacity: 0, transform: `translate(0px, ${POLAROID_FROM}px) rotate(0deg) scale(0.92)`, easing: "cubic-bezier(0.2, 0.8, 0.3, 1.15)" },
        { offset: P.eject / total, opacity: 1, transform: rest },
        { offset: holdEnd / total, opacity: 1, transform: rest, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)" },
        { offset: 1, opacity: 0.3, transform: `translate(${dx}px, ${dy}px) rotate(${POLAROID_TILT * P.flyTurn}deg) scale(${P.flyScale})` },
      ],
      { duration: total, fill: "both" },
    );
    const develop = { duration: P.develop, delay: P.eject * P.developAt, fill: "both" as const, easing: "ease-in" };
    const f1 = fog.current?.animate([{ opacity: 1 }, { opacity: 0 }], develop);
    const f2 = img.current?.animate([{ filter: "grayscale(1) contrast(0.7) brightness(1.5)" }, { filter: "none" }], develop);
    fly.onfinish = () => {
      albumRef.current?.animate([{ transform: "scale(1)" }, { transform: `scale(${P.pulseScale})`, offset: 0.4 }, { transform: "scale(1)" }], { duration: P.pulse, easing: "ease-out" });
      done.current();
    };
    return () => {
      fly.cancel();
      f1?.cancel();
      f2?.cancel();
    };
  }, [url, albumRef]);

  return (
    <button ref={root} type="button" className="photo-polaroid" aria-label={label} title={label} onClick={onOpen} style={{ opacity: 0 }}>
      <span className="photo-polaroid-pic">
        {url && <img ref={img} src={url} alt="" draggable={false} />}
        <span ref={fog} className="photo-polaroid-fog" />
      </span>
    </button>
  );
}

function Shooting() {
  const t = useT();
  const frameRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<FrameBox>(FRAME_FULL);
  const drag = useRef<{ handle: Handle | "move"; box: FrameBox; x: number; y: number } | null>(null);
  const [hint, setHint] = useState(true);
  useEffect(() => {
    const id = window.setTimeout(() => setHint(false), HINT_MS);
    return () => window.clearTimeout(id);
  }, []);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(0);
  const [fresh, setFresh] = useState<{ key: number; id: string; blob: Blob } | null>(null);
  const albumRef = useRef<HTMLSpanElement>(null);
  const count = useGame((s) => s.save?.photos?.length ?? 0);
  const exit = () => usePhotoMode.getState().exit();
  useEffect(() => {
    const game = currentGame();
    if (!game) return;
    game.input.enabled = false;
    return () => {
      game.input.enabled = true;
    };
  }, []);
  useBack(true, exit);

  const grab = (e: ReactPointerEvent<HTMLElement>, handle: Handle | "move") => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { handle, box, x: e.clientX, y: e.clientY };
    setHint(false);
  };
  const dragTo = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    const r = modeRef.current?.getBoundingClientRect();
    if (!d || !r) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    setBox(d.handle === "move" ? moveBox(d.box, dx, dy, r.width, r.height) : scaleBox(d.box, d.handle, dx, dy, r.width, r.height));
  };
  const drop = () => {
    drag.current = null;
  };
  const handlers = { onPointerMove: dragTo, onPointerUp: drop, onPointerCancel: drop };

  const shoot = async () => {
    const frame = frameRef.current;
    if (!frame || busy) return;
    const { max, width, max_kb } = progressionData.home_fun.photos;
    if (count >= max) {
      toast(t("photo_ui.full"));
      usePhotoMode.getState().openAlbum();
      return;
    }
    setBusy(true);
    shutter();
    setFlash((n) => n + 1);
    try {
      const canvas = await shootFrame(frame.getBoundingClientRect(), width);
      const blob = await encodePhoto(canvas, max_kb);
      const { outcome, id } = await useGame.getState().uploadPhoto(await blobToBase64(blob));
      if (outcome === "ok" && id) {
        seedPhoto(myUuid(), id, blob);
        setFresh({ key: Date.now(), id, blob });
      } else {
        toastOutcome(outcome);
        if (outcome === "photo_limit") usePhotoMode.getState().openAlbum();
      }
    } catch {
      toast(t("photo_ui.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="photo-mode" ref={modeRef}>
      <div className="photo-block" />
      <div
        className="photo-frame"
        ref={frameRef}
        data-full={(box.w >= 0.999 && box.h >= 0.999) || undefined}
        style={{ left: `${box.left * 100}%`, top: `${box.top * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
      >
        <i className="photo-body" onPointerDown={(ev) => grab(ev, "move")} {...handlers} />
        {EDGES.map((e) => (
          <i key={e} className={`photo-edge ${e}`} onPointerDown={(ev) => grab(ev, e)} {...handlers} />
        ))}
        {CORNERS.map((c) => (
          <i key={c} className={`photo-corner ${c}`} aria-label={t("photo_ui.frame")} onPointerDown={(ev) => grab(ev, c)} {...handlers} />
        ))}
      </div>
      {fresh && (
        <Polaroid
          key={fresh.key}
          blob={fresh.blob}
          label={t("photo_ui.saved")}
          albumRef={albumRef}
          onOpen={() => {
            uiTap();
            usePhotoMode.getState().view(myUuid(), fresh.id);
            setFresh(null);
          }}
          onDone={() => setFresh(null)}
        />
      )}
      {hint && <p className="photo-hint">{t("photo_ui.hint")}</p>}
      {flash > 0 && <div key={flash} className="photo-flash" />}
      <div className="photo-top">
        <CloseButton inline onClick={exit} />
      </div>
      <div className="photo-bottom">
        <span ref={albumRef} className="photo-album-btn">
          <IconButton icon="pack" label={t("photo_ui.album")} badge={count} onClick={() => usePhotoMode.getState().openAlbum()} />
        </span>
        <span className="photo-shutter">
          <IconButton icon="camera" label={t("photo_ui.shutter")} primary disabled={busy} size={44} onClick={() => void shoot()} />
        </span>
        <span className="photo-bottom-gap" />
      </div>
    </div>
  );
}

export function PhotoLayer() {
  const active = usePhotoMode((s) => s.active);
  const album = usePhotoMode((s) => s.album);
  const viewer = usePhotoMode((s) => s.viewer);
  const close = usePhotoMode.getState();
  return (
    <>
      {active && <Shooting />}
      {album && <PhotoAlbum pick={album.pick ?? undefined} onClose={close.closeAlbum} />}
      {viewer && <PhotoViewer owner={viewer.owner} id={viewer.id} onClose={close.closeViewer} />}
    </>
  );
}
