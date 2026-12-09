import { socialData } from "@scrab/shared/data";
import { EventBus, GameEvents } from "../game/EventBus";
import { deny } from "../game/uiSfx";
import { t } from "../i18n";
import type { Outcome } from "../state/store";

export function outcomeText(outcome: Outcome): string | null {
  switch (outcome) {
    case "ok":
    case "busy":
    case "sortie_active":
      return null;
    case "no_energy":
      return t("beach.no_energy");
    case "no_site":
      return t("beach.zone_idle");
    case "site_empty":
      return t("map.site_empty");
    case "not_in_set":
      return t("journal.set_not_in_set");
    case "already_donated":
      return t("journal.set_already");
    case "mail_locked":
      return t("mail.err_locked", { level: socialData.mailbox.unlock_level });
    case "mail_recipient_locked":
      return t("mail.err_recipient_locked");
    case "mail_self":
      return t("mail.err_self");
    case "mail_limit":
      return t("mail.err_limit");
    case "mail_recipient_today":
      return t("mail.err_recipient_today");
    case "mail_not_giftable":
      return t("mail.err_not_giftable");
    case "mail_bad":
      return t("mail.err_bad");
    case "mailbox_full":
      return t("mail.err_full");
    case "mail_not_found":
      return t("mail.err_not_found");
    case "bad_name":
      return t("onboarding.name_bad");
    case "name_same":
      return t("crab_ui.err_same");
    case "not_claimable":
      return t("journal.reward_at_home");
    case "no_room":
      return t("home_edit.err_no_room");
    case "home_too_many":
      return t("home_edit.err_too_many");
    case "merchant_gone":
      return t("trade.err_gone");
    case "not_for_sale":
      return t("trade.err_not_for_sale");
    case "not_enough":
      return t("trade.err_not_enough");
    case "sold_out":
      return t("trade.err_sold_out");
    case "no_shells":
      return t("trade.err_no_shells");
    case "shop_limit":
      return t("shop_ui.err_limit");
    case "no_pearls":
      return t("shop_ui.err_no_pearls");
    case "pay_unavailable":
      return t("shop_ui.err_pay_unavailable");
    case "pay_invalid":
      return t("shop_ui.err_pay_invalid");
    case "receipt_used":
      return t("shop_ui.err_receipt_used");
    case "ad_limit":
      return t("ads_ui.err_limit");
    case "ad_unavailable":
      return t("ads_ui.err_unavailable");
    case "ad_invalid":
    case "ad_used":
      return t("ads_ui.err_invalid");
    case "no_sortie":
      return t("ads_ui.err_no_sortie");
    case "daily_taken":
      return t("daily_ui.err_taken");
    case "roulette_used":
      return t("roulette_ui.err_used");
    case "mail_not_found":
      return t("mail_ui.err_gone");
    case "upgrade_max":
      return t("progress.err_max");
    case "upgrade_locked":
      return t("progress.err_locked");
    case "no_perk_points":
      return t("progress.err_no_points");
    case "perk_none":
      return t("progress.err_none");
    case "recipe_locked":
      return t("workshop.err_locked");
    case "auth_unavailable":
      return t("account.err_unavailable");
    case "auth_invalid":
      return t("account.err_invalid");
    case "account_other":
      return t("account.err_other");
    case "ticket_invalid":
      return t("account.err_ticket");
    case "friends_locked":
      return t("friends.err_locked", { level: socialData.friends.unlock_level });
    case "friend_not_found":
      return t("friends.err_not_found");
    case "friend_self":
      return t("friends.err_self");
    case "friend_already":
      return t("friends.err_already");
    case "friend_duplicate":
      return t("friends.err_duplicate");
    case "friends_full":
      return t("friends.err_full", { max: socialData.friends.max_friends });
    case "requests_full":
      return t("friends.err_requests_full");
    case "friend_unavailable":
      return t("friends.err_unavailable");
    case "friend_no_request":
    case "friend_not_friend":
      return t("friends.err_gone");
    case "visit_locked":
      return t("visit.err_locked", { level: socialData.home_visits.unlock_level });
    case "visit_closed":
      return t("visit.err_closed");
    case "visit_not_found":
      return t("visit.err_not_found");
    case "visit_liked":
      return t("visit.err_liked");
    case "visit_self":
      return null;
    case "photo_limit":
      return t("photo_ui.err_limit");
    case "photo_bad":
      return t("photo_ui.err_bad");
    case "photo_not_found":
      return t("photo_ui.err_not_found");
    case "rate_limited":
      return t("net.rate_limited");
    default:
      return t("net.error");
  }
}

export function toastOutcome(outcome: Outcome): void {
  const text = outcomeText(outcome);
  if (!text) return;
  deny();
  EventBus.emit(GameEvents.Toast, text);
}

export function toast(text: string): void {
  EventBus.emit(GameEvents.Toast, text);
}
