import { rolldown } from "rolldown";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? join(here, "dist"));
mkdirSync(join(out, "art"), { recursive: true });

const bundle = await rolldown({ input: join(here, "main.ts"), platform: "browser" });
const { output } = await bundle.generate({ format: "iife", minify: true });
const code = output[0].code.replace(/<\/script/gi, "<\\/script");

const html = readFileSync(join(here, "index.html"), "utf8").replace(
  /<script type="module" src="\.\/main\.ts"><\/script>/,
  `<script>window.__SCRAB_ART = "art/";</script>\n<script>${code}</script>`,
);
if (html.includes("main.ts")) throw new Error("index.html: не нашёл тег скрипта main.ts");
writeFileSync(join(out, "shadow-marker.html"), html);

const names = [...readFileSync(join(here, "sprites.ts"), "utf8").matchAll(/\["[^"]+", "([a-z0-9_]+)", "/g)].map((m) => m[1]);
const art = resolve(here, "../../public/art/flat");
const paths = JSON.parse(readFileSync(resolve(here, "../../src/game/artPaths.json"), "utf8")).flat;
for (const n of names) copyFileSync(join(art, paths[n] ?? `${n}.webp`), join(out, "art", `${n}.webp`));
console.log(`${join(out, "shadow-marker.html")}: ${(html.length / 1024).toFixed(0)} КБ, картинок ${names.length}`);
