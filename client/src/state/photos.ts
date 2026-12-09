import { useEffect, useState } from "react";
import { api } from "../net/api";
import { useGame } from "./store";

const PHOTO_CACHE = 40;

const urls = new Map<string, Promise<string>>();
const key = (owner: string, id: string) => `${owner}/${id}`;

export function myUuid(): string {
  return useGame.getState().save?.player.uuid ?? "";
}

function drop(k: string) {
  const p = urls.get(k);
  urls.delete(k);
  void p?.then((u) => URL.revokeObjectURL(u)).catch(() => undefined);
}

function remember(k: string, url: Promise<string>) {
  urls.delete(k);
  urls.set(k, url);
  while (urls.size > PHOTO_CACHE) drop(urls.keys().next().value!);
}

export function loadPhoto(owner: string, id: string): Promise<string> {
  const k = key(owner, id);
  const hit = urls.get(k);
  if (hit) return hit;
  const p = api.photoBlob(owner, id).then((blob) => URL.createObjectURL(blob));
  remember(k, p);
  p.catch(() => {
    if (urls.get(k) === p) urls.delete(k);
  });
  return p;
}

export function seedPhoto(owner: string, id: string, blob: Blob) {
  const k = key(owner, id);
  drop(k);
  remember(k, Promise.resolve(URL.createObjectURL(blob)));
}

export function forgetPhoto(owner: string, id: string) {
  drop(key(owner, id));
}

export function usePhotoUrl(owner: string, id: string | null): { url: string | null; failed: boolean } {
  const [state, setState] = useState<{ k: string; url: string | null; failed: boolean }>({ k: "", url: null, failed: false });
  const k = id ? key(owner, id) : "";
  useEffect(() => {
    if (!id) return;
    let live = true;
    loadPhoto(owner, id).then(
      (url) => live && setState({ k, url, failed: false }),
      () => live && setState({ k, url: null, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [owner, id, k]);
  return state.k === k ? { url: state.url, failed: state.failed } : { url: null, failed: false };
}
