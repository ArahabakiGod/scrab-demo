import { getEvent, statValue, type EventDef } from "@scrab/shared/data";
import { BASE_GROUND, difficultyDef, expeditionStamina, expeditionTravelCost, siteLayers } from "@scrab/shared/digsite";
import { activeGear, gearStamina, toolGrounds, wornIds } from "@scrab/shared/gear";
import { isEntryOpen } from "@scrab/shared/journal";
import { ck, currentLanguage } from "../i18n";
import { useGame } from "../state/store";
import { GroundChip } from "./GroundChip";
import { ItemSprite } from "./ItemSprite";
import { UiIcon } from "./UiIcon";
import { toastOutcome } from "./outcome";
import { useBack } from "./backStack";
import { ModalFrame } from "./ModalFrame";
import { useArmed } from "./useArmed";
import { useT } from "./useT";

function possibleGrounds(ev: EventDef): string[] {
  const rest = Object.entries(ev.ground)
    .filter(([id]) => id !== BASE_GROUND)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  return [BASE_GROUND, ...rest];
}

export function ExpeditionPreview() {
  const t = useT();
  const siteId = useGame((s) => s.previewSite);
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  const armed = useArmed(350);
  const close = () => useGame.getState().closePreview();
  const gearOpen = useGame((s) => s.gearOpen);
  useBack(siteId !== null, close);

  const site = siteId && save ? save.sites[siteId] : undefined;
  if (!siteId || !save || !site) return null;
  const ev = getEvent(site.eventId);
  const gear = activeGear(save.gear, save.crab.level);
  const tool = toolGrounds(gear);
  const size = t(ck.siteSize(ev.size, "expedition")).toLocaleLowerCase(currentLanguage());
  const worn = wornIds(gear);
  const stamina = expeditionStamina(ev.id, statValue("sortie_stamina", save), gearStamina(gear));

  const go = () => {
    close();
    void useGame.getState().askExpedition(siteId).then((r) => r && toastOutcome(r));
  };

  const travel = expeditionTravelCost();
  const difficulty = site.difficulty ?? "easy";

  return (
    <div className="modal-backdrop" style={gearOpen ? { display: "none" } : undefined} onClick={() => armed && close()}>
      <ModalFrame onClose={close}>
        <div className="preview">
          <h2 className="preview-title">{t(ck.location(site.zoneId))}</h2>
          {}
          <p className="preview-info">
            <span className="preview-event">{t(ck.event(ev.id, "name"))}</span>
            {" · "}
            {size}, {t("dig.layers", { count: siteLayers(site) })}, {t("preview.stamina", { count: stamina }).toLocaleLowerCase(currentLanguage())}
          </p>
          {}
          <p className="preview-difficulty">
            <span className="difficulty-dot" style={{ background: difficultyDef(difficulty).color }} />
            {t("map.difficulty", { name: t(ck.difficulty(difficulty)) })}
          </p>

          <h3>{t("preview.grounds")}</h3>
          <ul className="preview-grounds">
            {possibleGrounds(ev).map((id) => {
              const known = isEntryOpen(save, "ground", id);
              return (
                <li key={id}>
                  <button
                    className="preview-ground"
                    disabled={!known}
                    title={known ? t("pack.journal") : t("journal.locked_hint")}
                    onClick={() => useGame.getState().openJournalEntry("ground", id)}
                  >
                    <GroundChip id={id} size={34} />
                    <span className="preview-ground-name">
                      {t(ck.ground(id, "name"))}
                      {tool[id] && <small>{t("preview.tool_fits")}</small>}
                    </span>
                    {known && <UiIcon name="journal" size={26} />}
                  </button>
                </li>
              );
            })}
          </ul>

          <h3>{t("preview.gear")}</h3>
          <div className="preview-gear">
            {worn.length === 0 ? (
              <span className="preview-claw-text"><b>{t("gear.empty")}</b></span>
            ) : (
              worn.map((id) => (
                <span key={id} className="preview-gear-item" title={t(ck.item(id, "name"))}>
                  <ItemSprite itemId={id} size={40} />
                  <small>{t(ck.item(id, "name"))}</small>
                </span>
              ))
            )}
          </div>

          {}
          <div className="preview-actions">
          <button type="button" className="pack-btn preview-gear-btn" data-tut="preview-gear" onClick={() => useGame.getState().setGearOpen(true)}>
            {t("gear.button")}
          </button>
          <button className="btn-primary preview-go" data-tut="preview-go" disabled={busy} onClick={go} aria-label={`${t("preview.go")}, ${t("preview.travel", { count: travel })}`}>
            <span>{t("preview.go")}</span>
            <span className="preview-go-cost">
              <UiIcon name="travel" size={24} />
              {travel}
            </span>
          </button>
          </div>
        </div>
      </ModalFrame>
    </div>
  );
}
