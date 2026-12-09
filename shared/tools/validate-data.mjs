import { existsSync, readFileSync } from "node:fs";
import { checkI18n } from "./i18n.mjs";
import { validateHomeLabData } from "./validate-home-lab.mjs";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const palettesUrl = new URL("../../api/src/palettes.json", import.meta.url);
const palettes = existsSync(palettesUrl) ? JSON.parse(readFileSync(palettesUrl, "utf8")) : null;
const items = load("items.json");
const events = load("events.json");
const merchants = load("merchants.json");
const hub = load("hub.json");
const upgrades = load("upgrades.json");
const progression = load("progression.json");
const world = load("world.json");
const social = load("social.json");
const achievementsFile = load("achievements.json");
const crafting = load("crafting.json");
const shop = load("shop.json");
const ads = load("ads.json");
const daily = load("daily.json");
const tutorial = load("tutorial.json");
const character = load("character.json");

const errors = [];
const colorIds = new Set();
for (const color of character.colors) {
  if (colorIds.has(color.id) || !/^[a-z_]+$/.test(color.id) || !/^#[a-f0-9]{6}$/i.test(color.hex)
    || !(color.hue === null || (Number.isFinite(color.hue) && color.hue >= 0 && color.hue < 360))) errors.push(`character: неверный цвет ${color.id}`);
  colorIds.add(color.id);
}
if (!colorIds.has(character.default_color)) errors.push("character: нет исходного цвета");
if (!colorIds.has(character.default_pack_color)) errors.push("character: нет исходного цвета рюкзака");
const TONE_KEYS = ["main", "light", "accent", "fang", "deep", "vein"];
const checkTones = (tones, where) => {
  if (!tones || Object.keys(tones).length !== TONE_KEYS.length || !TONE_KEYS.every((k) => /^#[a-f0-9]{6}$/i.test(tones[k] ?? ""))) errors.push(`character: набор тонов ${where} неполный`);
};
for (const color of character.colors) { checkTones(color.tones, color.id); if (color.tones?.main?.toLowerCase() !== color.hex.toLowerCase()) errors.push(`character: ${color.id}: hex должен совпадать с tones.main`); }
checkTones(character.gold_tones, "gold_tones");
const ids = new Set();
const retired = new Set(items.items.filter((i) => i.retired).map((i) => i.id));
const itemRef = (id, where) => {
  if (!ids.has(id)) errors.push(`${where}: неизвестный предмет "${id}"`);
  else if (retired.has(id)) errors.push(`${where}: "${id}" снят с добычи (retired): его не выдают, не просят и не продают`);
};

const MAX_SHAPE_SIDE = 3;
const SIZE_CLASSES = ["tiny", "small", "medium", "normal"];
for (const c of SIZE_CLASSES) {
  const v = items.sizes?.[c];
  if (typeof v !== "number" || !(v > 0 && v <= 1)) errors.push(`items.sizes.${c}: число в (0, 1]`);
}
for (const c of Object.keys(items.sizes ?? {})) if (!SIZE_CLASSES.includes(c)) errors.push(`items.sizes: неизвестный класс "${c}" (есть ${SIZE_CLASSES.join(", ")}; новый класс добавь и в ItemSize в shared/src/data/types.ts)`);
const pendingSlotRefs = [];
const PLACE_REQUIRED = ["decor", "collectible"];
const LIGHT_KINDS = ["flame", "electric", "glow"];
const MATERIALS = ["wood", "shell", "glass", "metal", "ceramic", "stone", "cloth", "paper", "plastic", "rubber"];
const INTERACTS = ["feed", "sleep", "view", "write"];
const ANIM_KINDS = ["swim", "spin", "sway", "frames"];
for (const it of items.items) {
  const w = `items.${it.id}`;
  if (ids.has(it.id)) errors.push(`items: дубликат id "${it.id}"`);
  ids.add(it.id);
  if (!items.rarities[it.rarity]) errors.push(`${w}: неизвестная редкость "${it.rarity}"`);
  if (!items.categories[it.category]) errors.push(`${w}: неизвестная категория "${it.category}"`);
  for (const t of it.tags) if (!items.tags[t]) errors.push(`${w}: неизвестный тег "${t}"`);
  if (it.placement !== undefined) errors.push(`${w}: placement устарел, режимы расстановки теперь в place (notation.place)`);
  if (items.home_placeable.includes(it.category)) {
    if (it.place === undefined) {
      if (PLACE_REQUIRED.includes(it.category)) errors.push(`${w}: нужен place — список режимов расстановки (${items.place_modes.join(", ")}): ${it.category} ставится в доме всегда`);
    } else if (!Array.isArray(it.place) || it.place.length === 0) errors.push(`${w}: place — непустой список режимов (${items.place_modes.join(", ")}); вещь, которую не ставят в доме, обходится без place`);
    else {
      for (const m of it.place) if (!items.place_modes.includes(m)) errors.push(`${w}: place: неизвестный режим "${m}"`);
      if (new Set(it.place).size !== it.place.length) errors.push(`${w}: place: повторы`);
    }
  } else if (it.place !== undefined) errors.push(`${w}: place у вещи, которую нельзя ставить в доме (категория ${it.category})`);
  if (it.fixed !== undefined) {
    if (it.fixed !== true) errors.push(`${w}: fixed — true или нет поля`);
    if (it.place === undefined) errors.push(`${w}: fixed у вещи без place (в доме не ставится)`);
  }
  if (it.footprint !== undefined) {
    if (!Array.isArray(it.footprint) || it.footprint.length !== 2 || it.footprint.some((v) => typeof v !== "number" || !(v > 0 && v <= it.cm * 1.5)))
      errors.push(`${w}: footprint должен быть [ширина, глубина] в см, не больше полутора размеров вещи`);
    if (!it.place?.includes("stand")) errors.push(`${w}: footprint работает только у стоящей вещи, нужен режим stand`);
  }
  if (it.walkable !== undefined && (it.walkable !== true || !it.place?.includes("stand"))) errors.push(`${w}: walkable — true и только у стоящей вещи`);
  if (it.surface !== undefined) {
    if (!Array.isArray(it.surface) || it.surface.length !== 2 || it.surface.some((v) => typeof v !== "number" || !(v > 0 && v <= it.cm * 1.5)))
      errors.push(`${w}: surface должен быть [ширина, глубина] в см, не больше полутора размеров вещи`);
    if (!it.place?.includes("stand")) errors.push(`${w}: surface работает только у стоящей вещи, нужен режим stand`);
    if (it.surface_y !== undefined && !(typeof it.surface_y === "number" && it.surface_y >= 0 && it.surface_y < 1)) errors.push(`${w}: surface_y — доля высоты картинки от 0 до 1`);
  }
  if (it.slots !== undefined) {
    if (!it.place?.includes("stand")) errors.push(`${w}: slots работают только у стоящей вещи, нужен режим stand`);
    const slotIds = new Set();
    for (const sl of it.slots) {
      if (typeof sl.id !== "string" || slotIds.has(sl.id)) errors.push(`${w}: slots: у гнезда нужен уникальный id`);
      slotIds.add(sl.id);
      if (!(sl.x >= 0 && sl.x <= 1 && sl.y >= 0 && sl.y <= 1)) errors.push(`${w}: slots.${sl.id}: x и y — доли картинки от 0 до 1`);
      if (!Array.isArray(sl.accepts) || sl.accepts.length === 0) errors.push(`${w}: slots.${sl.id}: accepts — непустой список предметов`);
      else for (const a of sl.accepts) pendingSlotRefs.push([a, `${w}: slots.${sl.id}`]);
    }
  }
  if (!MATERIALS.includes(it.material)) errors.push(`${w}: material — один из ${MATERIALS.join(", ")} (сейчас ${JSON.stringify(it.material)}): по нему звучит находка при расчистке и тап по вещи в доме`);
  if (it.interact !== undefined) {
    if (!Array.isArray(it.interact) || it.interact.length === 0) errors.push(`${w}: interact — непустой список (${INTERACTS.join(", ")}) или нет поля`);
    else {
      for (const a of it.interact) if (!INTERACTS.includes(a)) errors.push(`${w}: interact: неизвестное действие "${a}" (есть ${INTERACTS.join(", ")}; новое добавь и в ItemInteract в shared/src/data/types.ts)`);
      if (new Set(it.interact).size !== it.interact.length) errors.push(`${w}: interact: повторы`);
      if (it.interact.includes("feed") && !it.anim?.parts?.length) errors.push(`${w}: interact feed без anim: кормить некого (нужна подвижная часть)`);
      if (it.place === undefined) errors.push(`${w}: interact у вещи без place (в доме не ставится)`);
    }
  }
  if (it.photo_area !== undefined) {
    const pa = it.photo_area;
    if (!Array.isArray(pa) || pa.length !== 4 || !pa.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => typeof v === "number" && v >= 0 && v <= 1))) errors.push(`${w}: photo_area — четыре угла [u, v] в долях 0..1`);
    if (!it.interact?.includes("view")) errors.push(`${w}: photo_area без interact view: снимок в рамку не вставить`);
  }
  if (it.anim !== undefined) {
    if (it.place === undefined) errors.push(`${w}: anim у вещи без place (в доме не ставится)`);
    if (!Array.isArray(it.anim.parts) || it.anim.parts.length === 0) errors.push(`${w}: anim.parts — непустой список частей`);
    else it.anim.parts.forEach((p, pi) => {
      const pw = `${w}: anim.parts[${pi}]`;
      if (typeof p.art !== "string" || !/^[a-z0-9_]+$/.test(p.art)) errors.push(`${pw}: art — имя картинки (snake_case латиницей, без расширения)`);
      if (!ANIM_KINDS.includes(p.kind)) errors.push(`${pw}: kind — один из ${ANIM_KINDS.join(", ")}`);
      const num = (v) => typeof v === "number" && Number.isFinite(v);
      const point = (v, name) => {
        if (!Array.isArray(v) || v.length !== 2 || v.some((x) => !num(x) || x < -0.5 || x > 1.5)) errors.push(`${pw}: ${name} — [u, v] в долях рамки`);
      };
      if (p.under !== undefined && typeof p.under !== "boolean") errors.push(`${pw}: under — true или нет поля`);
      if (!num(p.cm) || !(p.cm > 0) || !(p.cm <= it.cm * 1.5)) errors.push(`${pw}: cm — число в (0, 1.5 x cm вещи ${it.cm}]`);
      if (p.kind === "swim") {
        const a = p.area;
        if (!Array.isArray(a) || a.length !== 4 || a.some((v) => typeof v !== "number" || !(v >= 0 && v <= 1)) || !(a[0] < a[2]) || !(a[1] < a[3]))
          errors.push(`${pw}: area — [u0, v0, u1, v1], доли рамки от 0 до 1, u0 < u1 и v0 < v1`);
        if (!(p.cm < it.cm)) errors.push(`${pw}: у swim cm меньше cm вещи ${it.cm}`);
        if (p.speed !== undefined && !(typeof p.speed === "number" && p.speed > 0)) errors.push(`${pw}: speed — положительное число (см/с) или нет поля`);
      }
      if (p.kind === "spin") {
        point(p.at, "at");
        if (p.clock !== undefined && !["hour", "minute"].includes(p.clock)) errors.push(`${pw}: clock — hour или minute (стрелка часов)`);
        if (p.clock !== undefined && p.speed !== undefined) errors.push(`${pw}: у стрелки (clock) угол от времени, speed лишний`);
        if (p.clock === undefined && (!num(p.speed) || p.speed === 0 || Math.abs(p.speed) > 720)) errors.push(`${pw}: speed — градусов в секунду, не 0, по модулю до 720 (минус — против часовой)`);
      }
      if (p.kind === "sway") {
        point(p.at, "at");
        if (!num(p.amp) || !(p.amp > 0 && p.amp <= 45)) errors.push(`${pw}: amp — размах в градусах (0, 45]`);
        if (!num(p.period) || !(p.period >= 0.3 && p.period <= 20)) errors.push(`${pw}: period — секунд на качание [0.3, 20]`);
      }
      if (p.kind === "frames") {
        point(p.at, "at");
        if (!Array.isArray(p.pivot) || p.pivot.length !== 2 || p.pivot.some((x) => !num(x) || x < 0 || x > 1)) errors.push(`${pw}: pivot — [u, v] в долях кадра от 0 до 1`);
        if (!num(p.fps) || !(p.fps > 0 && p.fps <= 30)) errors.push(`${pw}: fps — кадров в секунду (0, 30]`);
      }
    });
  }
  if (it.category === "cosmetic" && !items.cosmetic_slots.includes(it.cosmetic_slot)) errors.push(`${w}: нет cosmetic_slot`);
  if (!SIZE_CLASSES.includes(it.size)) errors.push(`${w}: size должен быть одним из ${SIZE_CLASSES.join(", ")} (сейчас ${JSON.stringify(it.size)})`);
  if (typeof it.cm !== "number" || !(it.cm > 0 && it.cm <= 300)) errors.push(`${w}: cm должен быть числом сантиметров в (0, 300] (сейчас ${JSON.stringify(it.cm)})`);
  if (it.visual_weight !== undefined && (typeof it.visual_weight !== "number" || !(it.visual_weight > 0 && it.visual_weight <= 1)))
    errors.push(`${w}: visual_weight — доля квадрата иконки в (0, 1] (сейчас ${JSON.stringify(it.visual_weight)})`);

  if (it.traits !== undefined) {
    const tr = it.traits;
    const list = (key, from) => {
      if (tr[key] === undefined) return;
      if (!Array.isArray(tr[key]) || tr[key].length < 2) errors.push(`${w}: traits.${key} — список хотя бы из двух вариантов`);
      else {
        for (const id of tr[key]) if (!from[id]) errors.push(`${w}: traits.${key}: неизвестный вариант "${id}"`);
        if (new Set(tr[key]).size !== tr[key].length) errors.push(`${w}: traits.${key}: повторы`);
      }
    };
    if (tr.palette !== undefined) {
      if (typeof tr.palette !== "string" || !/^[a-z0-9_]+$/.test(tr.palette)) errors.push(`${w}: traits.palette — имя холста snake_case`);
      // холсты секретные: только таблица цветов на сервере (client/tools/art-import.py palette → api/src/palettes.json)
      else if (palettes && palettes[tr.palette]?.length !== 1000) errors.push(`${w}: нет таблицы холста ${tr.palette} в api/src/palettes.json (docs/art/raw/palette/${tr.palette}.png, python client/tools/art-import.py palette)`);
    }
    list("patterns", items.trait_patterns ?? {});
    if (tr.size !== undefined && typeof tr.size !== "boolean") errors.push(`${w}: traits.size — true или false`);
    if (!tr.palette && !tr.patterns && !tr.size) errors.push(`${w}: traits без единой приметы`);
    for (const k of Object.keys(tr)) if (!["palette", "patterns", "size"].includes(k)) errors.push(`${w}: traits: неизвестное поле "${k}"`);
  }

  if (it.light !== undefined) {
    const l = it.light;
    if (!(l.color === "trait" ? it.traits?.palette : /^#[0-9A-Fa-f]{6}$/.test(l.color ?? ""))) errors.push(`${w}: light.color — #RRGGBB или trait (тогда нужен traits.palette)`);
    if (!(l.cm > 0 && l.cm <= 300)) errors.push(`${w}: light.cm в (0, 300]`);
    if (!(l.power > 0 && l.power <= 1)) errors.push(`${w}: light.power в (0, 1]`);
    if (!LIGHT_KINDS.includes(l.kind)) errors.push(`${w}: light.kind обязателен и бывает ${LIGHT_KINDS.join(", ")} (сейчас ${JSON.stringify(l.kind)})`);
    if (l.flicker !== undefined) {
      if (l.kind !== "flame") errors.push(`${w}: light.flicker только у kind flame (у ${l.kind} свет ровный, поле убери)`);
      else if (!(l.flicker >= 0 && l.flicker <= 0.5)) errors.push(`${w}: light.flicker в [0, 0.5]`);
    }
    if (l.kind === "flame") {
      const f = l.flame;
      if (!f || typeof f !== "object") errors.push(`${w}: у light.kind flame нужен flame: { at: [u, v], cm } — точка пламени на картинке и высота язычка`);
      else {
        if (!Array.isArray(f.at) || f.at.length !== 2 || f.at.some((v) => typeof v !== "number" || !(v >= 0 && v <= 1))) errors.push(`${w}: light.flame.at — два числа в [0, 1] (доли непрозрачной рамки картинки)`);
        if (typeof f.cm !== "number" || !(f.cm > 0 && f.cm <= l.cm)) errors.push(`${w}: light.flame.cm — высота язычка в см, больше 0 и не больше light.cm`);
        for (const k of Object.keys(f)) if (!["at", "cm"].includes(k)) errors.push(`${w}: light.flame: неизвестное поле "${k}"`);
      }
    } else if (l.flame !== undefined) errors.push(`${w}: light.flame только у kind flame`);
    if (l.parts !== undefined && (l.parts !== true || !it.parts)) errors.push(`${w}: light.parts — true и только у вещи из частей (parts)`);
  }

  if (it.parts !== undefined) {
    const p = it.parts;
    if (!p || typeof p !== "object" || Array.isArray(p)) errors.push(`${w}: parts — объект`);
    else {
      for (const k of Object.keys(p)) if (!["tint", "at", "areas"].includes(k)) errors.push(`${w}: parts: неизвестное поле "${k}"`);
      if ([p.tint, p.at, p.areas].filter((v) => v !== undefined).length > 1) errors.push(`${w}: parts — один способ из tint, at, areas`);
      if (p.areas !== undefined) {
        if (!Array.isArray(p.areas) || p.areas.length === 0) errors.push(`${w}: parts.areas — непустой список зон`);
        else
          p.areas.forEach((a, i) => {
            const aw = `${w}: parts.areas[${i}]`;
            for (const k of Object.keys(a)) if (!["x", "y", "rx", "ry", "r"].includes(k)) errors.push(`${aw}: неизвестное поле "${k}"`);
            if (!(a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1)) errors.push(`${aw}: x и y — доли картинки 0..1`);
            if (!(a.rx > 0 && a.rx <= 1 && a.ry > 0 && a.ry <= 1)) errors.push(`${aw}: rx и ry в (0, 1]`);
            if (a.r !== undefined && !(Math.abs(a.r) <= 180)) errors.push(`${aw}: r — градусы в [-180, 180]`);
          });
      }
      if (p.tint !== undefined && p.tint !== true) errors.push(`${w}: parts.tint — true или нет поля`);
      if (p.at !== undefined) {
        if (!Array.isArray(p.at) || p.at.length === 0) errors.push(`${w}: parts.at — непустой список точек`);
        else
          p.at.forEach((a, i) => {
            const aw = `${w}: parts.at[${i}]`;
            for (const k of Object.keys(a)) if (!["x", "y", "w", "r", "hang", "sy", "flip", "bead", "hh"].includes(k)) errors.push(`${aw}: неизвестное поле "${k}"`);
            if (a.sy !== undefined && !(a.sy >= 0.5 && a.sy <= 3)) errors.push(`${aw}: sy в [0.5, 3]`);
            if (a.hh !== undefined && !(a.hh > 0 && a.hh <= 2 && a.hang)) errors.push(`${aw}: hh в (0, 2] и только у висящей (hang)`);
            if (a.flip !== undefined && typeof a.flip !== "boolean") errors.push(`${aw}: flip — true или false`);
            if (a.bead !== undefined && (a.bead !== true || !a.hang)) errors.push(`${aw}: bead — true и только у висящей (hang)`);
            if (!(a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1)) errors.push(`${aw}: x и y — доли основы 0..1`);
            if (!(a.w > 0 && a.w <= 1.5)) errors.push(`${aw}: w в (0, 1.5]`);
            if (a.r !== undefined && !(Math.abs(a.r) <= 180)) errors.push(`${aw}: r — градусы в [-180, 180]`);
            if (a.hang !== undefined && typeof a.hang !== "boolean") errors.push(`${aw}: hang — true или false`);
          });
      }
    }
    if (it.traits) errors.push(`${w}: у вещи из частей своих примет нет (traits), её вид задают детали`);
  }
  if (it.hang !== undefined) {
    const h = it.hang;
    const ok = h && Array.isArray(h.at) && h.at.length === 2 && h.at.every((v) => v >= 0 && v <= 1) && (h.r === undefined || Math.abs(h.r) <= 180);
    if (!ok || Object.keys(h).some((k) => !["at", "r"].includes(k))) errors.push(`${w}: hang — { at: [доли 0..1, 0..1], r?: градусы в [-180, 180] }`);
  }

  const s = it.shape;
  if (!Array.isArray(s) || !s.length || s.some((r) => typeof r !== "string" || r.length !== s[0].length || /[^#.]/.test(r) || !r.includes("#") && s.length === 1))
    errors.push(`${w}: некорректная shape ${JSON.stringify(s)}`);
  else {
    const sw = s[0].length, sh = s.length;
    if (sw > MAX_SHAPE_SIDE || sh > MAX_SHAPE_SIDE) errors.push(`${w}: фигура ${sw}x${sh} не влезает в самое маленькое поле ${MAX_SHAPE_SIDE}x${MAX_SHAPE_SIDE}`);
  }
}
for (const [id, c] of Object.entries(items.trait_colors ?? {})) if (!/^#[0-9A-Fa-f]{6}$/.test(c.hex ?? "") || !c.name) errors.push(`items.trait_colors.${id}: нужны name и hex вида #RRGGBB`);
for (const [id, z] of Object.entries(items.trait_sizes ?? {}))
  if (!z.name || !(z.scale > 0.5 && z.scale < 2) || !(z.weight > 0)) errors.push(`items.trait_sizes.${id}: нужны name, scale в (0.5, 2) и weight > 0`);
if (items.items.some((it) => it.traits?.size) && Object.keys(items.trait_sizes ?? {}).length < 2) errors.push("items.trait_sizes: нужно хотя бы два класса размера");
for (const st of items.sets) for (const id of st.items) itemRef(id, `sets.${st.id}`);
for (const st of items.sets) {
  for (const id of st.items) {
    const it = items.items.find((x) => x.id === id);
    if (it && it.set !== st.id) errors.push(`items.${id}: в коллекции ${st.id}, но set = ${JSON.stringify(it.set)}`);
  }
  if (!upgrades.stats[st.bonus?.stat] || typeof st.bonus?.value !== "number") errors.push(`sets.${st.id}.bonus: нужен stat из upgrades.json → stats и числовое value`);
  if (items.sets.filter((x) => x.items.some((id) => st.items.includes(id))).length > 1) errors.push(`sets.${st.id}: предмет не может быть в двух коллекциях`);
}
for (const it of items.items) if (it.set && !items.sets.some((st) => st.id === it.set && st.items.includes(it.id)))
  errors.push(`items.${it.id}: set "${it.set}" не содержит этот предмет`);

const locIds = new Set(events.locations.map((l) => l.id));
const eventIds = new Set(events.events.map((e) => e.id));
const kinds = new Set(Object.keys(world.seasons.list[0].kind_mult));
const obtainable = new Set();
const DIFFS = events.difficulties ?? {};
const ORGANIC_MIN_CELLS = 20;
const baseStamina = upgrades.stats.sortie_stamina.base;
for (const [id, s] of Object.entries(events.site_sizes ?? {})) {
  if (s.unlock_level !== undefined && !(Number.isInteger(s.unlock_level) && s.unlock_level >= 1)) errors.push(`events.site_sizes.${id}: unlock_level — целое >= 1`);
}
if (!Number.isInteger(events.travel_cost) || events.travel_cost < 1) errors.push("events.travel_cost: целое >= 1");
for (const [id, d] of Object.entries(DIFFS)) {
  const w = `events.difficulties.${id}`;
  if (!Number.isInteger(d.layers) || d.layers < 1) errors.push(`${w}.layers: целое >= 1`);
  if (!Number.isInteger(d.unlock_level) || d.unlock_level < 1) errors.push(`${w}.unlock_level: целое >= 1`);
  if (!(d.cells_mult > 0 && d.cells_mult <= 1)) errors.push(`${w}.cells_mult: число в (0, 1]`);
  if (!(d.clusters_mult >= 1)) errors.push(`${w}.clusters_mult: число >= 1`);
  if (!(d.items_mult >= 1)) errors.push(`${w}.items_mult: число >= 1`);
  if (!(d.xp_mult > 0)) errors.push(`${w}.xp_mult: число > 0`);
  for (const [r, m] of Object.entries(d.rarity_mult ?? {})) {
    if (!items.rarities[r]) errors.push(`${w}.rarity_mult: неизвестная редкость "${r}"`);
    if (!(m > 0)) errors.push(`${w}.rarity_mult.${r}: число > 0`);
  }
  if (!/^#[0-9a-f]{6}$/i.test(d.color ?? "")) errors.push(`${w}.color: #rrggbb`);
}
if (!DIFFS.easy) errors.push("events.difficulties: нужна простая сложность easy (обучение и места без сложности)");
const dw = events.difficulty_weights ?? [];
if (dw[0]?.from_level !== 1) errors.push("events.difficulty_weights: первая строка с from_level 1");
dw.forEach((row, i) => {
  const w = `events.difficulty_weights[${i}]`;
  if (i > 0 && !(row.from_level > dw[i - 1].from_level)) errors.push(`${w}: from_level по возрастанию`);
  if (!Object.values(row.weights).some((v) => v > 0)) errors.push(`${w}: нужен хотя бы один вес > 0`);
  for (const [id, v] of Object.entries(row.weights)) {
    if (!DIFFS[id]) errors.push(`${w}: неизвестная сложность "${id}"`);
    else if (v > 0 && DIFFS[id].unlock_level > row.from_level) errors.push(`${w}: "${id}" открывается с ${DIFFS[id].unlock_level}-го уровня, а выпадает с ${row.from_level}-го`);
  }
});
const sw = events.size_weights ?? [];
if (sw.length > 0 && sw[0].from_level !== 1) errors.push("events.size_weights: первая строка с from_level 1");
sw.forEach((row, i) => {
  const w = `events.size_weights[${i}]`;
  if (i > 0 && !(row.from_level > sw[i - 1].from_level)) errors.push(`${w}: from_level по возрастанию`);
  for (const [id, v] of Object.entries(row.weights ?? {})) {
    if (!events.site_sizes[id]) errors.push(`${w}: неизвестный размер "${id}"`);
    if (!(typeof v === "number" && v > 0)) errors.push(`${w}: вес "${id}" — число > 0 (убрать размер совсем нельзя: в зоне может не остаться событий)`);
  }
});
for (const [id, d] of Object.entries(DIFFS)) {
  const first = dw.find((row) => (row.weights[id] ?? 0) > 0);
  if (first && first.from_level !== d.unlock_level) errors.push(`events.difficulties.${id}: unlock_level ${d.unlock_level}, а в весах она появляется с ${first.from_level}-го`);
}
const slots = events.site_slots?.by_level ?? [];
if (slots[0]?.from_level !== 1) errors.push("events.site_slots.by_level: первая строка с from_level 1");
slots.forEach((row, i) => {
  if (!Number.isInteger(row.count) || row.count < 1) errors.push(`events.site_slots.by_level[${i}]: count — целое >= 1`);
  if (i > 0 && !(row.from_level > slots[i - 1].from_level)) errors.push(`events.site_slots.by_level[${i}]: from_level по возрастанию`);
});
const maxSlots = Math.max(1, ...slots.map((r) => r.count));
const stagger = events.site_slots?.lifetime_stagger ?? [];
if (stagger[0] !== 1 || stagger.some((v) => !(v > 0 && v <= 1))) errors.push("events.site_slots.lifetime_stagger: доли в (0, 1], первая 1");
const SHAPES = ["round", "diamond", "star"];
for (const r of Object.keys(items.rarities)) if (!SHAPES.includes(events.markers?.shape_by_rarity?.[r])) errors.push(`events.markers.shape_by_rarity.${r}: одна из ${SHAPES.join(", ")}`);
const frames = new Set(events.markers?.frames ?? []);
const GROUND_COVER = 0.4;
const siteHitsEstimate = (e, cells, layers) => {
  const entries = Object.entries(e.ground ?? {}).filter(([g]) => !events.ground[g]?.deck);
  const total = entries.reduce((s, [, wt]) => s + wt, 0);
  const mean = total > 0 ? entries.reduce((s, [g, wt]) => s + wt * (events.ground[g]?.hardness ?? 1), 0) / total : 1;
  return cells * layers * (1 + GROUND_COVER * (mean - 1));
};
const cellsAt = (e, d) => e.cells_override ?? Math.max(ORGANIC_MIN_CELLS, Math.round(events.site_sizes[e.size].cells * (DIFFS[d]?.cells_mult ?? 1)));
const loose = events.clean?.loose_threshold;
if (typeof loose !== "number" || loose <= 0 || loose > 1) errors.push("events.clean.loose_threshold: число в (0, 1]");
for (const [style, d] of Object.entries(events.clean.styles ?? {})) {
  if (!(d.brush > 0 && d.brush <= 1)) errors.push(`events.clean.styles.${style}.brush: число в (0, 1]`);
  if (!(d.strength > 0 && d.strength <= 1)) errors.push(`events.clean.styles.${style}.strength: число в (0, 1]`);
  if (!(d.follow > 0 && d.follow <= 1)) errors.push(`events.clean.styles.${style}.follow: число в (0, 1]`);
}
if (!events.ground.sand) errors.push("events.ground: нужна порода sand (фон каждого слоя)");
for (const [id, g] of Object.entries(events.ground)) {
  if (!Number.isInteger(g.hardness) || g.hardness < 1) errors.push(`events.ground.${id}: hardness должно быть целым >= 1`);
  if (!Number.isInteger(g.journal_goal) || g.journal_goal < 1) errors.push(`events.ground.${id}: journal_goal должно быть целым >= 1`);
  if (!/^#[0-9a-f]{6}$/i.test(g.color)) errors.push(`events.ground.${id}: color должен быть #rrggbb`);
  if (!events.clean.styles?.[g.clean_style]) errors.push(`events.ground.${id}: clean_style "${g.clean_style}" не описан в events.clean.styles`);
  if (!["speckle", "smooth", "chips", "blocks", "boards"].includes(g.texture)) errors.push(`events.ground.${id}: texture "${g.texture}" неизвестна`);
  if (g.solid !== undefined && typeof g.solid !== "boolean") errors.push(`events.ground.${id}: solid должно быть true или false`);
  if (g.chunks !== undefined && !(Array.isArray(g.chunks) && g.chunks.length === 2 && g.chunks.every((n) => Number.isInteger(n) && n >= 0) && g.chunks[0] <= g.chunks[1])) errors.push(`events.ground.${id}: chunks должно быть [min, max], целые >= 0, min <= max`);
  if (g.deck !== undefined && typeof g.deck !== "boolean") errors.push(`events.ground.${id}: deck должно быть true или false`);
  if (g.dust !== undefined && typeof g.dust !== "boolean") errors.push(`events.ground.${id}: dust должно быть true или false`);
  if (g.dust === false && !(g.chunks && g.chunks[0] >= 1)) errors.push(`events.ground.${id}: без пыли (dust: false) нужен хотя бы один кусок на клетку (chunks[0] >= 1)`);
  if (typeof g.clean_hint !== "string" || !g.clean_hint.trim()) errors.push(`events.ground.${id}: нет подсказки clean_hint`);
}
for (const e of events.events) {
  const w = `events.${e.id}`;
  if (!kinds.has(e.kind)) errors.push(`${w}: неизвестный kind "${e.kind}"`);
  const size = events.site_sizes[e.size];
  if (!size) errors.push(`${w}: неизвестный size "${e.size}"`);
  else {
    const cells = e.cells_override ?? size.cells;
    if (!Number.isInteger(cells) || cells < 9) errors.push(`${w}: клеток поля должно быть целое >= 9 (влезает фигура 3x3)`);
    if (e.items_per_site[1] > cells) errors.push(`${w}: предметов больше, чем клеток`);
    if (e.items_per_site[0] > e.items_per_site[1]) errors.push(`${w}: items_per_site min > max`);
  }
  for (const l of [e.location, ...(e.alt_locations ?? [])]) if (!locIds.has(l)) errors.push(`${w}: неизвестная зона "${l}"`);
  for (const l of e.loot) { itemRef(l.item, w); if (!e.dev) obtainable.add(l.item); }
  for (const g of e.guaranteed ?? []) { itemRef(g, `${w}.guaranteed`); if (!e.dev) obtainable.add(g); }
  if (e.dev !== undefined && e.dev !== true) errors.push(`${w}: dev бывает только true`);
  if (e.scripted !== undefined && e.scripted !== true) errors.push(`${w}: scripted бывает только true`);
  if (e.stamina !== undefined && !((e.dev || e.scripted) && Number.isInteger(e.stamina) && e.stamina > 0)) errors.push(`${w}: stamina — целое > 0 и только у тестового (dev: true) или обучающего (scripted: true) события`);
  if (e.requires) itemRef(e.requires, `${w}.requires`);
  if (e.layers !== undefined) errors.push(`${w}: layers у события больше нет, слои задаёт сложность места (difficulties)`);
  if (e.difficulty !== undefined && !DIFFS[e.difficulty]) errors.push(`${w}: неизвестная сложность "${e.difficulty}"`);
  if (e.marker?.frame !== undefined && !frames.has(e.marker.frame)) errors.push(`${w}: рамки маркера "${e.marker.frame}" нет в events.markers.frames`);
  if (size && !e.dev && !e.scripted) {
    for (const d of e.difficulty ? [e.difficulty] : Object.keys(DIFFS)) {
      const n = cellsAt(e, d);
      const hits = siteHitsEstimate(e, n, DIFFS[d]?.layers ?? 1);
      const mini = e.cells_override !== undefined && e.cells_override < ORGANIC_MIN_CELLS;
      if (!mini && hits <= baseStamina) errors.push(`${w}: при сложности ${d} около ${Math.round(hits)} ударов на всё поле, не больше базовых сил ${baseStamina}: место выкапывается за один заход`);
      const most = Math.round(e.items_per_site[1] * (DIFFS[d]?.items_mult ?? 1));
      if (most > n) errors.push(`${w}: при сложности ${d} находок до ${most}, а клеток ${n}`);
    }
  }
  if (!e.ground || Object.keys(e.ground).length === 0) errors.push(`${w}: нет ground (породы места раскопок)`);
  for (const [g, weight] of Object.entries(e.ground ?? {})) {
    if (!events.ground[g]) errors.push(`${w}: неизвестная порода "${g}"`);
    if (!(weight > 0)) errors.push(`${w}: вес породы "${g}" должен быть > 0`);
  }
  if (e.weather_trigger && !world.weather.types.some((t) => t.id === e.weather_trigger)) errors.push(`${w}: неизвестная погода "${e.weather_trigger}"`);
}

const GROUND_LETTERS = { s: "sand", g: "shell_grit", c: "clay", l: "limestone" };
for (const e of events.events) {
  if (e.scripted && !tutorial.lessons.some((l) => l.event === e.id)) errors.push(`events.${e.id}: scripted без урока в tutorial.json`);
}
for (const l of tutorial.lessons) {
  const w = `tutorial.${l.id}`;
  const ev = events.events.find((e) => e.id === l.event);
  if (!ev || !ev.scripted) { errors.push(`${w}: событие "${l.event}" не найдено или без scripted: true`); continue; }
  const gw = l.grid[0]?.length ?? 0;
  if (!(l.grid.length > 0 && gw > 0) || l.grid.some((r) => r.length !== gw || /[^#.]/.test(r))) errors.push(`${w}: grid — прямоугольник из # и .`);
  const cells = l.grid.join("").split("#").length - 1;
  if (cells !== (ev.cells_override ?? events.site_sizes[ev.size].cells)) errors.push(`${w}: клеток в grid ${cells}, а в событии ${ev.cells_override ?? events.site_sizes[ev.size].cells}`);
  const lessonLayers = DIFFS[ev.difficulty ?? "easy"]?.layers ?? 1;
  if (l.ground.length !== lessonLayers) errors.push(`${w}: слоёв в ground ${l.ground.length}, а у сложности события ${lessonLayers}`);
  for (const [n, rows] of l.ground.entries()) {
    if (rows.length !== l.grid.length || rows.some((r) => r.length !== gw)) { errors.push(`${w}.ground[${n}]: форма не совпадает с grid`); continue; }
    rows.forEach((r, y) => [...r].forEach((ch, x) => {
      const open = l.grid[y][x] === "#";
      if (open && !GROUND_LETTERS[ch]) errors.push(`${w}.ground[${n}]: в клетке (${x}, ${y}) нужна буква породы (s g c l), а там "${ch}"`);
      if (!open && ch !== ".") errors.push(`${w}.ground[${n}]: вне поля (${x}, ${y}) должна быть точка`);
    }));
  }
  if (l.items.length === 0) errors.push(`${w}: нет находок`);
  for (const it of l.items) {
    itemRef(it.item, w);
    if (![0, 1, 2, 3].includes(it.rot)) errors.push(`${w}: rot ${it.rot} (нужно 0..3)`);
    if (!Number.isInteger(it.layer) || it.layer < 1 || it.layer > l.ground.length) errors.push(`${w}: layer ${it.layer} вне 1..${l.ground.length}`);
    if (!Number.isInteger(it.count) || it.count < 1) errors.push(`${w}: count находки — целое >= 1`);
  }
  if (ev.items_per_site[0] !== l.items.length || ev.items_per_site[1] !== l.items.length) errors.push(`${w}: items_per_site события должен быть [${l.items.length}, ${l.items.length}]`);
  for (const id of Object.keys(l.goals.found ?? {})) itemRef(id, `${w}.goals`);
  if (!l.goals.found && !l.goals.cleaned) errors.push(`${w}: у урока нет целей (goals)`);
  if (!Number.isInteger(l.hints) || l.hints < 0) errors.push(`${w}: hints — целое >= 0`);
  if (!Number.isInteger(l.reward?.shells) || l.reward.shells < 0) errors.push(`${w}: reward.shells — целое >= 0`);
  if (l.sieve) {
    const goalItems = l.goals.cleaned ?? Object.keys(l.goals.found ?? {}).length;
    if (!Number.isInteger(l.sieve.layers_per_fill) || l.sieve.layers_per_fill < 1) errors.push(`${w}: sieve.layers_per_fill — целое >= 1`);
    if (l.sieve.lock_leave !== undefined && typeof l.sieve.lock_leave !== "boolean") errors.push(`${w}: sieve.lock_leave — true или false`);
    for (const f of l.sieve.first_loot ?? []) {
      itemRef(f.item, `${w}.sieve.first_loot`);
      if (!Number.isInteger(f.count) || f.count < 1) errors.push(`${w}.sieve.first_loot: count — целое >= 1`);
    }
    if (l.sieve.layers_per_fill > goalItems) errors.push(`${w}: sieve.layers_per_fill ${l.sieve.layers_per_fill} больше числа целей урока (${goalItems}): сито может не наполниться`);
  }
}
const spoonCost = crafting.recipes.find((r) => r.id === "spoon_shovel")?.shells ?? 0;
if ((tutorial.lessons[0]?.reward.shells ?? 0) < spoonCost) errors.push(`tutorial: награда урока 1 меньше цены крафта совка (${spoonCost})`);

for (const it of items.items) {
  if (it.category !== "upgrade") {
    if (it.claw) errors.push(`items.${it.id}: claw бывает только у категории upgrade`);
    continue;
  }
  const w = `items.${it.id}`;
  if (!["tool", "gadget"].includes(it.claw)) errors.push(`${w}: нужен claw (tool или gadget)`);
  const eff = it.effect;
  if (it.claw === "tool" && eff?.stat !== "ground_tool") errors.push(`${w}: инструмент (tool) должен иметь effect ground_tool`);
  if (it.claw === "gadget" && eff?.stat === "ground_tool") errors.push(`${w}: ground_tool бывает только у инструмента (tool)`);
  if (eff?.stat === "ground_tool") {
    const entries = Object.entries(eff.value ?? {});
    if (entries.length === 0) errors.push(`${w}: ground_tool: пусто`);
    for (const [g, v] of entries) {
      const def = events.ground[g];
      if (!def) { errors.push(`${w}: ground_tool: неизвестная порода "${g}"`); continue; }
      if (v.hits === undefined && v.clean === undefined) errors.push(`${w}: ground_tool.${g}: нужны hits и/или clean`);
      if (v.hits !== undefined && (!Number.isInteger(v.hits) || v.hits < 1 || v.hits >= def.hardness))
        errors.push(`${w}: ground_tool.${g}.hits: целое от 1 до твёрдости породы - 1 (${def.hardness - 1})`);
      for (const k of Object.keys(v.clean ?? {})) {
        if (!["brush", "strength", "follow"].includes(k)) errors.push(`${w}: ground_tool.${g}.clean: неизвестное поле "${k}"`);
        else if (!(v.clean[k] > 0 && v.clean[k] <= 1)) errors.push(`${w}: ground_tool.${g}.clean.${k}: число в (0, 1]`);
      }
    }
  }
}
for (const [evId, loot] of Object.entries(events.legacy_loot ?? {})) {
  if (!events.events.some((e) => e.id === evId)) errors.push(`events.legacy_loot: неизвестное событие "${evId}"`);
  if (!Array.isArray(loot) || loot.length === 0) errors.push(`events.legacy_loot.${evId}: непустой список пар [предмет, вес]`);
  else for (const pair of loot) {
    if (!Array.isArray(pair) || pair.length !== 2 || !ids.has(pair[0]) || !(pair[1] > 0)) errors.push(`events.legacy_loot.${evId}: пара ${JSON.stringify(pair)} — [id предмета, вес > 0]`);
  }
}
for (const e of events.events) {
  for (const l of e.loot) {
    const cap = items.items.find((i) => i.id === l.item)?.stack ?? 1;
    if (l.stack && l.stack[1] > cap) errors.push(`events.${e.id}: ${l.item}: stack ${l.stack[1]} больше стопки предмета (${cap})`);
  }
}

{
  const r = merchants.rules;
  const first = merchants.merchants.find((m) => m.id === r.first_visitor);
  if (!first) errors.push(`merchants.rules.first_visitor: нет торговца "${r.first_visitor}"`);
  else if (first.rare) errors.push(`merchants.rules.first_visitor: "${first.id}" редкий, в первый день приходит постоянный`);
  if (r.friendship_levels.length !== r.friendship_bonuses.length) errors.push("merchants.rules: friendship_levels и friendship_bonuses разной длины");
  r.friendship_bonuses.forEach((b, i) => { if (b.level !== i + 1) errors.push(`merchants.rules.friendship_bonuses[${i}]: level должен быть ${i + 1}`); });
  if (r.friendship_levels.some((t, i) => i > 0 && t <= r.friendship_levels[i - 1])) errors.push("merchants.rules.friendship_levels: пороги должны расти");
  if (!(r.orders_per_visit[0] >= 1 && r.orders_per_visit[0] <= r.orders_per_visit[1])) errors.push("merchants.rules.orders_per_visit: нужно [мин >= 1, макс >= мин]");
  if (!(r.friendship_per_shells.points >= 0 && r.friendship_per_shells.per >= 1 && r.friendship_per_order >= 0)) errors.push("merchants.rules: friendship_per_shells (points >= 0, per >= 1) и friendship_per_order (>= 0)");
  if (!(r.stock_copies >= 1)) errors.push("merchants.rules.stock_copies: хотя бы 1");
  for (const fr of r.friendship_rewards ?? []) {
    if (!(Number.isInteger(fr.level) && fr.level >= 2 && fr.level <= r.friendship_levels.length)) errors.push(`merchants.rules.friendship_rewards: уровень ${fr.level} вне 2..${r.friendship_levels.length}`);
    if (!(fr.shells > 0 || fr.pearls > 0 || fr.items?.length)) errors.push(`merchants.rules.friendship_rewards: у уровня ${fr.level} пустая награда`);
  }
  if (merchants.merchants.filter((m) => !m.rare).length < 2) errors.push("merchants: постоянных торговцев должно быть хотя бы двое (цикл без повторов подряд)");
}
for (const m of merchants.merchants) {
  if (m.rare && !(m.rare_chance > 0 && m.rare_chance < 1 && m.cooldown_days >= 1)) errors.push(`merchants.${m.id}: у редкого нужны rare_chance (0..1) и cooldown_days (>= 1)`);
  if (m.stock_size > m.stock_pool.length) errors.push(`merchants.${m.id}: stock_size больше пула товаров`);
  if (m.wanted_pool.length < merchants.rules.orders_per_visit[1]) errors.push(`merchants.${m.id}: в wanted_pool меньше предметов, чем максимум заказов`);
  for (const lvl of Object.keys(m.friendship_exclusives ?? {})) if (!(Number(lvl) >= 1 && Number(lvl) <= merchants.rules.friendship_levels.length)) errors.push(`merchants.${m.id}: friendship_exclusives: нет уровня "${lvl}"`);
  for (const t of Object.keys(items.tags)) if (m.affinity[t] === undefined) errors.push(`merchants.${m.id}: нет affinity для "${t}"`);
  for (const s of m.stock_pool) {
    itemRef(s.item, `merchants.${m.id}.stock`); obtainable.add(s.item);
    if (items.items.find((i) => i.id === s.item)?.exclusive) errors.push(`merchants.${m.id}: продаёт эксклюзив "${s.item}"`);
  }
  for (const x of m.wanted_pool) itemRef(x, `merchants.${m.id}.wanted`);
  for (const x of Object.values(m.friendship_exclusives ?? {})) itemRef(x, `merchants.${m.id}.exclusives`);
  for (const g of m.gift_pool ?? []) {
    itemRef(g.item, `merchants.${m.id}.gift_pool`);
    const def = items.items.find((i) => i.id === g.item);
    if (def?.unique || def?.exclusive) errors.push(`merchants.${m.id}.gift_pool: "${g.item}" уникальный или эксклюзив, дарить его каждый день нельзя`);
    if (!(g.weight > 0)) errors.push(`merchants.${m.id}.gift_pool: вес "${g.item}" должен быть > 0`);
  }
  if (m.unlock_level !== undefined && (m.rare || !(Number.isInteger(m.unlock_level) && m.unlock_level >= 1))) errors.push(`merchants.${m.id}.unlock_level: целое >= 1 и только у постоянного торговца`);
}

{
  const ids = new Set();
  for (const n of hub.nodes) {
    if (ids.has(n.id)) errors.push(`hub: повтор id "${n.id}"`);
    ids.add(n.id);
  }
  const homeIds = new Set(progression.homes.map((h) => h.id));
  const zoneIds = new Set(events.locations.map((l) => l.id));
  const regions = new Map();
  const merchantIds = new Set(merchants.merchants.map((m) => m.id));
  for (const r of hub.regions ?? []) {
    if (regions.has(r.id)) errors.push(`hub.regions: повтор id "${r.id}"`);
    regions.set(r.id, r);
    if (!r.name || !r.desc || !r.journal) errors.push(`hub.regions.${r.id}: нужны name, desc и journal (заметка для дневника)`);
    if (r.status !== undefined && r.status !== "soon") errors.push(`hub.regions.${r.id}: status бывает только "soon"`);
    if (r.status !== "soon" && !(Number.isInteger(r.unlock_level) && r.unlock_level >= 1)) errors.push(`hub.regions.${r.id}: нужен unlock_level (целое от 1) или status "soon"`);
    if (r.merchant !== undefined && !merchantIds.has(r.merchant)) errors.push(`hub.regions.${r.id}: нет торговца "${r.merchant}"`);
    if (r.status !== "soon" && !hub.nodes.some((n) => n.region === r.id)) errors.push(`hub.regions.${r.id}: открываемый регион без точек на карте`);
    const inUnit = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === "number" && v >= 0 && v <= 1);
    if (r.map !== undefined && !/^[a-z0-9_]+$/.test(r.map)) errors.push(`hub.regions.${r.id}: map — имя картинки в snake_case`);
    if (r.island) {
      if (!Array.isArray(r.island.shape) || r.island.shape.length < 3 || !r.island.shape.every(inUnit)) errors.push(`hub.regions.${r.id}: island.shape — не меньше 3 точек [x, y] в долях 0..1`);
      if (r.island.label !== undefined && !inUnit(r.island.label)) errors.push(`hub.regions.${r.id}: island.label — [x, y] в долях 0..1`);
      if (r.island.count !== undefined && !inUnit(r.island.count)) errors.push(`hub.regions.${r.id}: island.count — [x, y] в долях 0..1`);
      for (const f of r.island.fx ?? []) {
        if (!inUnit(f.at) || (f.to !== undefined && !inUnit(f.to))) errors.push(`hub.regions.${r.id}: island.fx.at и to — [x, y] в долях 0..1`);
        if (!["waterfall", "smoke"].includes(f.kind)) errors.push(`hub.regions.${r.id}: island.fx.kind бывает waterfall, smoke`);
        if (f.kind === "waterfall" && !f.to) errors.push(`hub.regions.${r.id}: у водопада нужен to (низ)`);
      }
      if (r.island.fog !== undefined && (!Array.isArray(r.island.fog) || r.island.fog.length < 3 || !r.island.fog.every(inUnit))) errors.push(`hub.regions.${r.id}: island.fog — не меньше 3 точек [x, y] в долях 0..1`);
      for (const l of r.island.lights ?? []) {
        if (!inUnit(l.at)) errors.push(`hub.regions.${r.id}: island.lights.at — [x, y] в долях 0..1`);
        if (!["beacon", "windows", "lava"].includes(l.kind)) errors.push(`hub.regions.${r.id}: island.lights.kind бывает beacon, windows, lava`);
      }
    }
  }
  if (!regions.size) errors.push("hub: нет ни одного региона (regions)");
  const homeRegion = hub.nodes.find((n) => n.kind === "home")?.region;
  if (homeRegion && regions.get(homeRegion)?.unlock_level !== 1) errors.push(`hub: регион дома "${homeRegion}" должен быть открыт с 1-го уровня`);
  for (const n of hub.nodes) {
    const region = regions.get(n.region);
    if (!region) errors.push(`hub.${n.id}: нет региона "${n.region}"`);
    else if (n.kind === "zone" && region.status !== "soon") {
      const zone = events.locations.find((l) => l.id === n.ref);
      if (zone && zone.unlock_level < region.unlock_level) errors.push(`hub.${n.id}: зона открывается (ур. ${zone.unlock_level}) раньше своего региона "${region.id}" (ур. ${region.unlock_level})`);
    }
  }
  for (const n of hub.nodes) {
    if (!["home", "zone", "workshop", "fair", "event", "friend_home"].includes(n.kind)) errors.push(`hub.${n.id}: неизвестный kind "${n.kind}"`);
    if ((n.kind === "workshop" || n.kind === "fair" || n.kind === "event" || n.kind === "friend_home") && !n.name) errors.push(`hub.${n.id}: у ${n.kind} нужен name`);
    if (n.kind === "workshop" && n.ref) errors.push(`hub.${n.id}: у мастерской не нужен ref (мастер в crafting.json)`);
    if ((n.kind === "home" || n.kind === "zone") && n.name) errors.push(`hub.${n.id}: у ${n.kind} имя берётся из данных дома или зоны, name не нужен`);
    if (n.kind === "home" && !homeIds.has(n.ref)) errors.push(`hub.${n.id}: нет дома "${n.ref}"`);
    if (n.kind === "zone" && !zoneIds.has(n.ref)) errors.push(`hub.${n.id}: нет зоны "${n.ref}"`);
    if (n.kind === "friend_home" && (!n.ref || !merchantIds.has(n.ref))) errors.push(`hub.${n.id}: у friend_home нужен ref — id торговца из merchants.json`);
    if (n.kind === "friend_home" && n.status !== "soon" && !load("npc_homes.json").homes.some((h) => h.merchant === n.ref))
      errors.push(`hub.${n.id}: у торговца "${n.ref}" нет дома в npc_homes.json, нужен status "soon"`);
    if ((n.kind === "fair" || n.kind === "event") && n.ref) errors.push(`hub.${n.id}: у ${n.kind} не нужен ref`);
    if ((n.kind === "fair" || n.kind === "event") && n.status !== "soon") errors.push(`hub.${n.id}: ${n.kind} пока без логики, нужен status "soon"`);
    if (!["grass", "sand", "rock", "shore"].includes(n.biome)) errors.push(`hub.${n.id}: неизвестный biome "${n.biome}"`);
    if (!(n.pos.length === 2 && n.pos.every((v) => v >= 0 && v <= 1))) errors.push(`hub.${n.id}: pos должен быть [x, y] в долях 0..1`);
    if (n.kind === "zone") {
      const spots = n.spots ?? [];
      if (spots.length < maxSlots) errors.push(`hub.${n.id}: точек маркеров (spots) ${spots.length}, а мест в зоне бывает до ${maxSlots}`);
      if (spots.some((p) => !(p.length === 2 && p.every((v) => v >= 0 && v <= 1)))) errors.push(`hub.${n.id}: spots — [x, y] в долях 0..1`);
    } else if (n.spots) errors.push(`hub.${n.id}: spots бывают только у зоны (kind zone)`);
    if (n.kind === "zone" && !(Array.isArray(n.area) && n.area.length >= 3 && n.area.every((p) => p.length === 2 && p.every((v) => v >= 0 && v <= 1)))) errors.push(`hub.${n.id}: у зоны нужен area — территория, не меньше 3 точек [x, y] в долях 0..1`);
    if (n.kind !== "zone" && n.area) errors.push(`hub.${n.id}: area бывает только у зоны`);
    for (const to of n.links) if (!ids.has(to)) errors.push(`hub.${n.id}: тропа к несуществующей точке "${to}"`);
    if (n.links.includes(n.id)) errors.push(`hub.${n.id}: тропа к самой себе`);
  }
  for (const z of zoneIds) if (!hub.nodes.some((n) => n.kind === "zone" && n.ref === z)) errors.push(`hub: зоны "${z}" нет на карте`);
  if (!hub.nodes.some((n) => n.kind === "home")) errors.push("hub: на карте нет ни одного дома");
  if (hub.nodes.filter((n) => n.kind === "workshop").length !== 1) errors.push("hub: мастерская (kind workshop) должна быть на карте ровно одна");
  const adj = new Map(hub.nodes.map((n) => [n.id, new Set()]));
  for (const n of hub.nodes) for (const to of n.links) if (adj.has(to)) { adj.get(n.id).add(to); adj.get(to).add(n.id); }
  const start = hub.nodes.find((n) => n.kind === "home")?.id;
  const seen = new Set(start ? [start] : []);
  for (const id of seen) for (const next of adj.get(id) ?? []) seen.add(next);
  for (const n of hub.nodes) if (!seen.has(n.id)) errors.push(`hub.${n.id}: до точки не ведут тропы от дома`);
}

{
  const UNITS = ["count", "pct", "min"];
  const maxLevel = progression.crab_level.max_level;
  for (const [id, st] of Object.entries(upgrades.stats)) if (!UNITS.includes(st.unit)) errors.push(`upgrades.stats.${id}.unit: одно из ${UNITS.join(", ")}`);
  const trackIds = new Set();
  for (const t of upgrades.tracks) {
    const w = `upgrades.${t.id}`;
    if (trackIds.has(t.id)) errors.push(`${w}: id повторяется`);
    trackIds.add(t.id);
    if (!upgrades.stats[t.stat]) errors.push(`${w}: неизвестный stat "${t.stat}"`);
    if (!Number.isInteger(t.max_level) || t.max_level < 1) errors.push(`${w}.max_level: целое >= 1`);
    if (t.levels && t.levels.length !== t.max_level) errors.push(`${w}: levels.length != max_level`);
    if (!t.levels && typeof t.per_level !== "number") errors.push(`${w}: нужен per_level или levels`);
    if (!/^shells\s*=\s*[\d.]+\s*\*\s*[\d.]+\s*\^\s*level$/.test(t.cost_formula ?? "")) errors.push(`${w}.cost_formula: ожидается "shells = A * B^level"`);
    if (t.requires_level !== undefined && !(Number.isInteger(t.requires_level) && t.requires_level >= 1 && t.requires_level <= maxLevel)) {
      errors.push(`${w}.requires_level: уровень вне 1..max_level`);
    }
    if ("material_tiers" in t) errors.push(`${w}: material_tiers больше не поддерживается, улучшения стоят только блёстки`);
  }
  for (const t of upgrades.tracks) {
    if (t.stat !== "travel_regen_minutes" || t.levels) continue;
    if (upgrades.stats.travel_regen_minutes.base + t.per_level * t.max_level < 1) errors.push(`upgrades.${t.id}: восстановление на максимуме меньше минуты`);
  }
  const perks = upgrades.perks;
  if (!perks || !Array.isArray(perks.list)) errors.push("upgrades.perks: нужен список list");
  else {
    if (!(Number.isInteger(perks.points?.per_level) && perks.points.per_level >= 1)) errors.push("upgrades.perks.points.per_level: целое >= 1");
    if (typeof perks.reset?.first_free !== "boolean" || !(Number.isInteger(perks.reset?.pearls) && perks.reset.pearls >= 0)) {
      errors.push("upgrades.perks.reset: first_free (true/false) и pearls (целое >= 0)");
    }
    const perkIds = new Set();
    for (const p of perks.list) {
      const w = `upgrades.perks.${p.id}`;
      if (perkIds.has(p.id) || trackIds.has(p.id)) errors.push(`${w}: id повторяется (среди перков или треков)`);
      perkIds.add(p.id);
      if (!upgrades.stats[p.stat]) errors.push(`${w}: неизвестный stat "${p.stat}"`);
      if (typeof p.per_rank !== "number" || p.per_rank === 0) errors.push(`${w}.per_rank: число, не 0`);
      if (!Number.isInteger(p.max_rank) || p.max_rank < 1) errors.push(`${w}.max_rank: целое >= 1`);
      if (!Array.isArray(p.cost) || p.cost.length !== p.max_rank || p.cost.some((c) => !Number.isInteger(c) || c < 1)) {
        errors.push(`${w}.cost: по целому >= 1 на каждый ранг (длина = max_rank)`);
      }
      if (!(Number.isInteger(p.requires_level) && p.requires_level >= 1 && p.requires_level <= maxLevel)) errors.push(`${w}.requires_level: уровень вне 1..max_level`);
      if (!p.desc) errors.push(`${w}: нужно описание desc`);
      if (upgrades.stats[p.stat]?.unit === "pct" && p.stat.endsWith("_chance")) {
        const tracks = upgrades.tracks.filter((t) => t.stat === p.stat).reduce((n, t) => n + (t.per_level ?? 0) * t.max_level, 0);
        if (upgrades.stats[p.stat].base + tracks + p.per_rank * p.max_rank > 1) errors.push(`${w}: шанс на максимуме больше 100%`);
      }
    }
  }
  for (const [id, st] of Object.entries(upgrades.stats)) {
    if (!id.endsWith("_chance")) continue;
    const tracks = upgrades.tracks.filter((t) => t.stat === id).reduce((n, t) => n + (t.per_level ?? 0) * t.max_level, 0);
    if (st.base + tracks > 1) errors.push(`upgrades.stats.${id}: шанс на максимуме треков больше 100%`);
  }
}

{
  const recipeIds = new Set();
  const posInt = (v) => Number.isInteger(v) && v >= 1;
  if (!posInt(crafting.unlock_level)) errors.push("crafting.unlock_level: целое от 1");
  if (!posInt(crafting.max_batch)) errors.push("crafting.max_batch: целое от 1");
  for (const r of crafting.recipes) {
    const w = `crafting.${r.id}`;
    if (!/^[a-z0-9_]+$/.test(r.id ?? "")) errors.push(`${w}: id в snake_case`);
    if (recipeIds.has(r.id)) errors.push(`crafting: дубликат рецепта "${r.id}"`);
    recipeIds.add(r.id);
    itemRef(r.result, w);
    obtainable.add(r.result);
    const res = items.items.find((i) => i.id === r.result);
    if (res?.exclusive) errors.push(`${w}: "${r.result}" — эксклюзив (${res.exclusive}), его не крафтят`);
    const mats = Object.entries(r.materials ?? {});
    const slots = r.slots ?? [];
    if (mats.length === 0 && slots.length === 0) errors.push(`${w}: нет материалов`);
    const itemOf = (id) => items.items.find((i) => i.id === id);
    for (const [id, n] of mats) {
      itemRef(id, w);
      if (!posInt(n)) errors.push(`${w}: материалов "${id}" должно быть целое от 1`);
      if (id === r.result) errors.push(`${w}: результат не может быть своим же материалом`);
      if (itemOf(id)?.traits) errors.push(`${w}: "${id}" с приметами (цвет, узор, размер): кладётся в slots, а не в materials`);
    }
    let slotTotal = 0;
    const accepted = new Set();
    slots.forEach((g, gi) => {
      const gw = `${w}.slots[${gi}]`;
      if (!Array.isArray(g.accepts) || g.accepts.length === 0) errors.push(`${gw}: accepts — непустой список предметов`);
      if (g.count !== undefined && !posInt(g.count)) errors.push(`${gw}: count — целое от 1`);
      for (const k of Object.keys(g)) if (!["accepts", "count"].includes(k)) errors.push(`${gw}: неизвестное поле "${k}"`);
      slotTotal += g.count ?? 1;
      for (const id of g.accepts ?? []) {
        itemRef(id, gw);
        if (accepted.has(id)) errors.push(`${gw}: "${id}" уже принимает другая группа слотов (группы не пересекаются)`);
        accepted.add(id);
        if (id === r.result) errors.push(`${gw}: результат не может быть своей же деталью`);
        if (r.materials?.[id] !== undefined) errors.push(`${gw}: "${id}" и в materials, и в слотах`);
        const it = itemOf(id);
        if (it && !it.traits) errors.push(`${gw}: "${id}" без примет: такие идут в materials, слот нужен вещам с приметами`);
        if (it?.parts) errors.push(`${gw}: "${id}" сама из частей, деталью быть не может`);
        if ((res?.parts?.tint || res?.light?.parts) && it && !it.traits?.palette) errors.push(`${gw}: "${id}" без цвета (traits.palette), а "${r.result}" берёт цвет деталей`);
      }
    });
    if (slotTotal > 32) errors.push(`${w}: больше 32 слотов`);
    if (slots.length && (r.count ?? 1) !== 1) errors.push(`${w}: у рецепта со слотами count — 1 (выбранный состав на одну вещь)`);
    if (res?.parts && slots.length === 0) errors.push(`${w}: у "${r.result}" есть parts, а у рецепта нет слотов`);
    if (res?.parts?.at && res.parts.at.length !== slotTotal) errors.push(`${w}: точек parts.at у "${r.result}" ${res.parts.at.length}, а слотов ${slotTotal}`);
    if (res?.parts?.areas && res.parts.areas.length < slotTotal) errors.push(`${w}: зон parts.areas у "${r.result}" ${res.parts.areas.length}, меньше слотов ${slotTotal}`);
    if (r.count !== undefined && !posInt(r.count)) errors.push(`${w}: count — целое от 1`);
    if (r.level !== undefined && !posInt(r.level)) errors.push(`${w}: level — целое от 1`);
    if (r.shells !== undefined && !(Number.isInteger(r.shells) && r.shells >= 0)) errors.push(`${w}: shells — целое от 0`);
  }
  for (const it of items.items) {
    if (!it.parts) continue;
    const own = crafting.recipes.filter((r) => r.result === it.id);
    if (own.length !== 1 || !own[0].slots?.length) errors.push(`items.${it.id}: у вещи из частей (parts) должен быть ровно один рецепт со слотами`);
  }
}

{
  const posInt = (v) => Number.isInteger(v) && v >= 1;
  const sectionIds = new Set();
  for (const sec of shop.sections) {
    if (sectionIds.has(sec.id)) errors.push(`shop.sections: дубликат "${sec.id}"`);
    sectionIds.add(sec.id);
    if (!sec.name) errors.push(`shop.sections.${sec.id}: нет name`);
  }
  const shopIds = new Set();
  const skus = new Set();
  const BADGES = ["popular", "best", "once"];
  const checkGrant = (g, w) => {
    if (!g || Object.keys(g).length === 0) { errors.push(`${w}: пустой grant`); return; }
    for (const k of Object.keys(g)) if (!["pearls", "shells", "travel_energy", "items"].includes(k)) errors.push(`${w}: grant: неизвестное поле "${k}"`);
    for (const k of ["pearls", "shells", "travel_energy"]) if (g[k] !== undefined && !posInt(g[k])) errors.push(`${w}: grant.${k} — целое от 1`);
    for (const [id, n] of Object.entries(g.items ?? {})) {
      itemRef(id, w);
      obtainable.add(id);
      if (!posInt(n)) errors.push(`${w}: grant.items.${id} — целое от 1`);
      const it = items.items.find((i) => i.id === id);
      if (it?.exclusive) errors.push(`${w}: "${id}" — эксклюзив (${it.exclusive}), в магазине его не продают`);
      if (it?.rarity === "legendary") errors.push(`${w}: "${id}" — легендарка, в магазине её не продают`);
    }
  };
  const common = (x, w) => {
    if (!/^[a-z0-9_]+$/.test(x.id ?? "")) errors.push(`${w}: id в snake_case`);
    if (shopIds.has(x.id)) errors.push(`shop: дубликат id "${x.id}" (у товаров и предложений id общие)`);
    shopIds.add(x.id);
    if (x.id === "section") errors.push(`${w}: id "section" занят ключами разделов`);
    if (!sectionIds.has(x.section)) errors.push(`${w}: неизвестный раздел "${x.section}"`);
    if (!x.name) errors.push(`${w}: нет name`);
    if (x.once !== undefined && typeof x.once !== "boolean") errors.push(`${w}: once — true или false`);
    checkGrant(x.grant, w);
  };
  for (const p of shop.products) {
    const w = `shop.products.${p.id}`;
    common(p, w);
    if (!/^[a-z0-9_.]+$/.test(p.sku ?? "")) errors.push(`${w}: sku — строчные латинские буквы, цифры, _ и . (так требует Google Play)`);
    if (skus.has(p.sku)) errors.push(`${w}: sku "${p.sku}" уже занят`);
    skus.add(p.sku);
    if (typeof p.price_hint !== "number" || !(p.price_hint > 0)) errors.push(`${w}: price_hint — цена в долларах больше 0`);
    if (p.badge !== undefined && !BADGES.includes(p.badge)) errors.push(`${w}: badge — одно из ${BADGES.join(", ")}`);
    if (p.daily !== undefined) errors.push(`${w}: у покупок за деньги нет дневного лимита`);
  }
  for (const o of shop.offers) {
    const w = `shop.offers.${o.id}`;
    common(o, w);
    if (o.tutorial !== undefined && o.tutorial !== true) errors.push(`${w}: tutorial бывает только true`);
    if (o.tutorial) {
      if (o.cost !== 0 || o.once !== true) errors.push(`${w}: подарок обучения — cost 0 и once: true`);
    } else if (!posInt(o.cost)) errors.push(`${w}: cost — цена в самоцветах, целое от 1`);
    if (o.daily !== undefined && !posInt(o.daily)) errors.push(`${w}: daily — целое от 1`);
    if (o.grant?.pearls !== undefined) errors.push(`${w}: самоцветы за самоцветы не продаются`);
  }
  for (const id of sectionIds) if (![...shop.products, ...shop.offers].some((x) => x.section === id)) errors.push(`shop.sections.${id}: пустой раздел`);
}

{
  const posInt = (v) => Number.isInteger(v) && v >= 1;
  const sectionIds = new Set(shop.sections.map((s) => s.id));
  const seen = new Set();
  for (const d of ads.daily) {
    const w = `ads.daily.${d.id}`;
    if (!/^[a-z0-9_]+$/.test(d.id ?? "") || ["supply", "roulette"].includes(d.id)) errors.push(`${w}: id в snake_case, "supply" и "roulette" заняты расходниками и рулеткой`);
    if (seen.has(d.id)) errors.push(`ads.daily: дубликат id "${d.id}"`);
    seen.add(d.id);
    if (!sectionIds.has(d.section)) errors.push(`${w}: неизвестный раздел магазина "${d.section}"`);
    if (!posInt(d.limit)) errors.push(`${w}: limit — целое от 1`);
    const g = d.grant ?? {};
    if (Object.keys(g).length === 0) errors.push(`${w}: пустой grant`);
    for (const k of Object.keys(g)) if (!["pearls", "shells", "travel_energy"].includes(k)) errors.push(`${w}: grant: за рекламу выдаются только pearls, shells, travel_energy, а не "${k}"`);
    for (const k of ["pearls", "shells", "travel_energy"]) if (g[k] !== undefined && !posInt(g[k])) errors.push(`${w}: grant.${k} — целое от 1`);
  }
  const SUPPLY_STATS = ["sortie_stamina_now", "sortie_stamina_pct_now", "travel_energy"];
  const supplySeen = new Set();
  for (const id of ads.supply.items) {
    const w = `ads.supply.${id}`;
    itemRef(id, w);
    if (supplySeen.has(id)) errors.push(`${w}: дубликат`);
    supplySeen.add(id);
    const it = items.items.find((i) => i.id === id);
    if (it && it.category !== "consumable") errors.push(`${w}: не расходник`);
    if (it?.effect?.stat === "sortie_stamina_pct_now" && !(it.effect.value > 0 && it.effect.value <= 1)) errors.push(`${w}: sortie_stamina_pct_now — доля сил на старте, от 0 до 1`);
    if (it && !SUPPLY_STATS.includes(it.effect?.stat)) errors.push(`${w}: эффект "${it.effect?.stat}" за рекламу пока не применяется (умеем ${SUPPLY_STATS.join(", ")})`);
  }
}

{
  const posInt = (v) => Number.isInteger(v) && v >= 1;
  const SEASONS = world.seasons.list.map((x) => x.id);
  const grant = (g, w, { items: allowItems = true } = {}) => {
    if (!g || Object.keys(g).length === 0) { errors.push(`${w}: пустая награда`); return; }
    for (const k of Object.keys(g)) if (!["pearls", "shells", "travel_energy", "items"].includes(k)) errors.push(`${w}: неизвестное поле "${k}"`);
    for (const k of ["pearls", "shells", "travel_energy"]) if (g[k] !== undefined && !posInt(g[k])) errors.push(`${w}.${k} — целое от 1`);
    if (g.items && !allowItems) errors.push(`${w}: предметов здесь не бывает`);
    for (const [id, n] of Object.entries(g.items ?? {})) {
      itemRef(id, w);
      obtainable.add(id);
      if (!posInt(n)) errors.push(`${w}.items.${id} — целое от 1`);
      const it = items.items.find((i) => i.id === id);
      if (it?.rarity === "legendary") errors.push(`${w}: "${id}" — легендарка, в ежедневных наградах её нет`);
    }
  };
  const slots = daily.calendar?.slots ?? [];
  if (slots.length !== 24) errors.push(`daily.calendar.slots: окошек ${slots.length}, нужно 24 (в месяце 28-31 день: запас на пропуски)`);
  slots.forEach((x, i) => {
    const w = `daily.calendar.slots[${i}]`;
    const { season_box, ...g } = x;
    if (season_box !== undefined && season_box !== true) errors.push(`${w}: season_box бывает только true`);
    if (season_box) { if (Object.keys(g).length) errors.push(`${w}: у Коробки сезона других наград нет`); }
    else grant(g, w);
  });
  if (slots.filter((x) => x.season_box).length !== 1 || !slots[slots.length - 1]?.season_box) errors.push("daily.calendar: Коробка сезона — ровно одна, в последнем окошке");
  grant(daily.calendar?.after, "daily.calendar.after", { items: false });
  const box = daily.season_box ?? {};
  const trio = (list, w) => {
    if (!Array.isArray(list) || list.length !== 3 || new Set(list).size !== 3) errors.push(`${w}: нужно три разные вещи`);
    for (const id of list ?? []) {
      itemRef(id, w);
      obtainable.add(id);
      const it = items.items.find((i) => i.id === id);
      if (it && !["decor", "cosmetic"].includes(it.category)) errors.push(`${w}: "${id}" — не декор и не косметика`);
      if (it && !(box.price ?? {})[it.rarity]) errors.push(`${w}: нет цены для редкости "${it.rarity}" ("${id}")`);
      if (it?.rarity === "legendary" || it?.exclusive) errors.push(`${w}: "${id}" — легендарка или эксклюзив: в Лавке за самоцветы их не продают`);
    }
  };
  for (const id of SEASONS) trio(box.default?.[id], `daily.season_box.default.${id}`);
  for (const [k, list] of Object.entries(box.by_season ?? {})) {
    if (!new RegExp(`^\\d{4}_(${SEASONS.join("|")})$`).test(k)) errors.push(`daily.season_box.by_season: ключ "${k}" не вида <год>_<сезон>`);
    trio(list, `daily.season_box.by_season.${k}`);
  }
  if (!new RegExp(`^\\d{4}_(${SEASONS.join("|")})$`).test(box.first_season ?? "")) errors.push("daily.season_box.first_season: не вида <год>_<сезон>");
  for (const [r, v] of Object.entries(box.price ?? {})) if (!posInt(v)) errors.push(`daily.season_box.price.${r} — целое от 1`);
  grant(box.empty_grant, "daily.season_box.empty_grant");
  const wheel = daily.roulette?.slots ?? [];
  if (wheel.length !== 7) errors.push(`daily.roulette.slots: наград ${wheel.length}, нужно 7 (1 бесплатно и 6 за рекламу)`);
  wheel.forEach((x, i) => {
    if (!posInt(x.weight)) errors.push(`daily.roulette.slots[${i}].weight — целое от 1`);
    grant(x.grant, `daily.roulette.slots[${i}]`);
  });
}

const homeIds = new Set(progression.homes.map((h) => h.id));
const profileIds = new Set(social.profile_cosmetics.map((p) => p.id));
const features = new Set(["friends", "home_visits", "mailbox"]);
const rewardedProfile = new Set();
{
  const lv = progression.gear?.slot_levels ?? [];
  if (!lv.length) errors.push("progression.gear.slot_levels: нужен непустой список");
  lv.forEach((n, i) => {
    if (!Number.isInteger(n) || n < 1 || n > progression.crab_level.max_level) errors.push(`progression.gear.slot_levels[${i}]: уровень вне 1..max_level`);
    if (i > 0 && n <= lv[i - 1]) errors.push(`progression.gear.slot_levels[${i}]: уровни должны расти`);
  });
  if (lv[0] !== 1) errors.push("progression.gear.slot_levels[0]: первый слот открыт с 1 уровня");
}
{
  const tiers = progression.crab_level.tiers ?? [];
  if (!tiers.length) errors.push("progression.crab_level.tiers: нужен непустой список ступеней");
  tiers.forEach((tier, i) => {
    const w = `progression.crab_level.tiers[${i}]`;
    if (!items.rarities[tier.id]) errors.push(`${w}: id "${tier.id}" не редкость из items.json`);
    if (i === 0 && tier.from_level !== 1) errors.push(`${w}: первая ступень должна начинаться с 1 уровня`);
    if (i > 0 && tier.from_level <= tiers[i - 1].from_level) errors.push(`${w}: from_level должен расти`);
    if (tier.from_level > progression.crab_level.max_level) errors.push(`${w}: from_level больше max_level`);
  });
}
for (const r of progression.crab_level.rewards) {
  const w = `progression.level_${r.level}`;
  for (const id of r.items ?? []) { itemRef(id, w); obtainable.add(id); }
  for (const p of r.profile ?? []) { if (!profileIds.has(p)) errors.push(`${w}: неизвестная кастомизация "${p}"`); rewardedProfile.add(p); }
  for (const u of r.unlock ?? []) {
    const [type, id] = u.split(":");
    const ok = type === "zone" ? locIds.has(id) : type === "home" ? homeIds.has(id) : type === "feature" ? features.has(id) : false;
    if (!ok) errors.push(`${w}: некорректный unlock "${u}"`);
    if (type === "zone") {
      const loc = events.locations.find((l) => l.id === id);
      if (loc && loc.unlock_level !== r.level) errors.push(`${w}: зона ${id} открывается на ${loc.unlock_level} по events.json`);
    }
    if (type === "home") {
      const h = progression.homes.find((x) => x.id === id);
      if (h && h.unlock_level !== r.level) errors.push(`${w}: дом ${id} открывается на ${h.unlock_level} по progression.json`);
    }
  }
}
for (const c of items.home_placeable ?? []) if (!items.categories[c]) errors.push(`items.home_placeable: неизвестная категория "${c}"`);
for (const [id, where] of pendingSlotRefs) {
  const part = items.items.find((x) => x.id === id);
  if (!part) errors.push(`${where}: неизвестный предмет "${id}"`);
  else if (!part.place?.includes("part")) errors.push(`${where}: "${id}" не умеет вставляться в гнездо (нет part в place)`);
}
for (const it of items.items) {
  if (!it.place?.length || it.place.some((m) => m !== "part")) continue;
  if (!pendingSlotRefs.some(([id]) => id === it.id)) errors.push(`items.${it.id}: ставится только в гнездо (place: ["part"]), но её не принимает ни один держатель (slots.accepts)`);
}
if (!Array.isArray(items.home_placeable)) errors.push("items.home_placeable: нужен список категорий");
{
  const he = progression.home_edit;
  const w = "progression.home_edit";
  if (!he || typeof he !== "object") errors.push(`${w}: нужен объект { scale, min_cm, grid_cm, grid_angle, max_ops }`);
  else {
    if (!Array.isArray(he.scale) || he.scale.length !== 2 || he.scale.some((v) => typeof v !== "number") || !(he.scale[0] > 0 && he.scale[0] < 1 && he.scale[1] > 1)) errors.push(`${w}.scale: два числа [меньше, больше], 0 < a < 1 < b`);
    if (typeof he.min_cm !== "number" || !(he.min_cm > 0)) errors.push(`${w}.min_cm: число сантиметров больше 0`);
    if (typeof he.grid_cm !== "number" || !(he.grid_cm > 0)) errors.push(`${w}.grid_cm: шаг сетки в сантиметрах, больше 0`);
    if (!Number.isInteger(he.grid_angle) || !(he.grid_angle >= 1 && he.grid_angle <= 90) || 360 % he.grid_angle !== 0) errors.push(`${w}.grid_angle: целый делитель 360 от 1 до 90 градусов`);
    if (typeof he.floor_cut !== "number" || !(he.floor_cut >= 0 && he.floor_cut <= 0.9)) errors.push(`${w}.floor_cut: доля глубины пола от 0 до 0.9`);
    if (!Number.isInteger(he.max_ops) || he.max_ops < 10) errors.push(`${w}.max_ops: целое не меньше 10`);
    if (!Number.isInteger(he.max_items) || he.max_items < 20) errors.push(`${w}.max_items: целое не меньше 20 (вещей в одном доме)`);
    if (!Number.isInteger(he.max_anims) || he.max_anims < 0) errors.push(`${w}.max_anims: целое не меньше 0 (сколько вещей оживлено само)`);
  }
}
for (const h of progression.homes) {
  for (const id of Object.keys(h.cost?.materials ?? {})) itemRef(id, `homes.${h.id}`);
  if (!Array.isArray(h.floor) || h.floor.length !== 2 || h.floor.some((v) => typeof v !== "number" || !(v > 0))) errors.push(`homes.${h.id}: floor должен быть [ширина, глубина] в сантиметрах`);
  if (typeof h.wall_cm !== "number" || !(h.wall_cm > 0 && h.wall_cm <= 300)) errors.push(`homes.${h.id}: wall_cm — высота стены в см`);
  if (!Array.isArray(h.shelves)) errors.push(`homes.${h.id}: shelves — список полок (может быть пустым)`);
  else
    h.shelves.forEach((sh, i) => {
      const ok = [sh.x0, sh.x1, sh.h, sh.depth].every((v) => typeof v === "number" && v >= 0) && sh.x1 > sh.x0 && sh.x1 <= h.floor[0] && sh.h <= h.wall_cm && sh.depth > 0;
      if (!ok) errors.push(`homes.${h.id}: shelves[${i}]: x0 < x1 в пределах ширины пола, h не выше стены, depth > 0 (см)`);
    });
  if (!["shell_chime", "wood_knock", "stone_drip", "boat_bell", "brass_bell", "conch_hum"].includes(h.doorbell)) errors.push(`homes.${h.id}: doorbell "${h.doorbell}" не из списка тембров (sfx.ts, doorbell)`);
  if (h.bonus?.target && h.bonus.stat === "event_weight" && !eventIds.has(h.bonus.target)) errors.push(`homes.${h.id}: неизвестное событие "${h.bonus.target}"`);
}
for (const s of progression.daily_roulette.segments) if (s.reward.item) { itemRef(s.reward.item, "daily_roulette"); }
{
  const all = [...progression.homes.map((h) => [`homes.${h.id}`, h.floor]), ...load("npc_homes.json").homes.map((h) => [`npc_homes.${h.id}`, h.floor])];
  const depth = all[0]?.[1]?.[1];
  for (const [where, floor] of all) if (floor?.[1] !== depth) errors.push(`${where}: глубина пола ${floor?.[1]}, у всех домов она ${depth} см`);
}

const journalSections = new Set(["items", "ground", "npc", "region"]);
for (const sec of progression.journal.sections) {
  const w = `progression.journal.${sec.id}`;
  if (!journalSections.has(sec.id)) errors.push(`${w}: неизвестный раздел`);
  let prev = 0;
  for (const r of sec.rewards) {
    if (!(r.at > prev && r.at <= 1)) errors.push(`${w}: пороги at должны расти в (0..1]`);
    prev = r.at;
    for (const id of r.items ?? []) { itemRef(id, w); obtainable.add(id); }
  }
}
for (const id of journalSections) if (!progression.journal.sections.some((s) => s.id === id)) errors.push(`progression.journal: нет раздела ${id}`);
const merchantIds = new Set(merchants.merchants.map((m) => m.id));
for (const n of progression.journal.npcs) if (merchantIds.has(n.id)) errors.push(`progression.journal.npcs: ${n.id} уже есть среди торговцев`);
{
  const master = progression.journal.npcs.find((n) => n.id === crafting.master);
  if (!master) errors.push(`crafting.master: "${crafting.master}" нет в progression.journal.npcs`);
  else if (!master.greeting) errors.push(`progression.journal.npcs.${master.id}: мастеру нужна реплика greeting (её говорит в мастерской)`);
}
for (const m of merchants.merchants) if (!m.journal) errors.push(`merchants.${m.id}: нет заметки journal для дневника`);
for (const [id, g] of Object.entries(events.ground)) if (!g.journal) errors.push(`events.ground.${id}: нет заметки journal для дневника`);
for (const it of items.items) if (it.exclusive === "journal" && !progression.journal.sections.some((s) => s.rewards.some((r) => r.items?.includes(it.id))))
  errors.push(`items.${it.id}: эксклюзив дневника, но не выдаётся ни в одном разделе`);
for (const it of items.items) if (it.exclusive === "level" && !progression.crab_level.rewards.some((r) => r.items?.includes(it.id)))
  errors.push(`items.${it.id}: эксклюзив уровня, но не выдаётся ни на одном уровне`);

{
  const cosmetic = new Map(social.profile_cosmetics.map((c) => [c.id, c]));
  const checkReward = (r, w) => {
    for (const id of r.items ?? []) { itemRef(id, w); obtainable.add(id); }
    for (const id of r.profile ?? []) if (!cosmetic.has(id)) errors.push(`${w}: нет косметики профиля "${id}"`);
    if (!(r.shells > 0 || r.pearls > 0 || r.items?.length || r.profile?.length)) errors.push(`${w}: пустая награда`);
  };
  const sp = social.social_points;
  for (const [id, src] of Object.entries(sp.sources)) {
    if (!(Number.isInteger(src.points) && src.points > 0 && Number.isInteger(src.daily_cap) && src.daily_cap > 0)) errors.push(`social.social_points.sources.${id}: points и daily_cap — целые > 0`);
  }
  sp.rewards.forEach((r, i) => {
    if (!(r.at > 0) || (i > 0 && r.at <= sp.rewards[i - 1].at)) errors.push(`social.social_points.rewards[${i}]: at > 0 и по возрастанию`);
    checkReward(r, `social.social_points.rewards[${i}]`);
  });
  const metrics = new Set(["level", "discovered", "layers", "legendary_found", "sets_completed", "merchant_friends", "decor_placed", "social_points", "sorties", "finds", "sites_cleared", "shells_earned", "crafted", "gifts_sent"]);
  const achIds = new Set();
  for (const a of achievementsFile.achievements) {
    const w = `achievements.${a.id}`;
    if (achIds.has(a.id)) errors.push(`${w}: id повторяется`);
    achIds.add(a.id);
    if (!a.name || !a.desc) errors.push(`${w}: нужны name и desc`);
    const ev = a.metric.startsWith("event:") ? a.metric.slice(6) : null;
    if (ev !== null ? !events.events.some((e) => e.id === ev) : !metrics.has(a.metric)) errors.push(`${w}: неизвестная метрика "${a.metric}"`);
    if (!a.tiers?.length) errors.push(`${w}: нужна хотя бы одна ступень`);
    (a.tiers ?? []).forEach((t, i) => {
      if (!(t.at > 0) || (i > 0 && t.at <= a.tiers[i - 1].at)) errors.push(`${w}.tiers[${i}]: at > 0 и по возрастанию`);
      checkReward(t.reward ?? {}, `${w}.tiers[${i}]`);
    });
    if (a.tiers.length > 1 && !a.desc.includes("{count}")) errors.push(`${w}: у ачивки со ступенями в desc нужен {count}`);
  }
  const socialGives = (id, key) => sp.rewards.some((r) => r[key]?.includes(id));
  const achGives = (id, key) => achievementsFile.achievements.some((a) => a.tiers.some((t) => t.reward[key]?.includes(id)));
  for (const it of items.items) {
    if (it.exclusive === "social" && !socialGives(it.id, "items")) errors.push(`items.${it.id}: эксклюзив социальных очков, но не выдаётся на шкале`);
    if (it.exclusive === "achievement" && !achGives(it.id, "items")) errors.push(`items.${it.id}: эксклюзив ачивок, но не выдаётся ни одной ачивкой`);
  }
  for (const c of social.profile_cosmetics) {
    if (c.source === "social" && !socialGives(c.id, "profile")) errors.push(`social.profile_cosmetics.${c.id}: за социальные очки, но не выдаётся на шкале`);
    if (c.source === "achievement" && !achGives(c.id, "profile")) errors.push(`social.profile_cosmetics.${c.id}: за ачивку, но ни одна её не выдаёт`);
  }
}

for (const t of world.weather.types) {
  for (const k of Object.keys(t.kind_mult)) if (!kinds.has(k)) errors.push(`weather.${t.id}: неизвестный kind "${k}"`);
  for (const z of t.effects?.closed_zones ?? []) if (!locIds.has(z)) errors.push(`weather.${t.id}: неизвестная зона "${z}"`);
  for (const e of Object.keys(t.effects?.event_weight ?? {})) if (!eventIds.has(e)) errors.push(`weather.${t.id}: неизвестное событие "${e}"`);
  if (t.effects?.after_end_trigger && !eventIds.has(t.effects.after_end_trigger)) errors.push(`weather.${t.id}: неизвестное событие-триггер`);
  for (const s of world.seasons.list) if (t.season_weight[s.id] === undefined) errors.push(`weather.${t.id}: нет веса для сезона ${s.id}`);
}

for (const id of social.referrals.invitee_reward.items ?? []) itemRef(id, "referrals.invitee");
for (const m of social.referrals.inviter_milestones) for (const p of m.reward.profile ?? []) if (!profileIds.has(p)) errors.push(`referrals: неизвестная кастомизация "${p}"`);
for (const p of social.profile_cosmetics) if (p.source === "level" && !rewardedProfile.has(p.id)) errors.push(`profile.${p.id}: source=level, но не выдаётся ни на одном уровне`);

const homeFun = progression.home_fun;
const posNum = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const posInt = (v) => Number.isInteger(v) && v > 0;
if (!homeFun) errors.push("progression.home_fun: нет раздела");
else {
  if (!posNum(homeFun.feed_cooldown_h)) errors.push("progression.home_fun.feed_cooldown_h: положительное число часов");
  if (!posInt(homeFun.postcard?.max_lines)) errors.push("progression.home_fun.postcard.max_lines: целое > 0");
  if (!posInt(homeFun.postcard?.max_stamps)) errors.push("progression.home_fun.postcard.max_stamps: целое > 0");
  for (const k of ["max", "width", "max_kb"]) if (!posInt(homeFun.photos?.[k])) errors.push(`progression.home_fun.photos.${k}: целое > 0`);
}
const POSTCARD_PHRASE_MAX = 28;
const postcard = load("postcard.json");
for (const [list, label] of [[postcard.phrases, "phrases"], [postcard.stamps, "stamps"]]) {
  if (!Array.isArray(list) || list.length === 0) { errors.push(`postcard.${label}: непустой список`); continue; }
  const seen = new Set();
  for (const p of list) {
    if (typeof p.id !== "string" || !/^[a-z][a-z0-9_]*$/.test(p.id)) errors.push(`postcard.${label}: id "${p.id}" — snake_case латиницей`);
    else if (seen.has(p.id)) errors.push(`postcard.${label}: дубликат id "${p.id}"`);
    seen.add(p.id);
    const text = label === "phrases" ? p.text : p.name;
    if (typeof text !== "string" || text.trim() === "") errors.push(`postcard.${label}.${p.id}: пустой ${label === "phrases" ? "text" : "name"}`);
    else if (label === "phrases" && text.length > POSTCARD_PHRASE_MAX) errors.push(`postcard.phrases.${p.id}: длиннее ${POSTCARD_PHRASE_MAX} символов (${text.length})`);
  }
}
if (homeFun?.postcard && Array.isArray(postcard.phrases) && Array.isArray(postcard.stamps)) {
  if (postcard.phrases.length < homeFun.postcard.max_lines) errors.push("postcard.phrases: фраз меньше, чем home_fun.postcard.max_lines");
  if (postcard.stamps.length < homeFun.postcard.max_stamps) errors.push("postcard.stamps: штампов меньше, чем home_fun.postcard.max_stamps");
}

{
  const sieve = load("sieve.json");
  const range = (v, w, min = 0) => {
    if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => Number.isInteger(x) && x >= min) || v[0] > v[1]) errors.push(`sieve.${w}: [от, до] целыми числами не меньше ${min}, от <= до`);
  };
  if (!Number.isInteger(sieve.layers_per_fill) || sieve.layers_per_fill < 1) errors.push("sieve.layers_per_fill: целое число от 1");
  range(sieve.item_rolls, "item_rolls", 1);
  range(sieve.shells, "shells");
  if (typeof sieve.auto_sift_on_home !== "boolean") errors.push("sieve.auto_sift_on_home: true или false");
  if (!Array.isArray(sieve.loot) || sieve.loot.length === 0) errors.push("sieve.loot: непустой список");
  const seenLoot = new Set();
  for (const l of sieve.loot ?? []) {
    const w = `sieve.loot.${l.item}`;
    itemRef(l.item, w);
    if (seenLoot.has(l.item)) errors.push(`${w}: повтор`);
    seenLoot.add(l.item);
    if (!(typeof l.weight === "number" && l.weight > 0)) errors.push(`${w}: weight — число больше 0`);
    range(l.count, `loot.${l.item}.count`, 1);
    const def = items.items.find((i) => i.id === l.item);
    if (def && (def.shape?.length !== 1 || def.shape[0] !== "#")) errors.push(`${w}: из сита выпадает только мелочь в одну клетку`);
    if (def && ["cosmetic", "upgrade", "consumable"].includes(def.category)) errors.push(`${w}: категория ${def.category} из сита не выпадает`);
    obtainable.add(l.item);
  }
}

errors.push(...validateHomeLabData(load("home-lab.json"), ids));

const i18n = checkI18n();
errors.push(...i18n.errors.map((e) => `i18n: ${e}`));
for (const w of i18n.warnings) console.warn(`i18n: ${w}`);

const orphans = [...ids].filter((id) => !obtainable.has(id) && !retired.has(id) && items.items.find((i) => i.id === id)?.exclusive !== "event");
for (const it of items.items) {
  if (it.retired !== undefined && it.retired !== true) errors.push(`items.${it.id}: retired бывает только true`);
  if (it.retired && it.place) errors.push(`items.${it.id}: снятый с добычи предмет (retired) в доме не ставится`);
}
if (orphans.length) errors.push(`Предметы, которые нигде не добыть: ${orphans.join(", ")}`);

const byRarity = {};
for (const it of items.items) byRarity[it.rarity] = (byRarity[it.rarity] ?? 0) + 1;
console.log(`Предметов: ${ids.size}`, byRarity);
console.log(`Событий: ${events.events.length}, торговцев: ${merchants.merchants.length}, рецептов: ${crafting.recipes.length}, товаров магазина: ${shop.products.length + shop.offers.length}, домов: ${progression.homes.length}, погод: ${world.weather.types.length}`);
if (errors.length) { console.error("\nОШИБКИ:\n" + errors.join("\n")); process.exit(1); }
console.log("OK: данные согласованы");
