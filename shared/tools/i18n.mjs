import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CONTENT_NAMESPACES, contentStrings } from "../src/i18n/content-keys.ts";
import { flattenMessages, isPluralMessage, placeholders } from "../src/i18n/messages.ts";

const root = new URL("../", import.meta.url);
const readJson = (rel) => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const exists = (rel) => existsSync(new URL(rel, root));

export function loadSource() {
  const load = (f) => readJson(`data/${f}.json`);
  const data = Object.fromEntries(
    ["items", "events", "merchants", "hub", "progression", "social", "upgrades", "world", "shop", "home_presets", "postcard", "achievements"].map((f) => [f, load(f)]),
  );
  const cfg = readJson("locales/languages.json");
  const ui = flattenMessages(readJson(`locales/${cfg.source}/ui.json`));
  const content = contentStrings(data);
  return { cfg, ui, content, all: { ...ui, ...content } };
}

const hash = (m) => createHash("sha1").update(JSON.stringify(m)).digest("hex").slice(0, 8);

function loadTranslation(code) {
  const ui = exists(`locales/${code}/ui.json`) ? flattenMessages(readJson(`locales/${code}/ui.json`)) : null;
  const content = exists(`locales/${code}/content.json`) ? readJson(`locales/${code}/content.json`) : {};
  const sync = exists(`locales/${code}/_sync.json`) ? readJson(`locales/${code}/_sync.json`) : {};
  return { ui, content, sync, all: { ...(ui ?? {}), ...content } };
}

export function checkI18n() {
  const errors = [];
  const warnings = [];
  const { cfg, ui, content, all: source } = loadSource();
  const codes = cfg.languages.map((l) => l.code);
  const rows = [];

  if (!codes.includes(cfg.source)) errors.push(`languages.json: source "${cfg.source}" нет в списке`);
  if (!codes.includes(cfg.fallback)) errors.push(`languages.json: fallback "${cfg.fallback}" нет в списке`);
  for (const [from, to] of Object.entries(cfg.aliases)) if (!codes.includes(to)) errors.push(`languages.json: alias ${from} → неизвестный "${to}"`);
  for (const key of Object.keys(ui)) {
    const ns = key.split(".")[0];
    if (CONTENT_NAMESPACES.includes(ns)) errors.push(`${cfg.source}/ui.json: ключ "${key}" занимает пространство имён игровых текстов "${ns}"`);
  }
  if (exists(`locales/${cfg.source}/content.json`))
    errors.push(`locales/${cfg.source}/content.json не нужен: исходник игровых текстов — data/*.json`);
  const dirs = readdirSync(new URL("locales/", root), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  for (const d of dirs) if (!codes.includes(d)) warnings.push(`locales/${d}: языка нет в languages.json`);

  for (const code of codes) {
    if (code === cfg.source) {
      rows.push({ code, ui: "исходник", content: "исходник", stale: 0 });
      continue;
    }
    const tr = loadTranslation(code);
    if (!tr.ui) errors.push(`locales/${code}/ui.json отсутствует`);
    for (const [key, m] of Object.entries(tr.all)) {
      const w = `${code}: "${key}"`;
      const src = source[key];
      if (src === undefined) { errors.push(`${w} — такого ключа нет в исходнике`); continue; }
      if (key in content && tr.ui && key in tr.ui) errors.push(`${w} — игровой текст должен лежать в content.json`);
      if (typeof m !== "string" && !isPluralMessage(m)) { errors.push(`${w} — ожидалась строка или объект форм числа`); continue; }
      if (typeof m === "string" && !m.trim()) errors.push(`${w} — пустой перевод`);
      const want = placeholders(src), got = placeholders(m);
      const extra = got.filter((p) => !want.includes(p));
      const lost = want.filter((p) => p !== "count" && !got.includes(p));
      if (extra.length || lost.length) errors.push(`${w} — плейсхолдеры ${JSON.stringify(got)}, в исходнике ${JSON.stringify(want)}`);
    }
    const missUi = Object.keys(ui).filter((k) => !(k in tr.all));
    const missContent = Object.keys(content).filter((k) => !(k in tr.all));
    const stale = Object.keys(tr.all).filter((k) => k in source && tr.sync[k] !== hash(source[k]));
    const missAll = [...missUi, ...missContent];
    if (code === cfg.fallback && missAll.length)
      errors.push(`${code} — запасной язык, в нём нужны все ключи. Нет ${missAll.length}: ${missAll.slice(0, 10).join(", ")}${missAll.length > 10 ? "…" : ""}`);
    const pct = (miss, total) => `${Math.floor(((total - miss) / total) * 100)}%` + (miss ? ` (нет ${miss})` : "");
    rows.push({ code, ui: pct(missUi.length, Object.keys(ui).length), content: pct(missContent.length, Object.keys(content).length), stale: stale.length });
    if (stale.length) warnings.push(`${code}: устаревших переводов ${stale.length} (node tools/i18n.mjs todo ${code})`);
  }
  return { errors, warnings, rows, stats: { ui: Object.keys(ui).length, content: Object.keys(content).length } };
}

function todo(code) {
  const { cfg, all: source } = loadSource();
  const en = code === cfg.fallback ? {} : loadTranslation(cfg.fallback).all;
  const tr = loadTranslation(code);
  const out = {};
  for (const [key, src] of Object.entries(source)) {
    const cur = tr.all[key];
    if (cur !== undefined && tr.sync[key] === hash(src)) continue;
    out[key] = { status: cur === undefined ? "missing" : "stale", [cfg.source]: src, ...(en[key] !== undefined && { [cfg.fallback]: en[key] }), ...(cur !== undefined && { current: cur }) };
  }
  return out;
}

function stamp(code, prefixes = []) {
  const { all: source } = loadSource();
  const tr = loadTranslation(code);
  const pick = (key) => key in tr.all && (prefixes.length === 0 || prefixes.some((p) => key.startsWith(p)));
  const sync = prefixes.length ? { ...tr.sync } : {};
  for (const key of Object.keys(sync)) if (!(key in source) && prefixes.some((p) => key.startsWith(p))) delete sync[key];
  let marked = 0;
  for (const key of Object.keys(source)) {
    if (!pick(key)) continue;
    sync[key] = hash(source[key]);
    marked++;
  }
  writeFileSync(new URL(`locales/${code}/_sync.json`, root), JSON.stringify(sync, null, 2) + "\n");
  return marked;
}

function main() {
  const [cmd, arg, ...rest] = process.argv.slice(2);
  const { cfg } = loadSource();
  const codes = cfg.languages.map((l) => l.code).filter((c) => c !== cfg.source);
  if (cmd === "todo") {
    if (!codes.includes(arg)) throw new Error(`Укажи язык: ${codes.join(", ")}`);
    console.log(JSON.stringify(todo(arg), null, 2));
    return;
  }
  if (cmd === "stamp") {
    for (const c of arg === "all" ? codes : [arg]) {
      if (!codes.includes(c)) throw new Error(`Укажи язык или all: ${codes.join(", ")}`);
      console.log(`${c}: отмечено ${stamp(c, rest)} ключей`);
    }
    return;
  }
  const { errors, warnings, rows, stats } = checkI18n();
  console.log(`Локализация: ${stats.ui} строк интерфейса, ${stats.content} игровых текстов`);
  console.table(Object.fromEntries(rows.map((r) => [r.code, { UI: r.ui, "Игровые тексты": r.content, "Устарело": r.stale }])));
  for (const w of warnings) console.warn("ВНИМАНИЕ: " + w);
  if (errors.length) { console.error("\nОШИБКИ ЛОКАЛИЗАЦИИ:\n" + errors.join("\n")); process.exit(1); }
  console.log("OK: переводы согласованы");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
