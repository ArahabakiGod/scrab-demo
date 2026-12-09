// API entry point. Configuration comes from environment variables (port, token signing secret, data directory, dev switches, Google settings).

import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { systemClock } from "@scrab/shared/clock";
import { adsFromEnv } from "./ads";
import { createApp } from "./app";
import { googleFromEnv } from "./google";
import { paymentsFromEnv } from "./payments";
import { FilePhotoRepo, FileRepo, FileSocialRepo } from "./repo";
import { attachVisitSocket } from "./visit-socket";

const DEV_SECRET = "scrab-dev-secret";

const port = Number(process.env.PORT ?? 8787);
const secret = process.env.SCRAB_SECRET ?? DEV_SECRET;
if (secret === DEV_SECRET) {
  if (process.env.NODE_ENV === "production") throw new Error("SCRAB_SECRET is required in production");
  console.warn("SCRAB_SECRET is not set: tokens are signed with a dev secret");
}
const dataDir = process.env.SCRAB_DATA_DIR ?? fileURLToPath(new URL("../.data", import.meta.url));

const dev = process.env.NODE_ENV !== "production" && process.env.SCRAB_DEV !== "0";
const google = googleFromEnv(process.env, systemClock);
if (!google.google) console.warn("GOOGLE_OAUTH_CLIENT_ID is not set: Google sign-in is off (auth_unavailable)");
if (google.google && !google.playGames) console.warn("GOOGLE_OAUTH_CLIENT_SECRET is not set: Google Play Games sign-in is off (auth_unavailable)");
if (google.dev) console.warn("SCRAB_DEV_AUTH=1: dev sign-in without Google (dev:<name>) is on. Development only");
const payments = paymentsFromEnv(process.env);
if (payments.dev) console.warn("SCRAB_DEV_PAY=1: dev payments (dev:<...> receipts, no money) are on. Development only");

const ads = adsFromEnv(process.env);
if (ads.dev) console.warn("SCRAB_DEV_ADS=1: dev rewarded ads (dev:<...> proofs, no ad network) are on. Development only");

const trustProxy = process.env.SCRAB_TRUST_PROXY === "1";
if (!trustProxy) console.warn("SCRAB_TRUST_PROXY is not set: rate limiting uses the socket address. Behind a reverse proxy (ngrok, nginx) all players look like one address: set SCRAB_TRUST_PROXY=1");

const app = createApp({ repo: new FileRepo(dataDir), social: new FileSocialRepo(dataDir), photos: new FilePhotoRepo(dataDir), clock: systemClock, secret, dev, google: google.verifier, payments: payments.verifier, ads: ads.verifier, trustProxy });

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Scrab API: http://localhost:${info.port} (saves: ${dataDir})`);
});
attachVisitSocket(server as import("node:http").Server, app.visits);
