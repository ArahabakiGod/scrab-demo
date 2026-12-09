import * as Phaser from "phaser";

export const EventBus = new Phaser.Events.EventEmitter();

export const GameEvents = {
  SceneReady: "scene-ready",
  Toast: "toast",
  ItemCleaned: "item-cleaned",
} as const;
