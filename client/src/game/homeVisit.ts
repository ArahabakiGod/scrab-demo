import * as Phaser from "phaser";
import { VISIT } from "@scrab/shared/visit";
import { ck, t } from "../i18n";
import { useGame } from "../state/store";
import { onEmote, useVisit, type EmoteEvent } from "../state/visit";
import { Crab } from "./objects/Crab";
import { VISIT_EMOTES, pickClip } from "./crabClips";
import { defaultAppearance } from "@scrab/shared/appearance";
import { TextStyle, fitText } from "./theme";

export const VISIT_VIEW = {
  sit: [0.5, 0.62] as const,
  enter: [0.5, 0.9] as const,
  follow: 0.0006,
  moveCm: 0.25,
  lostAlpha: 0.45,
  sleepAlpha: 0.92,
  sleepTilt: 9,
  sleepSquash: 0.9,
  tag: { size: 26, maxWidth: 230, minSize: 14, gap: 6, color: "#fff8e8", stroke: "#5b3a29", strokeWidth: 6 },
};

export const EMOTE_VIEW: Record<string, { anim: "wave" | "dance" | "clap" | "hop" | "shake" | "sink"; mark?: "heart"; ms: number }> = {
  wave: { anim: "wave", ms: 1100 },
  dance: { anim: "dance", ms: 1600 },
  clap_claws: { anim: "clap", ms: 1000 },
  heart: { anim: "hop", mark: "heart", ms: 900 },
  laugh: { anim: "shake", ms: 1000 },
  sleepy: { anim: "sink", ms: 1500 },
  show_item: { anim: "hop", ms: 900 },
  hug: { anim: "hop", mark: "heart", ms: 1100 },
};
const BUBBLE = { fill: 0xfff8e8, line: 0x5b3a29 };
const LABEL = { ms: 1800, size: 24, pad: 10 };

export interface VisitBridge {
  crab: Crab;
  crabPx: number;
  toScreen(cx: number, cy: number): { x: number; y: number };
  toFloor(x: number, y: number): { x: number; y: number };
  floor: readonly [number, number];
  crabScale: number;
  contactSpot(size: number): Phaser.GameObjects.Ellipse;
  itemAt(x: number, y: number): { itemId: string; bounds: Phaser.Geom.Rectangle } | null;
}

type Mode = "none" | "sit" | "sleep" | "live" | "away";

export class VisitLayer {
  private peer: Crab | null = null;
  private spot: Phaser.GameObjects.Ellipse | null = null;
  private peerTag: Phaser.GameObjects.Text | null = null;
  private myTag: Phaser.GameObjects.Text | null = null;
  private zzz: Phaser.GameObjects.Text | null = null;
  private label: Phaser.GameObjects.Container | null = null;
  private mode: Mode = "none";
  private name: string | null = null;
  private sentFor: unknown = null;
  private sentAt = 0;
  private sent: { x: number; y: number } | null = null;
  private emoteTweens = new Map<Crab, Phaser.Tweens.Tween[]>();
  private offEmote: () => void;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly o: VisitBridge,
  ) {
    this.offEmote = onEmote((e) => this.play(e));
    scene.input.on("pointerup", this.onTap, this);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  destroy() {
    this.offEmote();
    this.scene.input.off("pointerup", this.onTap, this);
    this.peer?.destroy();
    this.spot?.destroy();
    this.peerTag?.destroy();
    this.myTag?.destroy();
    this.zzz?.destroy();
    this.label?.destroy();
    this.peer = this.spot = this.peerTag = this.myTag = this.zzz = this.label = null;
    this.emoteTweens.clear();
  }


  update(time: number, delta: number) {
    const v = useVisit.getState();
    const { guest, session } = v;
    let mode: Mode = "none";
    let name: string | null = null;
    if (session?.role === "guest" && guest) {
      mode = session.peerAway ? "away" : "live";
      name = session.peer.name;
    } else if (guest && !guest.npc) {
      mode = guest.hostState === "offline" ? "sleep" : "sit";
      name = guest.host.name;
    } else if (session?.role === "host") {
      mode = "live";
      name = session.peer.name;
    }
    if (mode !== this.mode || name !== this.name) this.setMode(mode, name);

    this.sendOwnPosition(time, session);

    this.myTag?.setVisible(!!session).setPosition(this.o.crab.x, this.o.crab.getBounds().top - VISIT_VIEW.tag.gap);

    const peer = this.peer;
    if (!peer) return;
    peer.setAppearance(session?.peer.appearance ?? guest?.host.appearance ?? defaultAppearance());
    const live = mode === "live";
    if (live) {
      const target = v.peerPos ? this.o.toScreen(v.peerPos.x, v.peerPos.y) : this.o.toScreen(this.o.floor[0] * VISIT_VIEW.enter[0], this.o.floor[1] * VISIT_VIEW.enter[1]);
      const k = 1 - Math.pow(VISIT_VIEW.follow, delta / 1000);
      const dx = target.x - peer.x;
      const dy = target.y - peer.y;
      const moving = Math.hypot(dx, dy) > 3;
      if (moving) peer.step(dx * k, dy * k, time);
      else peer.setPosition(peer.x + dx * k, peer.y + dy * k);
      peer.setAlpha(session?.peerLost ? VISIT_VIEW.lostAlpha : 1);
    }
    peer.setDepth(peer.y);
    this.spot?.setPosition(peer.x, peer.y).setVisible(peer.visible);
    const top = peer.getBounds().top - VISIT_VIEW.tag.gap;
    this.peerTag?.setPosition(peer.x, top);
    this.zzz?.setPosition(peer.x + this.o.crabPx * 0.42, top - 14);
  }

  private sendOwnPosition(time: number, session: unknown) {
    if (!session) {
      this.sentFor = null;
      this.sent = null;
      return;
    }
    const fresh = this.sentFor !== session && this.sentFor === null;
    if (fresh) this.sentFor = session;
    if (!fresh && time - this.sentAt < VISIT.posSendMs) return;
    const p = this.o.toFloor(this.o.crab.x, this.o.crab.y);
    if (!fresh && this.sent && Math.hypot(p.x - this.sent.x, p.y - this.sent.y) < VISIT_VIEW.moveCm) return;
    this.sent = p;
    this.sentAt = time;
    useVisit.getState().sendPos(p.x, p.y);
  }


  private tag(text: string): Phaser.GameObjects.Text {
    const v = VISIT_VIEW.tag;
    const obj = this.scene.add
      .text(0, 0, text, { ...TextStyle, fontSize: `${v.size}px`, fontStyle: "bold", color: v.color, stroke: v.stroke, strokeThickness: v.strokeWidth })
      .setOrigin(0.5, 1)
      .setDepth(99990);
    fitText(obj, v.maxWidth, v.minSize);
    return obj;
  }

  private setMode(mode: Mode, name: string | null) {
    const rebuild = !this.peer || name !== this.name;
    this.mode = mode;
    this.name = name;
    const label = name ?? t("friends.no_name");
    if (mode === "none") {
      this.dropPeer();
      this.myTag?.destroy();
      this.myTag = null;
      return;
    }
    if (rebuild) {
      this.dropPeer();
      const o = this.o;
      const [cw, cd] = o.floor;
      const at = o.toScreen(cw * VISIT_VIEW.sit[0], cd * VISIT_VIEW.sit[1]);
      this.peer = new Crab(this.scene, at.x, at.y, o.crabScale, defaultAppearance());
      this.spot = o.contactSpot(o.crabPx);
      this.peerTag = this.tag(label);
    }
    const peer = this.peer!;
    if (!rebuild && (mode === "sit" || mode === "sleep")) {
      const [cw, cd] = this.o.floor;
      const home = this.o.toScreen(cw * VISIT_VIEW.sit[0], cd * VISIT_VIEW.sit[1]);
      peer.walkTo(home.x, home.y);
    }
    this.myTag?.destroy();
    this.myTag = null;
    if (useVisit.getState().session) {
      this.myTag = this.tag(useGame.getState().save?.crab.name ?? t("friends.no_name"));
    }
    peer.setVisible(mode !== "away");
    this.peerTag?.setVisible(mode !== "away");
    this.spot?.setVisible(mode !== "away");
    const asleep = mode === "sleep";
    peer.shell.setAngle(asleep ? VISIT_VIEW.sleepTilt : 0).setScale(peer.shell.scaleX, asleep ? Math.abs(peer.shell.scaleX) * VISIT_VIEW.sleepSquash : Math.abs(peer.shell.scaleX));
    peer.setAlpha(asleep ? VISIT_VIEW.sleepAlpha : 1);
    this.zzz?.destroy();
    this.zzz = null;
    if (asleep) {
      this.zzz = this.scene.add.text(0, 0, "z z z", { ...TextStyle, fontSize: "28px", fontStyle: "bold", color: "#fff8e8", stroke: "#5b3a29", strokeThickness: 5 }).setOrigin(0.5, 1).setDepth(99991);
      this.scene.tweens.add({ targets: this.zzz, alpha: { from: 1, to: 0.25 }, duration: 1400, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
    }
  }

  private dropPeer() {
    this.peer?.destroy();
    this.spot?.destroy();
    this.peerTag?.destroy();
    this.zzz?.destroy();
    this.peer = this.spot = this.peerTag = this.zzz = null;
  }


  private play(e: EmoteEvent) {
    const crab = e.from === "me" ? this.o.crab : this.peer;
    if (!crab || !crab.visible) return;
    const def = EMOTE_VIEW[e.id];
    if (!def) return;
    this.emoteTweens.get(crab)?.forEach((tw) => tw.stop());
    const clip = pickClip(VISIT_EMOTES[`emote_${e.id}`]?.chances);
    crab.cancelGesture();
    if ((clip && crab.playClip(clip, { force: true })) || (def.anim !== "wave" && crab.playGesture(def.anim, def.ms))) {
      this.emoteTweens.delete(crab);
      if (def.mark === "heart") this.hearts(crab);
      return;
    }
    const shell = crab.shell;
    const base = { angle: 0, x: 0, y: 0, sx: Math.abs(shell.scaleX), sy: Math.abs(shell.scaleY) };
    const reset = () => {
      shell.setAngle(0).setPosition(0, 0).setScale(base.sx, base.sy);
      this.emoteTweens.delete(crab);
    };
    const hop = (h: number) => ({ targets: shell, y: { from: 0, to: -h }, duration: 160, yoyo: true, repeat: 1, ease: "Quad.easeOut" });
    const tweens: Phaser.Tweens.Tween[] = [];
    const add = (cfg: Phaser.Types.Tweens.TweenBuilderConfig) => tweens.push(this.scene.tweens.add(cfg));
    const size = this.o.crabPx;
    switch (def.anim) {
      case "wave":
        add({ targets: shell, angle: { from: -16, to: 16 }, duration: 130, yoyo: true, repeat: Math.round(def.ms / 260), onComplete: reset });
        break;
      case "dance":
        add({ targets: shell, angle: { from: -12, to: 12 }, x: { from: -size * 0.05, to: size * 0.05 }, y: { from: 0, to: -size * 0.12 }, duration: 200, yoyo: true, repeat: Math.round(def.ms / 400), onComplete: reset });
        break;
      case "clap":
        add({ targets: shell, scaleX: base.sx * 1.14, scaleY: base.sy * 0.86, duration: 110, yoyo: true, repeat: Math.round(def.ms / 220), onComplete: reset });
        break;
      case "shake":
        add({ targets: shell, angle: { from: -6, to: 6 }, y: { from: 0, to: -size * 0.05 }, duration: 70, yoyo: true, repeat: Math.round(def.ms / 140), onComplete: reset });
        break;
      case "sink":
        add({ targets: shell, y: size * 0.1, angle: 10, duration: def.ms / 2, yoyo: true, ease: "Sine.easeInOut", onComplete: reset });
        break;
      case "hop":
        add({ ...hop(size * 0.22), onComplete: reset });
        break;
    }
    this.emoteTweens.set(crab, tweens);
    if (def.mark === "heart") this.hearts(crab);
  }

  private hearts(crab: Crab) {
    const s = this.scene;
    for (let i = 0; i < 3; i++) {
      const g = s.add.graphics().setDepth(99994);
      const r = this.o.crabPx * (0.07 + 0.02 * (i % 2));
      g.fillStyle(0xe8554a, 1).lineStyle(3, 0x8f2a24, 1).beginPath();
      for (let a = 0; a <= 32; a++) {
        const th = (a / 32) * Math.PI * 2;
        const x = 16 * Math.sin(th) ** 3;
        const y = -(13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th));
        if (a === 0) g.moveTo((x * r) / 16, (y * r) / 16);
        else g.lineTo((x * r) / 16, (y * r) / 16);
      }
      g.closePath().fillPath().strokePath();
      g.setPosition(crab.x + (i - 1) * this.o.crabPx * 0.22, crab.getBounds().top);
      s.tweens.add({ targets: g, y: g.y - this.o.crabPx * 0.7, alpha: 0, delay: i * 140, duration: 1100, ease: "Sine.easeOut", onComplete: () => g.destroy() });
    }
  }


  private onTap(p: Phaser.Input.Pointer) {
    if (!useVisit.getState().guest || p.getDistance() > 14) return;
    const hit = this.o.itemAt(p.worldX, p.worldY);
    if (!hit) return;
    this.label?.destroy();
    const s = this.scene;
    const txt = s.add.text(0, 0, t(ck.item(hit.itemId, "name")), { ...TextStyle, fontSize: `${LABEL.size}px`, fontStyle: "bold" }).setOrigin(0.5);
    fitText(txt, 300, 14);
    const w = txt.width + LABEL.pad * 2;
    const h = txt.height + LABEL.pad;
    const bg = s.add.graphics().fillStyle(BUBBLE.fill, 1).lineStyle(4, BUBBLE.line, 1).fillRoundedRect(-w / 2, -h / 2, w, h, h / 2).strokeRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    const box = s.add.container(hit.bounds.centerX, hit.bounds.top - h / 2 - 8, [bg, txt]).setDepth(99996);
    this.label = box;
    s.tweens.add({ targets: box, alpha: 0, delay: LABEL.ms * 0.7, duration: LABEL.ms * 0.3, onComplete: () => { box.destroy(); if (this.label === box) this.label = null; } });
  }
}
