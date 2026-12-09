import { t } from "../i18n";
import { AdCancelled, type AdProof } from "./ads";

const DEV_AD_SECONDS = 3;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, css: string, text?: string) => {
  const node = document.createElement(tag);
  node.style.cssText = css;
  if (text) node.textContent = text;
  return node;
};

export function showDevAd(): Promise<AdProof> {
  return new Promise((resolve, reject) => {
    const root = el("div", "position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;background:#10171e;color:#fff;text-align:center;font:700 18px Nunito,sans-serif");
    const title = el("div", "font-size:22px;font-weight:900", t("ads_ui.dev_title"));
    const note = el("div", "opacity:.8");
    const button = el("button", "min-width:160px;min-height:44px;border:0;border-radius:12px;background:#ffe9b0;color:#3b2a1a;font:inherit;font-weight:900;cursor:pointer");
    root.append(title, note, button);

    let left = DEV_AD_SECONDS;
    const render = () => {
      note.textContent = left > 0 ? t("ads_ui.dev_wait", { seconds: left }) : t("ads_ui.dev_ready");
      button.textContent = left > 0 ? t("common.close") : t("ads_ui.dev_claim");
    };
    const timer = window.setInterval(() => {
      left = Math.max(0, left - 1);
      render();
      if (left === 0) window.clearInterval(timer);
    }, 1000);
    const finish = () => {
      window.clearInterval(timer);
      root.remove();
    };
    button.addEventListener("click", () => {
      const watched = left === 0;
      finish();
      if (watched) resolve({ store: "dev", proof: `dev:${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 10)}` });
      else reject(new AdCancelled());
    });
    render();
    document.body.append(root);
  });
}
