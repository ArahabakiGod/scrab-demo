import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const API_TARGET = process.env.SCRAB_API_TARGET ?? "http://localhost:8787";

const DEMO = process.env.VITE_DEMO === "true";
const SHIMS = fileURLToPath(new URL("./src/demo/shims/", import.meta.url));
const demoAlias: Record<string, string> = DEMO
  ? { "node:crypto": `${SHIMS}crypto.ts`, "node:fs/promises": `${SHIMS}empty.ts`, "node:path": `${SHIMS}empty.ts`, "node:url": `${SHIMS}empty.ts` }
  : {};

export default defineConfig({
  plugins: [react()],
  base: "./",
  resolve: { alias: demoAlias },
  server: {
    fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] },
    proxy: { "/api": { target: API_TARGET, ws: true, rewrite: (path) => path.replace(/^\/api/, "") } },
  },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 2000,
  },
});
