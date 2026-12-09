import { artUrl, ART_FOLDER } from "../game/artUrl";
import { useEffect, useState } from "react";
import manifest from "../game/artManifest.json";
import { recolor } from "../game/recolor";
import { ck } from "../i18n";
import type { ItemTraits, PartPiece } from "@scrab/shared/traits";
import { itemSpriteName, lookHex } from "../game/itemLook";
import { canCompose, partsImage, piecesKey } from "./partsImage";
import { usePalettes } from "./usePalettes";
import { useT } from "./useT";

export function hasItemSprite(style: string, itemId: string): boolean {
  return ((manifest as Record<string, string[]>)[style] ?? []).includes(`item_${itemId}`);
}

const tinted = new Map<string, string | Promise<string>>();

export function tintedUrl(src: string, hex: string): string | Promise<string> {
  const id = `${src}|${hex}`;
  const hit = tinted.get(id);
  if (hit) return hit;
  const job = new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      if (!ctx || c.width === 0) return resolve(src);
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, c.width, c.height);
      if (!recolor(data.data, c.width, c.height, hex)) return resolve(src);
      ctx.putImageData(data, 0, 0);
      resolve(c.toDataURL());
    };
    img.onerror = () => resolve(src);
    img.src = src;
  }).then((url) => {
    tinted.set(id, url);
    return url;
  });
  tinted.set(id, job);
  return job;
}

function useTinted(src: string, hex: string | undefined): string {
  const first = hex ? tintedUrl(src, hex) : src;
  const [url, setUrl] = useState(typeof first === "string" ? first : src);
  useEffect(() => {
    if (!hex) return setUrl(src);
    const r = tintedUrl(src, hex);
    if (typeof r === "string") return setUrl(r);
    let alive = true;
    setUrl(src);
    void r.then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [src, hex]);
  return url;
}

function usePartsUrl(style: string, itemId: string, pieces: readonly (PartPiece | null)[] | undefined): string | null {
  const ready = !!pieces?.length && canCompose(style, itemId);
  const key = ready ? `${style}|${itemId}|${piecesKey(pieces!)}` : "";
  const [built, setBuilt] = useState<{ key: string; url: string } | null>(null);
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void partsImage(style, itemId, pieces!).then((r) => alive && r && setBuilt({ key, url: r.url }));
    return () => {
      alive = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return built && built.key === key ? built.url : null;
}

export function ItemSprite({ itemId, size = 48, height, traits, dirty = false }: { itemId: string; size?: number; height?: number; traits?: ItemTraits; dirty?: boolean }) {
  const t = useT();
  const style = ART_FOLDER;
  usePalettes();
  const has = hasItemSprite(style, itemId);
  const name = itemSpriteName(itemId, traits, dirty, (key) => hasItemSprite(style, key.slice("item_".length)));
  const tinted = useTinted(artUrl(style, name), has ? lookHex(itemId, traits) : undefined);
  const composed = usePartsUrl(style, itemId, dirty ? undefined : traits?.parts);
  const url = composed ?? tinted;
  if (!has) {
    const label = Array.from(t(ck.item(itemId, "name"))).slice(0, 2).join("");
    return (
      <span className="item-sprite fallback" style={{ width: size, height: height ?? size, fontSize: Math.min(size, height ?? size) * 0.34 }}>
        {label}
      </span>
    );
  }
  return <img className="item-sprite" src={url} width={size} height={height ?? size} alt="" draggable={false} />;
}
