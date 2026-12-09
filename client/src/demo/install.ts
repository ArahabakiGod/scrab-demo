// Demo mode (VITE_DEMO=true): the real Scrab API (api/src, Hono) runs inside the page with an in-memory store,
// and window.fetch calls to /api/* are answered by it. No server, no real data: every visit starts a fresh guest save.
import "./shims/buffer";
import { systemClock } from "@scrab/shared/clock";
import { createApp } from "../../../api/src/app";
import { MemoryRepo } from "../../../api/src/repo";

const app = createApp({ repo: new MemoryRepo(), clock: systemClock, secret: "scrab-browser-demo", rateLimits: false });

const realFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/^\/api\//.test(url)) return realFetch(input, init);
  const { signal: _signal, ...rest } = init ?? {};
  return Promise.resolve(app.fetch(new Request(`http://demo.local${url.slice(4)}`, rest)));
};

const bar = document.createElement("div");
bar.textContent = "Demo mode — data is fictional, changes are not saved";
bar.style.cssText = "position:fixed;left:50%;bottom:2px;transform:translateX(-50%);z-index:99999;background:#2b1d14;color:#ffe9b8;font:600 10px/1 system-ui,sans-serif;padding:3px 9px;border-radius:8px;opacity:.92;pointer-events:none;white-space:nowrap";
document.body.appendChild(bar);
