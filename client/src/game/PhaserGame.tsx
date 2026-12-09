import { useEffect, useRef } from "react";
import * as Phaser from "phaser";
import { useGame, type Screen } from "../state/store";
import { useLayout } from "../ui/layout";
import { registerGame } from "./lifecycle";
import { guardGameLoop } from "./loopGuard";
import { DigSite } from "./scenes/DigSite";
import { Home } from "./scenes/Home";
import { HubMap } from "./scenes/HubMap";
import { Weather } from "./scenes/Weather";
import { GAME_HEIGHT, GAME_WIDTH } from "./theme";

const SCENE_BY_SCREEN: Record<Screen, string> = {
  home: "Home",
  hub: "HubMap",
  dig: "DigSite",
};

const OVERLAY_SCENE = "Weather";

function gameSizeFor(): { w: number; h: number } {
  const { app } = useLayout.getState();
  if (app.w === 0 || app.h === 0) return { w: GAME_WIDTH, h: GAME_HEIGHT };
  const k = GAME_WIDTH / Math.min(app.w, app.h);
  return { w: Math.round(app.w * k), h: Math.round(app.h * k) };
}

function applyGameSize(game: Phaser.Game) {
  const { w, h } = gameSizeFor();
  game.scale.getParentBounds();
  if (game.scale.width !== w || game.scale.height !== h) game.scale.setGameSize(w, h);
  else game.scale.refresh();
}

export function PhaserGame() {
  const containerRef = useRef<HTMLDivElement>(null);
  const screen = useGame((s) => s.screen);
  const gameRef = useRef<Phaser.Game | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    guardGameLoop();
    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: containerRef.current,
      transparent: true,
      audio: { noAudio: true },
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
        width: GAME_WIDTH,
        height: GAME_HEIGHT,
      },
      scene: [new Phaser.Scene({ key: "Boot" }), Home, HubMap, DigSite, Weather],
    });
    gameRef.current = game;
    registerGame(game);
    if (import.meta.env.DEV || import.meta.env.VITE_PROBE || import.meta.env.VITE_PERF) Object.assign(window, { __scrabGame: game });
    return () => {
      game.destroy(true);
      gameRef.current = null;
      registerGame(null);
    };
  }, []);

  useEffect(() => {
    const game = gameRef.current;
    if (!game) return;
    const target = SCENE_BY_SCREEN[screen];
    const switchScene = () => {
      const targetStatus = game.scene.getScene(target)?.sys.settings.status ?? Phaser.Scenes.PENDING;
      const targetStarted = targetStatus >= Phaser.Scenes.START && targetStatus <= Phaser.Scenes.RUNNING;
      for (const s of game.scene.getScenes(false)) {
        const status = s.sys.settings.status;
        if (s.scene.key !== target && s.scene.key !== OVERLAY_SCENE && status >= Phaser.Scenes.INIT && status <= Phaser.Scenes.SLEEPING) game.scene.stop(s.scene.key);
      }
      applyGameSize(game);
      if (!targetStarted) game.scene.start(target);
      if (!game.scene.isActive(OVERLAY_SCENE)) game.scene.start(OVERLAY_SCENE);
    };
    if (game.isBooted) switchScene();
    else game.events.once(Phaser.Core.Events.READY, switchScene);
    return () => {
      game.events.off(Phaser.Core.Events.READY, switchScene);
    };
  }, [screen]);

  const app = useLayout((s) => s.app);
  useEffect(() => {
    const game = gameRef.current;
    if (game?.isBooted) applyGameSize(game);
  }, [app, screen]);

  const lang = useGame((s) => s.lang);
  useEffect(() => {
    const game = gameRef.current;
    if (!game?.isBooted) return;
    for (const s of game.scene.getScenes(true)) s.scene.restart();
  }, [lang]);

  return <div ref={containerRef} className="game-canvas" />;
}
