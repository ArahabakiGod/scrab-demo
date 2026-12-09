import { create } from "zustand";
import type { HomeLayout } from "@scrab/shared/home";
import { npcHomeLayout, npcHomeOf } from "@scrab/shared/npcHomes";
import { setToneColors } from "../game/palette";
import { doorbell } from "../game/sfx";
import { ck, t, type UiKey } from "../i18n";
import { api } from "../net/api";
import { visitSocket } from "../net/visitSocket";
import { toast, toastOutcome } from "../ui/outcome";
import { socialData } from "@scrab/shared/data";
import type { FloorPos, HostState, KnockResult, VisitEndReason, VisitPeer, VisitServerMsg, VisitStatus } from "@scrab/shared/visit";
import { VISIT } from "@scrab/shared/visit";
import { outcomeOf, useGame, type Outcome } from "./store";
import { useHomeEdit } from "./homeEdit";

export interface GuestView {
  host: VisitPeer;
  homeId: string;
  layout: HomeLayout;
  npc?: string;
  hostState: HostState;
  likes: number;
  liked: boolean;
}

export interface LiveSession {
  role: "host" | "guest";
  peer: VisitPeer;
  homeId: string;
  until: number;
  peerAway: boolean;
  peerLost: boolean;
}

export interface EmoteEvent {
  from: "me" | "peer";
  id: string;
}

interface VisitState {
  connected: boolean;
  guest: GuestView | null;
  session: LiveSession | null;
  peerPos: FloorPos | null;
  knocking: { host: string; until: number } | null;
  knockIn: { from: VisitPeer; until: number } | null;
  busy: boolean;

  enter(uuid: string): Promise<Outcome>;
  enterNpc(merchantId: string): Outcome;
  leave(): void;
  knock(): void;
  cancelKnock(): void;
  answer(accept: boolean): void;
  endSession(): void;
  like(): Promise<Outcome>;
  emote(id: string): void;
  sendPos(x: number, y: number): void;
}

const RESUME_WAIT_MS = 2000;
let resumed = false;

const emoteListeners = new Set<(e: EmoteEvent) => void>();
export function onEmote(fn: (e: EmoteEvent) => void): () => void {
  emoteListeners.add(fn);
  return () => emoteListeners.delete(fn);
}

const KNOCK_TEXT: Partial<Record<KnockResult, UiKey>> = {
  declined: "visit.knock_declined",
  timeout: "visit.knock_timeout",
  busy: "visit.knock_busy",
  offline: "visit.knock_offline",
  wait: "visit.knock_wait",
  blocked: "visit.knock_blocked",
};

const END_TEXT: Partial<Record<VisitEndReason, UiKey>> = {
  host_left: "visit.end_host_left",
  host_away: "visit.end_host_away",
  disconnect: "visit.end_disconnect",
  timeout: "visit.end_timeout",
  blocked: "visit.end_blocked",
};

export function currentStatus(): VisitStatus {
  const g = useGame.getState();
  if (g.sortie) return "busy";
  return g.screen === "home" && !useVisit.getState().guest ? "home" : "away";
}

function adoptSocialPoints(points: number | undefined) {
  if (points === undefined) return;
  useGame.setState((s) => (s.save ? { save: { ...s.save, social: { ...(s.save.social ?? { claimed: [], day: "", today: {} }), points } } } : {}));
}

export const useVisit = create<VisitState>((set, get) => {
  const refreshGuest = async (uuid: string): Promise<Outcome> => {
    try {
      const r = await api.visitEnter(uuid);
      setToneColors(r.colors);
      adoptSocialPoints(r.socialPoints);
      set({ guest: { host: r.host, homeId: r.homeId, layout: r.layout, hostState: r.state, likes: r.likes, liked: r.liked } });
      return "ok";
    } catch (e) {
      return outcomeOf(e);
    }
  };

  const clearLive = () => set({ session: null, peerPos: null, knocking: null, knockIn: null });

  const goHomeForGuest = () => {
    set({ guest: null });
    const g = useGame.getState();
    if (g.screen !== "home" && !g.sortie) g.goTo("home");
    useGame.getState().setFriendsOpen(false);
  };

  const onMessage = (msg: VisitServerMsg) => {
    switch (msg.t) {
      case "ready": {
        set({ connected: true });
        const guest = get().guest;
        if (guest && !guest.npc) visitSocket.send({ t: "watch", host: guest.host.uuid });
        if (get().session) {
          resumed = false;
          window.setTimeout(() => {
            if (resumed || !get().session) return;
            clearLive();
            toast(t("visit.end_disconnect"));
          }, RESUME_WAIT_MS);
        }
        return;
      }
      case "host": {
        const guest = get().guest;
        if (guest && guest.host.uuid === msg.host) set({ guest: { ...guest, hostState: msg.state } });
        return;
      }
      case "knock":
        if (get().knockIn) return;
        set({ knockIn: { from: msg.from, until: Date.now() + msg.ttlMs } });
        doorbell("wood_knock");
        return;
      case "knock_end":
        if (get().knockIn?.from.uuid === msg.from) set({ knockIn: null });
        return;
      case "knock_result": {
        set({ knocking: null });
        const key = KNOCK_TEXT[msg.result];
        if (key) toast(t(key));
        return;
      }
      case "session": {
        resumed = true;
        if (msg.role === "host") goHomeForGuest();
        set({
          session: { role: msg.role, peer: msg.peer, homeId: msg.homeId, until: msg.until, peerAway: msg.peerAway, peerLost: false },
          peerPos: msg.peerPos,
          knocking: null,
          knockIn: null,
        });
        if (msg.role === "guest") {
          const guest = get().guest;
          if (!guest || guest.host.uuid !== msg.peer.uuid) void refreshGuest(msg.peer.uuid).then((o) => o !== "ok" && toastOutcome(o));
        }
        toast(t(msg.role === "host" ? "visit.started_host" : "visit.started_guest", { name: msg.peer.name ?? t("friends.no_name") }));
        return;
      }
      case "pos":
        set({ peerPos: { x: msg.x, y: msg.y } });
        return;
      case "emote":
        emoteListeners.forEach((fn) => fn({ from: "peer", id: msg.id }));
        return;
      case "peer": {
        const s = get().session;
        if (s) set({ session: { ...s, peerAway: msg.away, peerLost: msg.lost } });
        return;
      }
      case "home": {
        const guest = get().guest;
        if (guest && !guest.npc) void refreshGuest(guest.host.uuid);
        return;
      }
      case "end": {
        if (msg.reason === "replaced") {
          visitSocket.markReplaced();
          clearLive();
          set({ connected: false });
          return;
        }
        const wasGuest = get().session?.role === "guest";
        clearLive();
        const key = END_TEXT[msg.reason];
        if (key) toast(t(key));
        if (wasGuest && msg.reason === "blocked") set({ guest: null });
        return;
      }
    }
  };

  const reportStatus = () => {
    if (visitSocket.connected) visitSocket.send({ t: "status", status: currentStatus() });
  };
  useGame.subscribe((s, prev) => {
    if (s.screen !== prev.screen || s.sortie?.id !== prev.sortie?.id) reportStatus();
  });
  useGame.subscribe((s, prev) => {
    if (s.status === "ready" && prev.status !== "ready" && (s.save?.crab.level ?? 0) >= VISIT.unlockLevel) startSocket();
    else if (s.status === "ready" && (s.save?.crab.level ?? 0) >= VISIT.unlockLevel && (prev.save?.crab.level ?? 0) < VISIT.unlockLevel) startSocket();
  });

  useGame.subscribe((s, prev) => {
    if (s.save && prev.save && s.save.player.uuid !== prev.save.player.uuid && prev.save.player.uuid) {
      clearLive();
      set({ guest: null });
    }
  });

  const startSocket = () =>
    visitSocket.start({
      status: currentStatus,
      onOpen: () => undefined,
      onClose: () => {
        const s = get().session;
        set({ connected: false, knockIn: null, knocking: null, ...(s ? { session: { ...s, peerLost: true } } : {}) });
      },
      onMessage,
    });

  if (useGame.getState().status === "ready" && (useGame.getState().save?.crab.level ?? 0) >= VISIT.unlockLevel) queueMicrotask(startSocket);

  return {
    connected: false,
    guest: null,
    session: null,
    peerPos: null,
    knocking: null,
    knockIn: null,
    busy: false,

    async enter(uuid) {
      if (get().busy) return "busy";
      if (useGame.getState().sortie) return "sortie_active";
      if (get().session) {
        toast(t("visit.err_in_visit"));
        return "busy";
      }
      set({ busy: true });
      try {
        const r = await refreshGuest(uuid);
        if (r !== "ok") return r;
        useHomeEdit.getState().setEditing(false);
        const g = useGame.getState();
        g.setFriendsOpen(false);
        if (g.screen !== "home") g.goTo("home");
        visitSocket.send({ t: "watch", host: uuid });
        reportStatus();
        return "ok";
      } finally {
        set({ busy: false });
      }
    },

    enterNpc(merchantId) {
      if (useGame.getState().sortie) return "sortie_active";
      if (get().session) {
        toast(t("visit.err_in_visit"));
        return "busy";
      }
      const home = npcHomeOf(merchantId);
      if (!home) return "busy";
      const host = { uuid: `npc:${merchantId}`, name: t(ck.merchant(merchantId, "name")), level: 0 };
      set({ guest: { host, npc: merchantId, homeId: home.id, layout: npcHomeLayout(home), hostState: "open", likes: 0, liked: false } });
      useHomeEdit.getState().setEditing(false);
      const g = useGame.getState();
      g.setFriendsOpen(false);
      if (g.screen !== "home") g.goTo("home");
      reportStatus();
      return "ok";
    },

    leave() {
      const { session, knocking, guest } = get();
      if (session || knocking) visitSocket.send({ t: "leave" });
      if (guest && !guest.npc) visitSocket.send({ t: "watch", host: null });
      clearLive();
      set({ guest: null });
      reportStatus();
    },

    knock() {
      const guest = get().guest;
      if (!guest || get().knocking || get().session) return;
      if (!visitSocket.send({ t: "knock", host: guest.host.uuid })) {
        toast(t("visit.no_socket"));
        return;
      }
      set({ knocking: { host: guest.host.uuid, until: Date.now() + VISIT.knockTtlMs } });
    },

    cancelKnock() {
      if (!get().knocking) return;
      visitSocket.send({ t: "cancel" });
      set({ knocking: null });
    },

    answer(accept) {
      const k = get().knockIn;
      if (!k) return;
      visitSocket.send({ t: "answer", guest: k.from.uuid, accept });
      if (!accept) set({ knockIn: null });
    },

    endSession() {
      if (get().session) visitSocket.send({ t: "leave" });
    },

    async like() {
      const guest = get().guest;
      if (!guest || get().busy || guest.liked) return "busy";
      set({ busy: true });
      try {
        const r = await api.visitLike(guest.host.uuid);
        adoptSocialPoints(r.socialPoints);
        const current = get().guest;
        if (current && current.host.uuid === guest.host.uuid) set({ guest: { ...current, likes: r.likes, liked: true } });
        return "ok";
      } catch (e) {
        const o = outcomeOf(e);
        if (o === "visit_liked") {
          const current = get().guest;
          if (current) set({ guest: { ...current, liked: true } });
        }
        return o;
      } finally {
        set({ busy: false });
      }
    },

    emote(id) {
      if (!get().session) return;
      visitSocket.send({ t: "emote", id });
      emoteListeners.forEach((fn) => fn({ from: "me", id }));
    },

    sendPos(x, y) {
      if (get().session) visitSocket.send({ t: "pos", x, y });
    },
  };
});

export const EMOTES: readonly string[] = socialData.home_visits.emotes;
