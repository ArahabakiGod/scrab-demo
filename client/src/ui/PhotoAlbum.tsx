import { useEffect, useRef, useState } from "react";
import { progressionData } from "@scrab/shared/data";
import { forgetPhoto, myUuid, usePhotoUrl } from "../state/photos";
import { usePhotoMode } from "../state/photoMode";
import { useGame } from "../state/store";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { toast, toastOutcome } from "./outcome";
import "./photo.css";
import { useT } from "./useT";

const ARM_MS = 2500;

function Thumb({ owner, id, pick, armed, onOpen, onDelete }: { owner: string; id: string; pick: boolean; armed: boolean; onOpen: () => void; onDelete: () => void }) {
  const t = useT();
  const { url, failed } = usePhotoUrl(owner, id);
  return (
    <li className="photo-thumb">
      <button type="button" className="photo-thumb-img" onClick={onOpen} aria-label={t("photo_ui.view")}>
        {url ? <img src={url} alt="" draggable={false} /> : <span className="photo-thumb-wait">{failed ? "×" : "…"}</span>}
      </button>
      {!pick && (
        <button type="button" className={armed ? "photo-thumb-del armed" : "photo-thumb-del"} onClick={onDelete}>
          {armed ? t("photo_ui.delete_sure") : t("photo_ui.delete")}
        </button>
      )}
    </li>
  );
}

export function PhotoAlbum({ pick, onClose }: { pick?: (id: string) => void; onClose: () => void }) {
  const t = useT();
  const photos = useGame((s) => s.save?.photos) ?? [];
  const [armed, setArmed] = useState<string | null>(null);
  const timer = useRef(0);
  useBack(true, onClose);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const owner = myUuid();
  const max = progressionData.home_fun.photos.max;

  const del = async (id: string) => {
    if (armed !== id) {
      setArmed(id);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setArmed(null), ARM_MS);
      return;
    }
    window.clearTimeout(timer.current);
    setArmed(null);
    const outcome = await useGame.getState().deletePhoto(id);
    if (outcome === "ok") {
      forgetPhoto(owner, id);
      toast(t("photo_ui.deleted"));
    } else toastOutcome(outcome);
  };

  const open = (id: string) => {
    if (pick) {
      onClose();
      pick(id);
    } else usePhotoMode.getState().view(owner, id);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalFrame onClose={onClose} className="photo-album">
        <h2>{pick ? t("photo_ui.pick_title") : t("photo_ui.album_title")}</h2>
        <p className="photo-count">{t("photo_ui.count", { count: photos.length, max })}</p>
        {photos.length === 0 ? (
          <p className="photo-empty">{t("photo_ui.empty")}</p>
        ) : (
          <ul className="photo-grid">
            {[...photos].reverse().map((id) => (
              <Thumb key={id} owner={owner} id={id} pick={!!pick} armed={armed === id} onOpen={() => open(id)} onDelete={() => void del(id)} />
            ))}
          </ul>
        )}
        {!pick && photos.length >= max && <p className="photo-full">{t("photo_ui.full")}</p>}
      </ModalFrame>
    </div>
  );
}
