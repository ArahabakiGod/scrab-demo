import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const androidDir = join(root, "android");
const isWin = process.platform === "win32";

const MODES = {
  debug: { task: "assembleDebug", dir: "debug", file: "app-debug.apk" },
  release: { task: "assembleRelease", dir: "release", file: "app-release.apk" },
};

function fail(msg) {
  console.error(`\n[build:android] ${msg}`);
  process.exit(1);
}

const args = process.argv.slice(2).map((a) => a.replace(/^-+/, "").toLowerCase());
const unknown = args.filter((a) => !(a in MODES));
if (unknown.length) fail(`Неизвестный аргумент: ${unknown.join(", ")}. Нужен debug или release.`);
if (!args.length) fail("Не указан режим. Используй npm run build:android:debug / build:android:release или npm run build:android -- release.");
const modeName = args[0];
const mode = MODES[modeName];

function envFileValue(name) {
  for (const f of [".env.local", ".env"]) {
    const p = join(root, f);
    if (!existsSync(p)) continue;
    const m = readFileSync(p, "utf8").match(new RegExp(`^\s*${name}\s*=\s*(.+?)\s*$`, "m"));
    if (m) return m[1].replace(/^["']|["']$/g, "");
  }
  return null;
}

function previousApiUrl() {
  const dir = join(androidDir, "app/src/main/assets/public/assets");
  if (!existsSync(dir)) return null;
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".js"))) {
    const m = readFileSync(join(dir, f), "utf8").match(/https:\/\/[a-z0-9-]+\.ngrok-free\.(?:dev|app)/);
    if (m) return m[0];
  }
  return null;
}

const env = { ...process.env };
if (!env.VITE_API_URL && !envFileValue("VITE_API_URL")) {
  const prev = previousApiUrl();
  if (prev) {
    env.VITE_API_URL = prev;
    console.log(`[build:android] VITE_API_URL не задан, беру адрес из прошлой сборки: ${prev}`);
  } else {
    console.warn("[build:android] ВНИМАНИЕ: VITE_API_URL не задан, APK будет ходить на /api и на телефоне не заработает.");
  }
}
if (modeName === "debug") env.VITE_PROBE = env.VITE_PROBE || "1";
else {
  delete env.VITE_PROBE;
  delete env.VITE_PERF;
}
if (modeName === "release" && env.SCRAB_TRIAL === "1") {
  console.warn("[build:android] ВНИМАНИЕ: SCRAB_TRIAL=1 разрешает открытый http. В релиз так собирать не стоит.");
}
if (modeName === "release" && !existsSync(join(androidDir, "keystore.properties"))) {
  console.warn(
    "[build:android] android/keystore.properties не найден: релиз подпишется ОТЛАДОЧНЫМ ключом (ставится на телефон, в стор не годится). См. README.",
  );
}

function run(cmd, cmdArgs, cwd) {
  console.log(`\n[build:android] ${cmd} ${cmdArgs.join(" ")}   (${cwd})`);
  const r = spawnSync(`${cmd} ${cmdArgs.join(" ")}`, { cwd, env, stdio: "inherit", shell: true });
  if (r.status !== 0) fail(`Команда завершилась с кодом ${r.status ?? r.signal}.`);
}

console.log(`[build:android] режим: ${modeName}`);
run("npm", ["run", "cap:sync"], root);
const apk = join(androidDir, "app/build/outputs/apk", mode.dir, mode.file);
rmSync(apk, { force: true });
rmSync(join(androidDir, "app/build/intermediates/apk"), { recursive: true, force: true });
run(isWin ? "gradlew.bat" : "./gradlew", [mode.task], androidDir);

if (!existsSync(apk)) fail(`Gradle отработал, но ${apk} не найден.`);
console.log(`\n[build:android] Готово: ${apk}`);
