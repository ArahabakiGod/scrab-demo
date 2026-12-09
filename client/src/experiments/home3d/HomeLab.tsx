import { useEffect, useMemo, useRef, useState } from "react";
import {
  homeLabData as DATA,
  type LabItem,
  type LabMode,
  type LabSurface,
  type HomeLabData,
} from "@scrab/shared/data";
import {
  createHomeSpace,
  type LabPose,
  type SpaceError,
} from "@scrab/shared/home-space";
import { ck, resolveLanguage, switchLanguage, t } from "../../i18n";
import { loadSettings } from "../../state/local";
import { artUrl } from "../../game/artUrl";
import { HomeLabScene } from "./scene";
import { HomeJoystick } from "./joystick";
import "./home-lab.css";

const HISTORY_LIMIT = 40;
const ITEM_ORDER: LabItem[] = [
  "table",
  "chair",
  "bottle",
  "bucket",
  "rug",
  "frame",
];
const MODE_KEYS = {
  stand: "home_lab.stand",
  lay: "home_lab.lay",
  hang: "home_lab.hang",
} as const;
const SURFACE_KEYS = {
  floor: "home_lab.floor",
  table: "home_lab.table",
  shelf: "home_lab.shelf",
  wall: "home_lab.wall",
} as const;

export default function HomeLab({
  standalone = false,
  data = DATA,
  homeId,
  onBack,
  controls = "tap",
}: {
  standalone?: boolean;
  data?: HomeLabData;
  homeId?: string;
  onBack?: () => void;
  controls?: "tap" | "joystick";
}) {
  const space = useMemo(() => createHomeSpace(data), [data]);
  const {
    availableSurfaces,
    initialHomeLab,
    replacePose,
    switchLabSurface,
    validateHomeLab,
  } = space;
  const [walking, setWalking] = useState(!!homeId);
  const [walkBlocked, setWalkBlocked] = useState(false);
  const mount = useRef<HTMLDivElement>(null);
  const scene = useRef<HomeLabScene | null>(null);
  const [layout, setLayout] = useState(initialHomeLab);
  const [selected, setSelected] = useState<LabItem | null>("bottle");
  const [history, setHistory] = useState<LabPose[][]>([]);
  const [error, setError] = useState<SpaceError | null>(null);
  const [dragging, setDragging] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [, setLanguageVersion] = useState(0);
  const rotationBefore = useRef<LabPose[] | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  useEffect(() => {
    let active = true;
    void loadSettings()
      .then((s) => switchLanguage(resolveLanguage(s.language)))
      .then(() => {
        if (active) setLanguageVersion((v) => v + 1);
      });
    return () => {
      active = false;
    };
  }, []);

  function commit(next: LabPose[]) {
    if (JSON.stringify(next) === JSON.stringify(layoutRef.current)) return;
    const before = layoutRef.current;
    setHistory((past) => [...past.slice(-(HISTORY_LIMIT - 1)), before]);
    layoutRef.current = next;
    setLayout(next);
    setError(null);
  }
  const commitRef = useRef(commit);
  commitRef.current = commit;

  useEffect(() => {
    if (!mount.current) return;
    let instance: HomeLabScene | null = null;
    try {
      instance = new HomeLabScene(
        mount.current,
        layoutRef.current,
        {
          select: (id) => {
            setSelected(id);
            setError(null);
          },
          commit: (next) => commitRef.current(next),
          preview: (reason, moving) => {
            setError(reason);
            setDragging(moving);
          },
          failed: () => setFailed(true),
          blocked: setWalkBlocked,
        },
        { data, homeId, walking: !!homeId },
      );
      scene.current = instance;
      const look = new URLSearchParams(window.location.search).get("look");
      if (import.meta.env.DEV && look !== null && /^\d$/.test(look))
        instance.setLook(Number(look));
      if (import.meta.env.DEV) Object.assign(window, { __homeLab: instance });
      setReady(true);
    } catch (cause) {
      console.error("Home lab renderer", cause);
      setFailed(true);
    }
    return () => {
      instance?.dispose();
      scene.current = null;
      if (import.meta.env.DEV) Reflect.deleteProperty(window, "__homeLab");
    };
  }, [data, homeId]);

  useEffect(() => {
    scene.current?.update(layout, selected);
  }, [layout, selected, ready]);
  useEffect(() => {
    scene.current?.setWalking(walking);
    setWalkBlocked(false);
  }, [walking, ready]);

  const pose = layout.find((p) => p.id === selected);
  const def = selected ? data.items[selected] : null;
  const itemName = def ? t(ck.item(def.itemId, "name")) : "";

  function chooseSurface(surface: LabSurface, mode?: LabMode) {
    if (!selected) return;
    const next = switchLabSurface(layout, selected, surface, mode);
    if (next) commit(next);
    else setError("unsupported");
  }
  function chooseMode(mode: LabMode) {
    if (!pose) return;
    const surface =
      mode === "hang"
        ? "wall"
        : pose.surface === "wall"
          ? "floor"
          : pose.surface;
    const next = replacePose(layout, {
      ...pose,
      mode,
      surface,
      angle: mode === "hang" ? 0 : pose.angle,
    });
    if (validateHomeLab(next).ok) commit(next);
    else chooseSurface(surface, mode);
  }
  function rotate(angle: number) {
    if (!pose) return;
    if (!rotationBefore.current) rotationBefore.current = layout;
    const next = replacePose(layoutRef.current, { ...pose, angle });
    const result = validateHomeLab(next);
    if (result.ok) {
      layoutRef.current = next;
      setLayout(next);
      setError(null);
    } else setError(result.error);
  }
  function finishRotation() {
    const before = rotationBefore.current;
    if (before && JSON.stringify(before) !== JSON.stringify(layoutRef.current))
      setHistory((past) => [...past.slice(-(HISTORY_LIMIT - 1)), before]);
    rotationBefore.current = null;
  }
  function undo() {
    const before = history.at(-1);
    if (!before) return;
    finishRotation();
    layoutRef.current = before;
    setLayout(before);
    setHistory((past) => past.slice(0, -1));
    setError(null);
  }

  return (
    <main
      className={`home-lab${homeId ? " home-lab--game" : ""}`}
      data-mode={walking ? "walk" : "edit"}
    >
      <header className="home-lab__header">
        <div>
          <span className="home-lab__eyebrow">{t("home_lab.eyebrow")}</span>
          <h1>{t("home_lab.title")}</h1>
          {homeId && (
            <span className="home-lab__home">{t(ck.home(homeId, "name"))}</span>
          )}
        </div>
        {onBack ? (
          <button className="home-lab__back" onClick={onBack}>
            {t("home_lab.back")}
          </button>
        ) : (
          !standalone && (
            <a className="home-lab__back" href={import.meta.env.BASE_URL}>
              {t("home_lab.back")}
            </a>
          )
        )}
      </header>
      {homeId && (
        <div
          className="home-lab__modes"
          role="group"
          aria-label={t("home_lab.activity")}
        >
          <button
            aria-pressed={walking}
            onClick={() => {
              finishRotation();
              setWalking(true);
            }}
          >
            {t("home_lab.walk")}
          </button>
          <button aria-pressed={!walking} onClick={() => setWalking(false)}>
            {t("home_lab.decorate")}
          </button>
        </div>
      )}
      <div
        className="home-lab__stage"
        ref={mount}
        aria-label={t("home_lab.scene")}
      >
        <div className="home-lab__note">{t("home_lab.note")}</div>
        {walking && controls === "joystick" && (
          <HomeJoystick onMove={(x, z) => scene.current?.setStick(x, z)} />
        )}
        {failed && (
          <div className="home-lab__failure">
            <p>{t("home_lab.no_webgl")}</p>
            <button onClick={() => window.location.reload()}>
              {t("app.retry")}
            </button>
          </div>
        )}
      </div>
      {walking ? (
        <div className="home-lab__walk-help" role="status">
          {t(
            walkBlocked
              ? "home_lab.walk_blocked"
              : controls === "joystick"
                ? "home_lab.walk_joystick"
                : "home_lab.walk_hint",
          )}
        </div>
      ) : (
        <section className="home-lab__editor" aria-label={t("home_lab.editor")}>
          <div className="home-lab__selection">
            <div>
              <span className="home-lab__eyebrow">
                {t("home_lab.selected")}
              </span>
              <h2>{itemName}</h2>
            </div>
            <div className="home-lab__actions">
              <button
                onClick={undo}
                disabled={!history.length || dragging}
                aria-label={t("home_lab.undo")}
                title={t("home_lab.undo")}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 5 3 10l5 5M4 10h10a6 6 0 0 1 0 12" />
                </svg>
              </button>
              <button
                className="home-lab__reset"
                disabled={dragging}
                onClick={() => commit(initialHomeLab())}
              >
                {t("home_lab.reset")}
              </button>
            </div>
          </div>
          <div className="home-lab__controls">
            <div className="home-lab__control-row">
              <span>{t("home_lab.pose")}</span>
              <div
                className="home-lab__segments"
                role="group"
                aria-label={t("home_lab.pose")}
              >
                {def?.modes.map((mode) => (
                  <button
                    key={mode}
                    disabled={dragging}
                    aria-pressed={pose?.mode === mode}
                    onClick={() => chooseMode(mode)}
                  >
                    {t(MODE_KEYS[mode])}
                  </button>
                ))}
              </div>
            </div>
            <div className="home-lab__control-row">
              <span>{t("home_lab.surface")}</span>
              <div
                className="home-lab__segments"
                role="group"
                aria-label={t("home_lab.surface")}
              >
                {pose &&
                  availableSurfaces(pose.id, pose.mode).map((surface) => (
                    <button
                      key={surface}
                      disabled={dragging}
                      aria-pressed={pose.surface === surface}
                      onClick={() => chooseSurface(surface)}
                    >
                      {surface === "shelf" && space.shelves.length > 1
                        ? t("home_lab.shelf_number", { number: 1 })
                        : surface.startsWith("shelf:")
                          ? t("home_lab.shelf_number", {
                              number: Number(surface.slice(6)) + 1,
                            })
                          : t(
                              SURFACE_KEYS[
                                surface as keyof typeof SURFACE_KEYS
                              ],
                            )}
                    </button>
                  ))}
              </div>
            </div>
            <label className="home-lab__rotation">
              <span>{t("home_lab.rotate")}</span>
              <input
                aria-label={t("home_lab.rotate")}
                type="range"
                min={pose?.mode === "hang" ? -30 : -180}
                max={pose?.mode === "hang" ? 30 : 180}
                step="1"
                value={pose?.angle ?? 0}
                disabled={dragging || !pose}
                onChange={(e) => rotate(Number(e.target.value))}
                onPointerUp={finishRotation}
                onPointerCancel={finishRotation}
                onKeyUp={finishRotation}
                onBlur={finishRotation}
              />
              <output>{Math.round(pose?.angle ?? 0)}°</output>
            </label>
          </div>
          <p
            className={`home-lab__hint${error ? " home-lab__hint--error" : ""}`}
            role="status"
            aria-live="polite"
          >
            {error
              ? t(`home_lab.error_${error}`)
              : dragging
                ? t("home_lab.dragging")
                : t("home_lab.hint")}
          </p>
          <div
            className="home-lab__tray"
            role="group"
            aria-label={t("home_lab.items")}
          >
            {ITEM_ORDER.map((id) => (
              <button
                key={id}
                disabled={dragging}
                aria-pressed={selected === id}
                aria-label={t(ck.item(data.items[id].itemId, "name"))}
                onClick={() => {
                  finishRotation();
                  setSelected(id);
                  setError(null);
                }}
              >
                <img
                  src={artUrl("flat", `item_${data.items[id].itemId}`)}
                  alt=""
                  draggable={false}
                />
                <span>{t(`home_lab.item_${id}`)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
