import { BLINK, IDLE, pickClip, rollSeconds, type ClipPlace } from "./crabClips";
import type { Crab } from "./objects/Crab";

const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export class CrabDirector {
  private place: ClipPlace | null = null;
  private canIdle: () => boolean = () => true;
  private blinkIn = rollSeconds(BLINK.everySec);
  private idleIn = 0;
  private seenEpoch = 0;

  constructor(private crab: Crab) {
    this.seenEpoch = crab.animationEpoch;
  }

  setIdle(place: ClipPlace, canIdle: () => boolean) {
    this.place = place;
    this.canIdle = canIdle;
    this.idleIn = rollSeconds(IDLE[place].everySec);
  }

  update(deltaMs: number) {
    const crab = this.crab;
    if (crab.animationEpoch !== this.seenEpoch) {
      this.seenEpoch = crab.animationEpoch;
      if (this.place) this.idleIn = rollSeconds(IDLE[this.place].everySec);
    }
    if (!crab.visible || reducedMotion()) return;
    const dt = Math.min(deltaMs, 250) / 1000;
    this.blinkIn -= dt;
    this.idleIn -= dt;
    if (!crab.free) return;
    if (this.place && this.idleIn <= 0 && this.canIdle()) {
      const name = pickClip(IDLE[this.place].chances);
      if (name && crab.playClip(name)) return;
      this.idleIn = rollSeconds(IDLE[this.place].everySec);
    }
    if (this.blinkIn <= 0) {
      this.blinkIn = rollSeconds(BLINK.everySec);
      const name = pickClip(BLINK.chances);
      if (name) crab.playClip(name, { blink: true });
    }
  }
}
