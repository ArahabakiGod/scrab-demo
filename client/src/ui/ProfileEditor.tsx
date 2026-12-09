import { PROFILE_SLOTS, profileOptions, profileOwned, type CrabProfile, type ProfileOwner, type ProfileSlot } from "@scrab/shared/profile";
import { ck } from "../i18n";
import { toast } from "./outcome";
import { backgroundArt, frameArt } from "./ProfileCard";
import { useT } from "./useT";

const TILE = 64;
const TILE_WIDE = 88;

function Preview({ slot, id }: { slot: ProfileSlot; id: string }) {
  if (slot === "frame") {
    const art = frameArt(id);
    return (
      <span className="profile-tile profile-tile-frame" style={{ width: TILE, height: TILE }}>
        {art && <img src={art} alt="" draggable={false} />}
      </span>
    );
  }
  if (slot === "background") {
    return <span className="profile-tile profile-tile-bg" style={{ width: TILE_WIDE, height: TILE, backgroundImage: backgroundArt(id) ?? undefined }} />;
  }
  return null;
}

export function ProfileEditor({ owner, profile, disabled, onPick }: { owner: ProfileOwner; profile: CrabProfile; disabled?: boolean; onPick: (slot: ProfileSlot, id: string) => void }) {
  const t = useT();

  const pick = (slot: ProfileSlot, id: string, unlockLevel: number | null, source: string) => {
    if (!profileOwned(owner, id)) {
      if (unlockLevel !== null) toast(t("crab_ui.profile_opens", { level: unlockLevel }));
      else if (source === "achievement") toast(t("crab_ui.profile_by_achievement"));
      else if (source === "social") toast(t("crab_ui.profile_by_social"));
      return;
    }
    if (profile[slot] === id || disabled) return;
    onPick(slot, id);
  };

  return (
    <section className="profile-editor">
      {PROFILE_SLOTS.map((slot) => (
        <div key={slot} className="profile-slot">
          <small>{t(`crab_ui.slot_${slot}` as "crab_ui.slot_frame")}</small>
          <div className="profile-options">
            {profileOptions(slot)
              // за уровень — всегда; за ачивку и социальные очки — тоже, с подсказкой, как открыть; рефералы — только открытые
              .filter((o) => o.unlockLevel !== null || o.source === "achievement" || o.source === "social" || profileOwned(owner, o.id))
              .map((o) => {
                const owned = profileOwned(owner, o.id);
                const cls = ["profile-option", profile[slot] === o.id ? "chosen" : "", owned ? "" : "locked", slot === "title" ? "text" : ""].filter(Boolean).join(" ");
                return (
                  <button key={o.id} type="button" className={cls} aria-pressed={profile[slot] === o.id} onClick={() => pick(slot, o.id, o.unlockLevel, o.source)}>
                    <Preview slot={slot} id={o.id} />
                    <span className="profile-option-name">{t(ck.profile(o.id))}</span>
                    {!owned && o.unlockLevel !== null && <i className="profile-option-lock">{t("crab_ui.profile_locked", { level: o.unlockLevel })}</i>}
                    {!owned && o.unlockLevel === null && <i className="profile-option-lock">{t(o.source === "social" ? "crab_ui.profile_lock_social" : "crab_ui.profile_lock_achievement")}</i>}
                  </button>
                );
              })}
          </div>
        </div>
      ))}
    </section>
  );
}
