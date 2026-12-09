import { getItem } from "@scrab/shared/data";
import { supplyAdItems, supplyTaken } from "@scrab/shared/ads";
import { storedSupplyItems } from "@scrab/shared/supplies";
import { storageCount } from "@scrab/shared/inventory";
import { ck } from "../i18n";
import { uiTap } from "../game/sfx";
import { useGame } from "../state/store";
import { AdMark } from "./AdMark";
import { watchForReward } from "./adReward";
import { useBack } from "./backStack";
import { ItemSprite } from "./ItemSprite";
import { ModalFrame } from "./ModalFrame";
import { useT } from "./useT";
import { toast, toastOutcome } from "./outcome";

export function SupplyButton({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const left = useGame((s) => (s.save && s.sortie ? supplyAdItems().filter((id) => !supplyTaken(s.save!, id)).length : 0));
  const items = supplyAdItems();
  if (items.length === 0) return null;
  return (
    <button type="button" className="px-btn supply-btn" aria-label={t("ads_ui.supply_open")} title={t("ads_ui.supply_open")} onClick={onOpen}>
      <ItemSprite itemId={items[0]!} size={30} />
      <span className="supply-mark">
        <AdMark size={15} />
      </span>
      {left > 0 && <span className="px-badge">{left}</span>}
    </button>
  );
}

export function SupplyAds({ onClose }: { onClose: () => void }) {
  const t = useT();
  const save = useGame((s) => s.save);
  const busy = useGame((s) => s.busy);
  useBack(true, onClose);
  if (!save) return null;

  const watch = async (itemId: string) => {
    uiTap();
    await watchForReward("supply", itemId);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <ModalFrame onClose={onClose}>
        <h2>{t("ads_ui.supply_title")}</h2>
        <ul className="supply-list">
          {[...new Set([...supplyAdItems(), ...storedSupplyItems()])].map((id) => {
            const taken = supplyTaken(save, id);
            const owned = storageCount(save.storage, id);
            return (
              <li key={id} className={taken ? "supply-row taken" : "supply-row"}>
                <ItemSprite itemId={id} size={44} />
                <span className="supply-info">
                  <b>{t(ck.item(getItem(id).id, "name"))}</b>
                  <small>{t(ck.item(id, "desc"))}</small>
                </span>
                <div className="supply-actions">
                {supplyAdItems().includes(id) && <button type="button" className="shop-price free" disabled={busy || taken} onClick={() => void watch(id)}>
                  {taken ? (
                    t("ads_ui.supply_taken")
                  ) : (
                    <>
                      <AdMark size={18} />
                      {t("ads_ui.watch")}
                    </>
                  )}
                </button>}
                <span className="supply-owned">
                  <button type="button" className="pack-btn primary" disabled={busy || owned === 0} onClick={async () => {
                    const result = await useGame.getState().useSupply(id);
                    if (result === "ok") toast(t("ads_ui.supply_used")); else toastOutcome(result);
                  }}>{t("ads_ui.supply_use")}</button>
                  <small>{t("ads_ui.supply_owned", { count: owned })}</small>
                </span>
                </div>
              </li>
            );
          })}
        </ul>
      </ModalFrame>
    </div>
  );
}
