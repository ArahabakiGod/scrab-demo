import { artFile } from "../game/artUrl";
import type { CrabProfile } from "@scrab/shared/profile";
import type { CrabAppearance } from "@scrab/shared/appearance";
import { CrabPortrait } from "./CrabPortrait";
import manifest from "../game/artManifest.json";
import { ck } from "../i18n";
import { assetHref, cssUrl } from "./assetUrl";
import { useT } from "./useT";

const FRAME_WINDOW = 0.46;
const AVATAR_ART = artFile("flat", "crab");

const drawn = (name: string) => ((manifest as Record<string, string[]>).ui ?? []).includes(name);

export function frameArt(id: string): string | null {
  const name = `ui_profileframe_${id.replace(/^frame_/, "")}`;
  return drawn(name) ? assetHref(`art/ui/${name}.webp`) : null;
}

export function backgroundArt(id: string): string | null {
  const name = `ui_profilebg_${id.replace(/^bg_/, "")}`;
  return drawn(name) ? cssUrl(`art/ui/${name}.webp`) : null;
}

export function ProfileAvatar({ frame, size, appearance }: { frame: string; size: number; appearance?: CrabAppearance }) {
  const art = frameArt(frame);
  return (
    <span className="profile-avatar" style={{ width: size, height: size, ["--window" as string]: FRAME_WINDOW }} aria-hidden="true">
      <span className="profile-avatar-window">
        {appearance ? <CrabPortrait appearance={appearance} /> : <img src={assetHref(AVATAR_ART)} alt="" draggable={false} />}
      </span>
      {art && <img className="profile-avatar-frame" src={art} alt="" draggable={false} />}
    </span>
  );
}

export function ProfileCard({ profile, name, level, size = 96, appearance }: { profile: CrabProfile; name?: string | null; level: number; size?: number; appearance?: CrabAppearance }) {
  const t = useT();
  const bg = backgroundArt(profile.background);
  return (
    <div className="profile-card" style={bg ? { backgroundImage: bg } : undefined}>
      <ProfileAvatar frame={profile.frame} size={size} appearance={appearance} />
      <div className="profile-card-text">
        {name != null && <b>{name}</b>}
        <span>{t(ck.profile(profile.title))}</span>
        <small>{t("hud.level", { level })}</small>
      </div>
    </div>
  );
}
