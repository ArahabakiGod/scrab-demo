import { useState } from "react";
import { postcardData, progressionData } from "@scrab/shared/data";
import type { PostcardNote } from "@scrab/shared/home";
import manifest from "../game/artManifest.json";
import { artUrl, ART_FOLDER } from "../game/artUrl";
import { ck } from "../i18n";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { useT } from "./useT";

const MANIFEST = manifest as Record<string, string[]>;

export function StampImage({ id, size = 40 }: { id: string; size?: number }) {
  const t = useT();
  const style = ART_FOLDER;
  const name = `stamp_${id}`;
  const folder = [style, "flat"].find((f) => (MANIFEST[f] ?? []).includes(name));
  const title = t(ck.postcard("stamp", id));
  if (!folder) {
    return (
      <span className="stamp-fallback" style={{ width: size, height: size, fontSize: size * 0.5 }} title={title} aria-label={title}>
        {[...title][0] ?? "?"}
      </span>
    );
  }
  return <img className="stamp-img" src={artUrl(folder, name)} width={size} height={size} alt={title} title={title} draggable={false} />;
}

function CardFace({ note, blank }: { note: PostcardNote; blank: string }) {
  const t = useT();
  const empty = note.lines.length === 0 && note.stamps.length === 0;
  return (
    <div className="postcard-face">
      {empty ? (
        <p className="postcard-blank">{blank}</p>
      ) : (
        <>
          <div className="postcard-lines">
            {note.lines.map((id) => (
              <p key={id}>{t(ck.postcard("phrase", id))}</p>
            ))}
          </div>
          {note.stamps.length > 0 && (
            <div className="postcard-stamps">
              {note.stamps.map((id) => (
                <StampImage key={id} id={id} size={44} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function PostcardModal({ note, readOnly, onSave, onClose }: {
  note: PostcardNote | null;
  readOnly: boolean;
  onSave: (note: PostcardNote | null) => void;
  onClose: () => void;
}) {
  const t = useT();
  useBack(true, onClose);
  const { max_lines, max_stamps } = progressionData.home_fun.postcard;
  const [draft, setDraft] = useState<PostcardNote>({ lines: note?.lines ?? [], stamps: note?.stamps ?? [] });

  const toggle = (key: keyof PostcardNote, id: string, max: number) =>
    setDraft((d) => {
      const list = d[key];
      if (list.includes(id)) return { ...d, [key]: list.filter((x) => x !== id) };
      return list.length >= max ? d : { ...d, [key]: [...list, id] };
    });

  const empty = draft.lines.length === 0 && draft.stamps.length === 0;
  const linesFull = draft.lines.length >= max_lines;
  const stampsFull = draft.stamps.length >= max_stamps;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalFrame onClose={onClose} className="postcard-modal">
        <h2>{t("home_fun.postcard_title")}</h2>
        <CardFace note={readOnly ? (note ?? { lines: [], stamps: [] }) : draft} blank={t(readOnly ? "home_fun.postcard_blank_read" : "home_fun.postcard_blank")} />
        {!readOnly && (
          <>
            <h3 className="postcard-head">{t("home_fun.postcard_phrases", { used: draft.lines.length, max: max_lines })}</h3>
            <div className="postcard-picks">
              {postcardData.phrases.map((p) => {
                const on = draft.lines.includes(p.id);
                return (
                  <button key={p.id} type="button" className={on ? "postcard-pick on" : "postcard-pick"} aria-pressed={on} disabled={!on && linesFull} title={!on && linesFull ? t("home_fun.postcard_limit") : undefined} onClick={() => toggle("lines", p.id, max_lines)}>
                    {t(ck.postcard("phrase", p.id))}
                  </button>
                );
              })}
            </div>
            <h3 className="postcard-head">{t("home_fun.postcard_stamps", { used: draft.stamps.length, max: max_stamps })}</h3>
            <div className="postcard-picks stamps">
              {postcardData.stamps.map((s) => {
                const on = draft.stamps.includes(s.id);
                return (
                  <button key={s.id} type="button" className={on ? "postcard-stamp on" : "postcard-stamp"} aria-pressed={on} aria-label={t(ck.postcard("stamp", s.id))} disabled={!on && stampsFull} title={!on && stampsFull ? t("home_fun.postcard_limit") : undefined} onClick={() => toggle("stamps", s.id, max_stamps)}>
                    <StampImage id={s.id} size={38} />
                  </button>
                );
              })}
            </div>
            <div className="postcard-actions">
              <button type="button" className="pack-btn" disabled={empty} onClick={() => setDraft({ lines: [], stamps: [] })}>
                {t("home_fun.postcard_clear")}
              </button>
              <button type="button" className="pack-btn primary" onClick={() => onSave(empty ? null : draft)}>
                {t("home_fun.postcard_done")}
              </button>
            </div>
          </>
        )}
      </ModalFrame>
    </div>
  );
}
