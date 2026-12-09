import { usePhotoUrl } from "../state/photos";
import { useBack } from "./backStack";
import { CloseButton } from "./CloseButton";
import "./photo.css";
import { useT } from "./useT";

export function PhotoViewer({ owner, id, onClose }: { owner: string; id: string; onClose: () => void }) {
  const t = useT();
  const { url, failed } = usePhotoUrl(owner, id);
  useBack(true, onClose);
  return (
    <div className="photo-viewer" onClick={onClose} role="dialog" aria-label={t("photo_ui.view")}>
      <div className="photo-viewer-card" onClick={(e) => e.stopPropagation()}>
        {url ? <img src={url} alt={t("photo_ui.view")} draggable={false} /> : <div className="photo-viewer-wait">{failed ? t("photo_ui.load_error") : t("photo_ui.loading")}</div>}
      </div>
      <div className="photo-viewer-close" onClick={(e) => e.stopPropagation()}>
        <CloseButton inline onClick={onClose} />
      </div>
    </div>
  );
}
