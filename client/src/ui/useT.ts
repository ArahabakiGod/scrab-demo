import { t } from "../i18n";
import { useGame } from "../state/store";

export function useT() {
  useGame((s) => s.lang);
  return t;
}
