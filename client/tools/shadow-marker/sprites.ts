import type { ShadowSpec } from "../../src/game/castShadow";

export interface SpriteEntry {
  name: string;
  label: string;
  group: string;
}

export const GROUPS = ["Лагерь", "Жители", "У воды", "На суше", "Рассыпь"] as const;

const list: [group: string, name: string, label: string][] = [
  ["Лагерь", "prop_tent", "Палатка"],
  ["Лагерь", "prop_lean_to", "Навес"],
  ["Лагерь", "prop_umbrella", "Зонт"],
  ["Лагерь", "prop_table", "Стол"],
  ["Лагерь", "prop_crate", "Ящик"],
  ["Лагерь", "prop_cooler", "Холодильник"],
  ["Лагерь", "prop_bucket", "Ведро"],
  ["Лагерь", "prop_backpack", "Рюкзак"],
  ["Лагерь", "prop_tripod", "Тренога"],
  ["Лагерь", "prop_pot", "Котелок"],
  ["Лагерь", "prop_mat", "Коврик"],
  ["Лагерь", "prop_lantern", "Фонарь"],
  ["Лагерь", "prop_campfire", "Костёр"],
  ["Лагерь", "prop_campfire_b", "Костёр 2"],
  ["Лагерь", "prop_flag", "Флажок"],
  ["Лагерь", "prop_palm", "Пальма"],
  ["Лагерь", "prop_bush", "Куст"],
  ["Лагерь", "prop_boulder", "Валун"],
  ["Жители", "crab", "Краб"],
  ["Жители", "prop_gull", "Чайка"],
  ["Жители", "prop_gull_down", "Чайка, крылья вниз"],
  ["Жители", "amb_gull_stand", "Чайка на земле"],
  ["Жители", "amb_bird_stand", "Кулик"],
  ["Жители", "amb_bird_peck", "Кулик клюёт"],
  ["Жители", "amb_bird_run", "Кулик бежит"],
  ["Жители", "amb_seal", "Тюлень"],
  ["Жители", "amb_lizard", "Ящерица"],
  ["Жители", "amb_butterfly_orange", "Бабочка рыжая"],
  ["Жители", "amb_butterfly_blue", "Бабочка синяя"],
  ["У воды", "amb_pier_1", "Пирс 1"],
  ["У воды", "amb_pier_2", "Пирс 2"],
  ["У воды", "amb_pier_end", "Конец пирса"],
  ["У воды", "amb_pier_post", "Свая"],
  ["У воды", "amb_rowboat", "Лодка"],
  ["У воды", "amb_barrel", "Бочка"],
  ["У воды", "amb_bottle", "Бутылка"],
  ["У воды", "amb_buoy", "Буй"],
  ["У воды", "amb_sea_rock_1", "Камень в воде 1"],
  ["У воды", "amb_sea_rock_2", "Камень в воде 2"],
  ["У воды", "amb_urchin", "Ёж"],
  ["У воды", "amb_anemone", "Актиния"],
  ["На суше", "amb_burrow", "Норка"],
  ["На суше", "amb_beachball", "Мяч"],
  ["На суше", "amb_tumbleweed", "Перекати-поле"],
  ["Рассыпь", "amb_pebble_grey", "Галька серая"],
  ["Рассыпь", "amb_pebble_warm", "Галька тёплая"],
  ["Рассыпь", "amb_pebble_sand", "Галька песочная"],
  ["Рассыпь", "amb_pebble_blue", "Галька синяя"],
  ["Рассыпь", "amb_pebble_striped", "Галька полосатая"],
  ["Рассыпь", "amb_pebble_pink", "Галька розовая"],
  ["Рассыпь", "amb_rock_lime_1", "Известняк 1"],
  ["Рассыпь", "amb_rock_lime_2", "Известняк 2"],
  ["Рассыпь", "amb_rock_lime_3", "Известняк 3"],
  ["Рассыпь", "amb_rock_lime_4", "Известняк 4"],
  ["Рассыпь", "amb_brick_1", "Кирпич 1"],
  ["Рассыпь", "amb_brick_2", "Кирпич 2"],
  ["Рассыпь", "amb_shell_whelk", "Витая ракушка"],
  ["Рассыпь", "amb_shell_cowrie", "Каури"],
  ["Рассыпь", "amb_driftwood_1", "Коряга 1"],
  ["Рассыпь", "amb_driftwood_2", "Коряга 2"],
  ["Рассыпь", "amb_driftwood_3", "Коряга 3"],
  ["Рассыпь", "amb_grass", "Трава"],
  ["Рассыпь", "amb_grass_daisy", "Трава с ромашкой"],
  ["Рассыпь", "amb_grass_pink", "Трава с цветком"],
  ["Рассыпь", "amb_grass_dead", "Сухая трава"],
];

export const SPRITES: SpriteEntry[] = list.map(([group, name, label]) => ({ group, name, label }));

const LOOSE_LIE: [prefix: string, h: number][] = [
  ["amb_pebble_", 0.28],
  ["amb_rock_lime_", 0.4],
  ["amb_brick_", 0.38],
  ["amb_shell_whelk", 0.35],
  ["amb_shell_cowrie", 0.3],
  ["amb_driftwood_", 0.17],
];

export function looseSpec(name: string): ShadowSpec | undefined {
  const hit = LOOSE_LIE.find(([p]) => name.startsWith(p));
  return hit ? { view: "lie", pivot: [0.5, 0.5], h: hit[1] } : undefined;
}

export const isLoose = (name: string) => SPRITES.find((s) => s.name === name)?.group === "Рассыпь";
