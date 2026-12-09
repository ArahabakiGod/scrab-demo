import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const android = join(root, "android");
const assets = join(android, "app/build/home-lab-assets");

function run(command, cwd) {
  const result = spawnSync(command, { cwd, shell: true, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run("npm run build:home3d", root);
mkdirSync(assets, { recursive: true });
writeFileSync(join(assets, "capacitor.config.json"), JSON.stringify({
  appId: "com.scrab.game.homelab",
  appName: "Scrab 3D Room",
  webDir: "public",
  android: { backgroundColor: "#F3E3C3" },
  plugins: { SystemBars: { insetsHandling: "disable" } },
}, null, 2));
writeFileSync(join(assets, "capacitor.plugins.json"), JSON.stringify([
  { pkg: "@capacitor/preferences", classpath: "com.capacitorjs.plugins.preferences.PreferencesPlugin" },
], null, 2));

run(`${process.platform === "win32" ? "gradlew.bat" : "./gradlew"} assembleDebug -PscrabHomeLab=1 --no-daemon`, android);
const apk = join(android, "app/build/outputs/apk/debug/app-debug.apk");
if (!existsSync(apk)) throw new Error(`Не найден собранный APK: ${apk}`);
const output = join(android, "app/build/outputs/apk/home-lab");
mkdirSync(output, { recursive: true });
copyFileSync(apk, join(output, "scrab-home3d.apk"));
console.log(`\nГотово: ${join(output, "scrab-home3d.apk")}\nУстанови Scrab 3D Room рядом с игрой. Интернет и API не нужны.`);
