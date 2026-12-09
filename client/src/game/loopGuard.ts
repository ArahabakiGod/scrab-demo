import * as Phaser from "phaser";


const LOG_EVERY_MS = 2000;

let installed = false;

export function guardGameLoop() {
  if (installed) return;
  installed = true;
  const proto = Phaser.Game.prototype as unknown as { step: (time: number, delta: number) => void };
  const original = proto.step;
  const seen = new Map<string, number>();
  proto.step = function (this: unknown, time: number, delta: number) {
    try {
      original.call(this, time, delta);
    } catch (e) {
      const key = e instanceof Error ? e.message : String(e);
      const now = performance.now();
      if (now - (seen.get(key) ?? -Infinity) >= LOG_EVERY_MS) {
        seen.set(key, now);
        console.error("[loop] ошибка в кадре, цикл продолжен", e);
      }
    }
  };
}
