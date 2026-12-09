import { currentHomeId, isLit, layoutOf, placedByUid, targetOf, type HomeOp, type Placement } from "@scrab/shared/home";
import { useGame } from "../state/store";
import { useHomeFun } from "../state/homeFun";
import { useHomeTap } from "../state/homeTap";
import { myUuid } from "../state/photos";
import { useVisit } from "../state/visit";
import { usePhotoMode } from "../state/photoMode";
import { ItemActions, type ItemAction } from "./ItemActions";
import { toast, toastOutcome } from "./outcome";
import { PostcardModal } from "./PostcardModal";
import { t } from "../i18n";

function placed(uid: string): Placement | undefined {
  const guest = useVisit.getState().guest;
  if (guest) return placedByUid(guest.layout, uid);
  const save = useGame.getState().save;
  return save ? placedByUid(layoutOf(save, currentHomeId(save)), uid) : undefined;
}

async function saveOne(op: HomeOp) {
  toastOutcome(await useGame.getState().saveHome([op]));
}

export function runItemAction(uid: string, action: ItemAction) {
  const tap = useHomeTap.getState();
  const p = placed(uid);
  const guest = useVisit.getState().guest;
  useHomeTap.setState({ bubble: null });
  if (!p) return;
  switch (action) {
    case "light_on":
    case "light_off":
      if (!guest) void saveOne({ op: "move", uid, target: { ...targetOf(p), lit: !isLit(p) } });
      return;
    case "feed":
      useHomeFun.getState().fed(uid);
      tap.ask("feed", uid);
      return;
    case "sleep":
      if (!guest) tap.ask("sleep", uid);
      return;
    case "view":
      if (p.photo) usePhotoMode.getState().view(guest ? guest.host.uuid : myUuid(), p.photo);
      else if (!guest) usePhotoMode.getState().openAlbum((id) => void saveOne({ op: "photo", uid, photo: id }));
      else toast(t("home_fun.view_empty"));
      return;
    case "write":
      useHomeTap.setState({ postcard: uid });
      return;
  }
}

export function HomeInteract() {
  const bubble = useHomeTap((s) => s.bubble);
  const postcard = useHomeTap((s) => s.postcard);
  const guest = useVisit((s) => s.guest !== null);
  const card = postcard ? placed(postcard) : undefined;
  return (
    <>
      {bubble && (
        <ItemActions
          uid={bubble.uid}
          itemId={bubble.itemId}
          x={bubble.x}
          y={bubble.y}
          actions={bubble.actions}
          onAction={(a) => runItemAction(bubble.uid, a)}
          onClose={() => useHomeTap.setState({ bubble: null })}
        />
      )}
      {postcard && card && (
        <PostcardModal
          note={card.note ?? null}
          readOnly={guest}
          onSave={(note) => {
            useHomeTap.setState({ postcard: null });
            void saveOne({ op: "note", uid: postcard, note });
          }}
          onClose={() => useHomeTap.setState({ postcard: null })}
        />
      )}
    </>
  );
}
