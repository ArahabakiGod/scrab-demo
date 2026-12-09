import type * as Phaser from "phaser";
import { exitApp, isNative } from "../platform/app";
import { closeAudio } from "./audioCore";

let game: Phaser.Game | null = null;

export function registerGame(g: Phaser.Game | null): void {
  game = g;
}

export function currentGame(): Phaser.Game | null {
  return game;
}

export async function quitGame(): Promise<void> {
  if (!isNative) return void (await exitApp());
  game?.destroy(true);
  game = null;
  closeAudio();
  await exitApp();
}
