import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const ADB = process.env.ADB ?? "adb";
const PACKAGE = "com.scrab.game";
const adbArgs = process.env.ANDROID_SERIAL ? ["-s", process.env.ANDROID_SERIAL] : [];
const adb = (...a) => execFileSync(ADB, [...adbArgs, ...a], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error(`[phone-perf] ${msg}`);
  process.exit(1);
};

const require = createRequire(import.meta.url);
let puppeteer;
try {
  const from = require.resolve("puppeteer-core", { paths: [process.env.PUPPETEER_CORE_DIR ?? process.cwd()] });
  puppeteer = require(from);
} catch {
  fail("Не найден puppeteer-core. Поставь его во временную папку (npm i puppeteer-core) и задай PUPPETEER_CORE_DIR=<эта папка>.");
}

if (!adb("devices").split("\n").slice(1).some((l) => l.endsWith("device"))) fail("adb не видит телефон (нужна отладка по USB и разрешение на этом компьютере).");

let pid = "";
try {
  pid = adb("shell", "pidof", PACKAGE).split(/\s+/)[0] ?? "";
} catch {
  pid = "";
}
if (!pid) {
  adb("shell", "am", "start", "-n", `${PACKAGE}/.MainActivity`);
  await sleep(12000);
  pid = adb("shell", "pidof", PACKAGE).split(/\s+/)[0] ?? "";
}
if (!pid) fail(`Приложение ${PACKAGE} не запустилось.`);
const socket = adb("shell", "cat /proc/net/unix").split("\n").map((l) => l.match(/@(webview_devtools_remote_\d+)/)?.[1]).find((n) => n === `webview_devtools_remote_${pid}`);
if (!socket) fail("Нет сокета отладки WebView у приложения: нужен отладочный APK (npm run build:android:debug).");
const port = adb("forward", "tcp:0", `localabstract:${socket}`);

let browser;
try {
  browser = await puppeteer.connect({ browserURL: `http://localhost:${port}`, defaultViewport: null });
  const page = (await browser.pages()).find((p) => p.url().startsWith("https://localhost")) ?? (await browser.pages())[0];
  if (!(await page.evaluate(() => !!window.__scrabPerf))) fail("В приложении нет window.__scrabPerf: это релизная сборка или старый APK. Пересобери: npm run build:android:debug.");

  const [mode = "table", a, b] = process.argv.slice(2);
  const line = (s) => `${s.label.padEnd(24)} fps ${String(s.fps).padStart(5)}  кадр ${String(s.avgMs).padStart(5)} мс  p50 ${String(s.p50).padStart(3)}  p95 ${String(s.p95).padStart(3)}  max ${String(s.max).padStart(3)}`;
  if (mode === "fps") {
    console.log(line(await page.evaluate((l, ms) => window.__scrabPerf.fps(l, ms), a ?? "сейчас", Number(b ?? 4000))));
  } else if (mode === "scene") {
    console.log(JSON.stringify(await page.evaluate(() => window.__scrabPerf.scene()), null, 1));
    console.log("GL на кадр:", JSON.stringify(await page.evaluate(() => window.__scrabPerf.gl())));
  } else {
    await page.evaluate(() => window.__scrabPerf.island());
    const rows = await page.evaluate(() => window.__scrabPerf.table(window.__scrabPerf.STANDARD_LOOKS));
    console.log("Остров, FPS страницы (requestAnimationFrame, 4 с на вид):");
    for (const r of rows) console.log(line(r));
  }
} finally {
  await browser?.disconnect();
  try {
    adb("forward", "--remove", `tcp:${port}`);
  } catch {
    // сокет мог уже закрыться
  }
}
