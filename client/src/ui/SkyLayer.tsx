import { useEffect, useRef } from "react";
import { computeLook } from "../game/look";
import { DENSITY, FIREFLY, weatherFx } from "../game/weatherFx";
import { allLights } from "../game/lights";
import { LAMP } from "../game/lightLook";
import { ease, frostRadial, hazeAlphas, lightRadials, liveSky, radialCss, rgbCss, saturateCss, shownOf, SOFT, toneMatrix, toneOf, type Radial } from "../game/skyTone";
import { useGame } from "../state/store";
import { useLookOverride, useWorldNow } from "../state/world";

const LIGHT_EASE = 0.8;
if (import.meta.env?.DEV) Object.assign(window, { __skySoft: SOFT });

function buildFlies(box: HTMLElement, n: number): number[] {
  box.replaceChildren();
  const w = box.clientWidth;
  const h = box.clientHeight;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const ks: number[] = [];
  for (let i = 0; i < Math.round(n); i++) {
    const fly = document.createElement("i");
    const st = fly.style;
    st.left = `${rnd(0, w).toFixed(0)}px`;
    st.top = `${rnd(0, h).toFixed(0)}px`;
    st.setProperty("--w-time", `${rnd(FIREFLY.wanderTime[0]!, FIREFLY.wanderTime[1]!).toFixed(1)}s`);
    st.setProperty("--w-delay", `${(-rnd(0, 10)).toFixed(1)}s`);
    for (const k of ["a", "b", "c"]) {
      st.setProperty(`--${k}x`, `${rnd(-FIREFLY.wander, FIREFLY.wander).toFixed(0)}px`);
      st.setProperty(`--${k}y`, `${rnd(-FIREFLY.wander, FIREFLY.wander).toFixed(0)}px`);
    }
    st.setProperty("--b-time", `${rnd(FIREFLY.blinkTime[0]!, FIREFLY.blinkTime[1]!).toFixed(1)}s`);
    st.setProperty("--b-delay", `${(-rnd(0, 4)).toFixed(1)}s`);
    st.setProperty("--size", `${FIREFLY.glow}px`);
    fly.appendChild(document.createElement("b"));
    box.appendChild(fly);
    ks.push(Math.random());
  }
  return ks;
}

function paintRadials(box: HTMLElement, list: Radial[], css: string[]) {
  while (box.children.length < list.length) box.appendChild(document.createElement("i"));
  for (let i = 0; i < box.children.length; i++) {
    const el = box.children[box.children.length - 1 - i] as HTMLElement;
    const g = list[i];
    const next = g ? `left:${Math.round(g.x - g.rx)}px;top:${Math.round(g.y - g.ry)}px;width:${Math.round(g.rx * 2)}px;height:${Math.round(g.ry * 2)}px;background:${radialCss({ ...g, x: g.rx, y: g.ry })}` : "display:none";
    if (css[i] !== next) {
      css[i] = next;
      el.style.cssText = next;
    }
  }
}

export function SkyLayer() {
  const screen = useGame((s) => s.screen);
  const { hour, weather } = useWorldNow();
  const look = computeLook(hour, weather, screen);

  const rootRef = useRef<HTMLDivElement>(null);
  const fliesRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const lightRef = useRef<HTMLDivElement>(null);
  const toneRef = useRef<SVGFEColorMatrixElement>(null);
  const hazeRef = useRef<HTMLDivElement>(null);
  const frostRef = useRef<HTMLDivElement>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  const snapRef = useRef(true);
  useEffect(() => useLookOverride.subscribe(() => (snapRef.current = true)), []);
  useEffect(() => {
    snapRef.current = true;
  }, [screen]);

  useEffect(() => {
    const root = rootRef.current!;
    const stage = root.parentElement?.querySelector<HTMLElement>(".game-canvas") ?? null;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fx = weatherFx;
    let origin = root.getBoundingClientRect();
    const flies = fliesRef.current!;
    let flyK: number[] = [];
    let flyShown = -1;
    const resize = () => {
      origin = root.getBoundingClientRect();
      flyK = buildFlies(flies, DENSITY.fireflies * ((root.clientWidth * root.clientHeight) / 100_000));
      flyShown = -1;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(root);

    let shown = shownOf(lookRef.current);
    let last = performance.now();
    let raf = 0;
    const styles = new Map<HTMLElement, string>();
    const put = (el: HTMLElement | null, css: string) => {
      if (!el || styles.get(el) === css) return;
      styles.set(el, css);
      el.style.cssText = css;
    };
    const lightCss: string[] = [];
    let toneCss = "";
    let toneValues = "";

    const loop = (t: number) => {
      const dt = (t - last) / 1000;
      last = t;
      const l = lookRef.current;
      fx.setTargets({ ...l.fx, fireflies: l.fireflies, lightning: l.fx.lightning && !calm.matches });
      if (snapRef.current) {
        shown = shownOf(l);
        fx.snap();
        snapRef.current = false;
      } else ease(shown, shownOf(l), Math.min(1, dt * LIGHT_EASE));
      fx.frame(dt);
      const hidden = "display:none";
      const flash = fx.flashAlpha;
      put(flashRef.current, flash > 0 ? `opacity:${flash.toFixed(3)}` : hidden);
      const ff = fx.amt.fireflies;
      if (Math.abs(ff - flyShown) > 0.004) {
        flyShown = ff;
        flies.style.display = ff < 0.004 ? "none" : "";
        for (let i = 0; i < flyK.length; i++) (flies.children[i] as HTMLElement).style.opacity = String(Math.max(0, Math.min(1, (ff - flyK[i]!) * 12)));
      }

      liveSky.shown = shown;
      liveSky.step = Math.floor(t / LAMP.flickerMs);
      const tone = toneOf(shown, l.pool.r, root.clientWidth, root.clientHeight);
      const tint = tone.base ? "url(#sky-tone)" : "";
      const filter = [saturateCss(tone), tint].filter(Boolean).join(" ") || "none";
      if (stage && filter !== toneCss) {
        toneCss = filter;
        stage.style.filter = filter;
      }
      if (tone.base) {
        const values = toneMatrix(tone.base);
        if (values !== toneValues) {
          toneValues = values;
          toneRef.current?.setAttribute("values", values);
        }
      }
      const radials = lightRadials(l, shown, allLights(), origin, liveSky.step, root.clientWidth, root.clientHeight);
      put(lightRef.current, radials.length === 0 ? hidden : "");
      if (radials.length > 0 || lightCss.length > 0) {
        paintRadials(lightRef.current!, radials, lightCss);
        if (radials.length === 0) lightCss.length = 0;
      }
      const haze = hazeAlphas(shown);
      put(hazeRef.current, !haze ? hidden : `background:linear-gradient(to bottom, ${rgbCss(haze.color, haze.top)}, ${rgbCss(haze.color, haze.bottom)})`);
      const frost = frostRadial(shown, root.clientWidth, root.clientHeight);
      put(frostRef.current, !frost ? hidden : `background:${radialCss(frost)}`);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      flies.replaceChildren();
      if (stage) stage.style.filter = "";
    };
  }, []);

  return (
    <>
      {/* цвет света как матрица на контейнер холста (sRGB: умножение в тех же числах, что считал слой света раньше) */}
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
        <filter id="sky-tone" colorInterpolationFilters="sRGB">
          <feColorMatrix ref={toneRef} type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" />
        </filter>
      </svg>
      <div className="sky" ref={rootRef} aria-hidden="true">
        <div className="sky-light" ref={lightRef} />
        <div className="sky-haze" ref={hazeRef} />
        <div className="sky-frost" ref={frostRef} />
        <div className="sky-flies" ref={fliesRef} />
        <div className="sky-flash" ref={flashRef} />
      </div>
    </>
  );
}
