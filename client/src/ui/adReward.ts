import type { AdReward } from "@scrab/shared/ads";
import { bought } from "../game/uiSfx";
import { t } from "../i18n";
import { useGame } from "../state/store";
import { toast, toastOutcome } from "./outcome";

export function rewardText(reward: AdReward): string {
  const parts: string[] = [];
  if (reward.pearls) parts.push(t("ads_ui.got_pearls", { count: reward.pearls }));
  if (reward.shells) parts.push(t("ads_ui.got_shells", { count: reward.shells }));
  if (reward.travel_energy) parts.push(t("ads_ui.got_energy", { count: reward.travel_energy }));
  if (reward.sortie_stamina) parts.push(t("ads_ui.got_stamina", { count: reward.sortie_stamina }));
  return parts.join(", ");
}

export async function watchForReward(placement: string, itemId?: string): Promise<boolean> {
  const r = await useGame.getState().watchAd(placement, itemId);
  if (r === "cancelled") return false;
  if (typeof r === "string") {
    toastOutcome(r);
    return false;
  }
  const text = rewardText(r);
  if (text) {
    bought();
    toast(t("ads_ui.rewarded", { what: text }));
  }
  return true;
}
