import { existsSync, readFileSync } from "node:fs";

const { items, categories } = JSON.parse(readFileSync(new URL("../data/items.json", import.meta.url), "utf8"));

const artDoc = readFileSync(new URL("../../docs/ART_PROMPTS.md", import.meta.url), "utf8");
function styleBlock(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = artDoc.match(new RegExp("```\\r?\\n(" + escaped + ":[^`]*?)\\r?\\n```"));
  if (!m) throw new Error(`docs/ART_PROMPTS.md: не найден блок, начинающийся с "${name}:"`);
  return m[1].trim();
}

const MAX_ITEMS_PER_CHAT = 10;

const styleArg = process.argv.indexOf("--style");
const styleId = styleArg > 0 ? process.argv[styleArg + 1] : "flat";
if (styleArg > 0 && !process.argv[styleArg + 1]) throw new Error("После --style нужен id стиля (flat, geometric, riso, paper, crayon, clay, felt, cartoon, main)");
const STYLE = styleBlock(styleId === "main" ? "STYLE" : `STYLE (${styleId})`);
const SPRITE = styleBlock("SPRITE");
const SIZE_NOTE = "Fully transparent background (PNG with alpha), nothing behind the object. No glow, aura, light rays or other light effects around or on the object: lights and glow are added later in the game, so lamps and lights are drawn switched off. Glass and clear plastic are drawn semi-transparent. No reference image is needed: if one is attached, match its art style exactly, otherwise work from this description alone and do not ask questions, just generate the image.";
const KEEP = "same outline thickness, flat shading, level of detail and scale as the previous pictures, fully transparent background, no glow or light effects, glass and clear plastic semi-transparent, no text";
const DEFAULT_DIRT = "dusted with fine sand, a few clumps of damp sand and grime stuck to it, slightly duller colors, small scuffs";
const DIRTY_RULES = "The dirt, rust and wear are drawn as simple flat shapes and patches in a few darker tones with the same outline, not as particles or noise texture. Fully transparent background, no ground patch, no loose sand or particles around the object.";
const dirtyText = (it, attached) =>
  `${attached ? "The attached picture is the finished clean sprite of a game item. Draw the same object as a second sprite" : "Now the same object as a second sprite"}: identical design, size and framing (it must still fit entirely inside the same frame), same flat style, but freshly dug up from the beach and weathered: ${it.dirty ?? DEFAULT_DIRT}. Clearly recognizable, not just dusted with sand. ${DIRTY_RULES}`;
const rawDir = styleId === "main" ? "flat" : styleId;
const artDir = new URL(`../../client/public/art/${rawDir}/`, import.meta.url);
const artPathsUrl = new URL("../../client/src/game/artPaths.json", import.meta.url);
const artPaths = existsSync(artPathsUrl) ? JSON.parse(readFileSync(artPathsUrl, "utf8"))[rawDir] ?? {} : {};
const has = (name) => name in artPaths && existsSync(new URL(artPaths[name], artDir));

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function orientation(shape) {
  const w = shape[0].length, h = shape.length;
  const ratio = `${w / gcd(w, h)}:${h / gcd(w, h)}`;
  const cells = shape.join("").split("").filter((c) => c === "#").length;
  if (cells === w * h) {
    if (w === 1 && h === 1) return "compact, square proportions (width to height about 1:1), filling about 80% of a square frame";
    if (w === h) return `chunky, square proportions (width to height about 1:1), filling a square frame`;
    if (w > h) return `lying horizontally, wide proportions (width to height about ${ratio}), filling a wide horizontal strip, empty space above and below`;
    return `standing upright, tall proportions (width to height about ${ratio}), filling a tall vertical strip, empty space left and right`;
  }
  const rows = shape.map((r) => r.replaceAll("#", "X").replaceAll(".", "_")).join(" / ");
  return `overall proportions width to height about ${ratio}, its silhouette must fit a ${w}x${h} cell grid occupying only these cells (X = filled, _ = empty, rows top to bottom): ${rows}`;
}

const FRAME = "The whole object stays fully inside its frame with a small margin, nothing cropped or sticking out: if the real object is longer, shorten or curl it to fit.";
const subject = (it) => `${it.art}. Single object, centered, ${orientation(it.shape)}, slight 3/4 top-down angle. ${FRAME}`;
const oneLine = (s) => s.replace(/\s*\n\s*/g, " ");
const PREAMBLE = `Generate an image. ${STYLE} ${SPRITE} ${SIZE_NOTE} This chat is for a set of game item icons: I will ask for them one by one, and every picture must keep exactly the same style, outline thickness, shading, level of detail and scale.`;
const firstClean = (it) => oneLine(`${PREAMBLE} First item. Game item icon: ${subject(it)}`);
const nextClean = (it) => oneLine(`Next item, ${KEEP}. Game item icon: ${subject(it)}`);

const CHAT_NAME = { junk: "Хлам", material: "Материалы", collectible: "Коллекционное", decor: "Декор", cosmetic: "Косметика", upgrade: "Улучшения", consumable: "Расходники" };

const chats = [];
for (const category of Object.keys(categories)) {
  const list = items.filter((it) => it.category === category);
  if (!list.length) continue;
  const parts = Math.ceil(list.length / MAX_ITEMS_PER_CHAT);
  const size = Math.ceil(list.length / parts);
  for (let p = 0; p < parts; p++) {
    chats.push({
      title: `${CHAT_NAME[category] ?? categories[category]}${parts > 1 ? `, часть ${p + 1} из ${parts}` : ""}`,
      items: list.slice(p * size, (p + 1) * size),
    });
  }
}
const known = new Set(chats.flatMap((c) => c.items.map((it) => it.id)));
for (const it of items) if (!known.has(it.id)) throw new Error(`предмет ${it.id}: категория "${it.category}" не описана в items.json → categories`);

const REDRAW = new Set(["lonely_sock", "tin_can", "sea_glass"]);
const mark = (ok) => (ok ? "готово" : "нет");
const clean = (it) => !REDRAW.has(it.id) && has(`item_${it.id}`);
const CRAFTED = new Set(JSON.parse(readFileSync(new URL("../data/crafting.json", import.meta.url), "utf8")).recipes.map((r) => r.output?.item ?? r.output ?? r.result));
const dirty = (it) => CRAFTED.has(it.id) || (!REDRAW.has(it.id) && has(`item_${it.id}_dirty`));
const left = (list) => list.reduce((n, it) => n + (clean(it) ? 0 : 1) + (dirty(it) ? 0 : 1), 0);
const size = (it) => `${it.shape[0].length}x${it.shape.length}`;
const referenceItem = items.find(clean);

const out = [
  "# Промты для спрайтов предметов",
  "",
  "> Сгенерировано `npm run prompts` в shared/. Не редактировать вручную: правь поле `art` в data/items.json, стиль — в разделе 1 docs/ART_PROMPTS.md, описания предметов — в docs/ITEM_DESCRIPTIONS.md.",
  `> Стиль промтов: \`${styleId}\`. Другой стиль: \`npm run prompts -- --style <id>\`. Статус картинок берётся из client/public/art/${rawDir}/ на момент запуска, готовые в чатах пропускаются.`,
  "",
  "## Как работать",
  "",
  "1. Один раздел ниже — один новый чат с ChatGPT. Блоки внутри раздела отправляй **по порядку**, каждый блок целиком, и дожидайся картинки перед следующим.",
  "2. Первый блок раздела несёт весь стиль, остальные коротко на него ссылаются: поэтому чат нельзя дробить и порядок менять. Если стиль «поплыл», начни новый чат: возьми первый блок раздела (он несёт весь стиль), приложи к нему последнюю удачную картинку как эталон и продолжай с того шага, где остановился.",
  "3. Две картинки на предмет: **чистая** (`item_<id>.png`: дома, на складе) и **в пыли** (`item_<id>_dirty.png`: на поле и под пылью в окне расчистки). «В пыли» отправляется сразу после чистой в том же чате.",
  "4. Если у предмета чистая уже готова, а «в пыли» нет, блок просит приложить готовую картинку (путь указан у блока).",
  `5. Скачанное клади в \`docs/art/raw/${rawDir}/\` под именем, указанным у блока, и запускай \`python client/tools/art-import.py ${rawDir}\` (можно с именами \`item_<id> item_<id>_dirty\`).`,
  ...(referenceItem
    ? [`6. По желанию к первому блоку раздела приложи эталон стиля, например \`client/public/art/${rawDir}/${artPaths[`item_${referenceItem.id}`] ?? `item_${referenceItem.id}.webp`}\`.`]
    : []),
  "",
  `**Готово:** чистых ${items.filter(clean).length} из ${items.length}, в пыли ${items.filter(dirty).length} из ${items.length}.`,
  "",
  "| Чат | Предметов | Осталось картинок |",
  "|---|---|---|",
  ...chats.map((c, i) => `| [Чат ${i + 1}. ${c.title}](#chat-${i + 1}) | ${c.items.length} | ${left(c.items)} |`),
  "",
];

chats.forEach((chat, ci) => {
  out.push("---", "", `<a id="chat-${ci + 1}"></a>`, "", `## Чат ${ci + 1}. ${chat.title}`, "");
  out.push(`Предметы: ${chat.items.map((it) => `${it.name} (\`${it.id}\`, ${size(it)}${clean(it) && dirty(it) ? ", готово" : ""})`).join("; ")}.`, "");

  const steps = [];
  for (const it of chat.items) {
    if (!clean(it)) steps.push({ it, kind: "clean" });
    if (!dirty(it)) steps.push({ it, kind: "dirty", attached: clean(it) });
  }
  if (!steps.length) {
    out.push("Все картинки этого раздела уже готовы, чат не нужен.", "");
    return;
  }
  steps.forEach((s, si) => {
    const { it, kind } = s;
    const file = kind === "clean" ? `item_${it.id}.png` : `item_${it.id}_dirty.png`;
    const label = kind === "clean" ? "Чистая" : "В пыли";
    const note = kind === "dirty" && s.attached ? ` Приложи готовую чистую: \`client/public/art/${rawDir}/${artPaths[`item_${it.id}`] ?? `item_${it.id}.webp`}\`.` : "";
    out.push(`**Шаг ${si + 1} из ${steps.length}. ${label}: ${it.name}** (${size(it)}). Сохранить как \`${file}\`.${note}`, "", "```");
    const first = si === 0;
    if (kind === "clean") out.push(first ? firstClean(it) : nextClean(it));
    else out.push(first ? oneLine(`${PREAMBLE} ${dirtyText(it, s.attached)}`) : dirtyText(it, s.attached));
    out.push("```", "");
  });
});
process.stdout.write(out.join("\n"));
