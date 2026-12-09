import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import room from "../shared/data/home-lab.json" with { type: "json" };
import paths from "./src/game/artPaths.json" with { type: "json" };

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [
    react(),
    {
      name: "standalone-home-room",
      transformIndexHtml: {
        order: "pre",
        handler: (html) => html
          .replace("/src/main.tsx", "/src/experiments/home3d/standalone.tsx")
          .replace("<title>Scrab</title>", "<title>Scrab 3D Room</title>"),
      },
      generateBundle() {
        for (const id of this.getModuleIds()) {
          const normalized = id.replaceAll("\\", "/");
          if (/\/src\/(net\/|state\/store\.ts|App\.tsx)|\/node_modules\/phaser\//.test(normalized)) {
            this.error(`Автономная комната импортирует игровой модуль: ${id}`);
          }
        }
        const artPaths = paths.flat as Record<string, string>;
        for (const item of Object.values(room.items)) {
          const fileName = `art/flat/${artPaths[`item_${item.itemId}`]}`;
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(new URL(`./public/${fileName}`, import.meta.url)),
          });
        }
      },
    },
  ],
  server: { fs: { allow: [fileURLToPath(new URL("..", import.meta.url))] } },
  build: {
    target: "es2022",
    outDir: "android/app/build/home-lab-assets/public",
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});
