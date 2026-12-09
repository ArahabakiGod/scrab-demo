// Types for the game data in /data/*.json. Change the JSON structure, change them here too.

export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export type ItemCategory = "junk" | "material" | "collectible" | "decor" | "cosmetic" | "upgrade" | "consumable";
export type ItemTag = "sea" | "human" | "nature" | "tech" | "antique" | "food" | "shiny" | "cosmic";
export type PlaceMode = "stand" | "lay" | "hang" | "part";

export interface ItemSlotDef {
  id: string;
  x: number;
  y: number;
  accepts: string[];
  front?: boolean;
}
export type CosmeticSlot = "head" | "face" | "claws" | "shell";
export type ItemSize = "tiny" | "small" | "medium" | "normal";

export type ClawSlot = "tool" | "gadget";

export interface ItemEffect {
  stat: string;
  value: number | boolean | string | [number, number] | Record<string, unknown>;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: Rarity;
  tags: ItemTag[];
  value: number;
  shape: string[];
  stack: number;
  size?: ItemSize;
  cm: number;
  visual_weight?: number;
  desc: string;
  art: string;
  dirty?: string;
  set?: string;
  place?: PlaceMode[];
  surface?: [number, number];
  surface_y?: number;
  footprint?: [number, number];
  walkable?: boolean;
  slots?: ItemSlotDef[];
  cosmetic_slot?: CosmeticSlot;
  effect?: ItemEffect;
  claw?: ClawSlot;
  unique?: boolean;
  exclusive?: "level" | "journal" | "event" | "social" | "achievement";
  retired?: boolean;
  journal?: string;
  giftable?: boolean;
  traits?: ItemTraitsDef;
  parts?: ItemPartsDef;
  hang?: ItemHangDef;
  light?: ItemLightDef;
  fixed?: boolean;
  material?: ItemMaterial;
  anim?: ItemAnimDef;
  interact?: ItemInteract[];
  photo_area?: [number, number][];
}

export interface HomePresetsFile {
  version: number;
  presets: HomePresetDef[];
}

export interface HomePresetDef {
  id: string;
  name: string;
  desc: string;
  items: HomePresetItemDef[];
}

export interface HomePresetItemDef {
  item: string;
  mode: PlaceMode;
  on: "floor" | "wall" | number;
  x: number;
  y: number;
  angle?: number;
  flip?: boolean;
  scale?: number;
}

export interface PostcardFile {
  version: number;
  phrases: { id: string; text: string }[];
  stamps: { id: string; name: string }[];
}

export type ItemMaterial = "wood" | "shell" | "glass" | "metal" | "ceramic" | "stone" | "cloth" | "paper" | "plastic" | "rubber";

export type ItemInteract = "feed" | "sleep" | "view" | "write";

export interface ItemAnimDef {
  parts: ItemAnimPartDef[];
}

export type ItemAnimPartDef = SwimPartDef | SpinPartDef | SwayPartDef | FramesPartDef;

interface AnimPartBase {
  art: string;
  cm: number;
  under?: boolean;
}

export interface SwimPartDef extends AnimPartBase {
  kind: "swim";
  area: [number, number, number, number];
  speed?: number;
}

export interface SpinPartDef extends AnimPartBase {
  kind: "spin";
  at: [number, number];
  speed?: number;
  clock?: "hour" | "minute";
}

export interface SwayPartDef extends AnimPartBase {
  kind: "sway";
  at: [number, number];
  amp: number;
  period: number;
}

export interface FramesPartDef extends AnimPartBase {
  kind: "frames";
  at: [number, number];
  pivot: [number, number];
  fps: number;
}

export interface ItemPartsDef {
  tint?: boolean;
  at?: ItemPartAt[];
  areas?: ItemPartArea[];
}

export interface ItemPartArea {
  x: number;
  y: number;
  rx: number;
  ry: number;
  r?: number;
}

export interface ItemHangDef {
  at: [number, number];
  r?: number;
}

export interface ItemPartAt {
  x: number;
  y: number;
  w: number;
  r?: number;
  hang?: boolean;
  sy?: number;
  flip?: boolean;
  bead?: boolean;
  hh?: number;
}

export type LightKind = "flame" | "electric" | "glow";

export interface ItemFlameDef {
  at: [number, number];
  cm: number;
}

export interface ItemLightDef {
  color: string;
  cm: number;
  power: number;
  kind: LightKind;
  flame?: ItemFlameDef;
  flicker?: number;
  parts?: boolean;
}

export interface ItemTraitsDef {
  palette?: string;
  patterns?: string[];
  size?: boolean;
}

export interface ItemSetDef {
  id: string;
  name: string;
  items: string[];
  bonus: ItemEffect;
  bonus_text: string;
}

export interface ItemsFile {
  version: number;
  cosmetic_slots: CosmeticSlot[];
  rarities: Record<Rarity, { name: string; color: string }>;
  categories: Record<ItemCategory, string>;
  tags: Record<ItemTag, string>;
  sizes: Record<ItemSize, number>;
  home_placeable: ItemCategory[];
  trait_colors: Record<string, { name: string; hex: string }>;
  trait_sizes: Record<string, { name: string; scale: number; weight: number }>;
  trait_patterns: Record<string, string>;
  sets: ItemSetDef[];
  items: ItemDef[];
}

export type EventKind = "sea" | "people" | "wild" | "sky";
export type TimeOfDayRule = "any" | "day" | "night";

export interface LootEntry {
  item: string;
  weight: number;
  stack?: [number, number];
}

export interface LocationDef {
  id: string;
  name: string;
  unlock_level: number;
}

export type SiteSize = "small" | "medium" | "large";

export interface SiteSizeDef {
  name: string;
  cells: number;
  expedition: string;
  unlock_level?: number;
}

export type DifficultyId = "easy" | "medium" | "hard";

export interface DifficultyDef {
  name: string;
  layers: number;
  unlock_level: number;
  cells_mult: number;
  clusters_mult: number;
  items_mult: number;
  xp_mult: number;
  rarity_mult: Partial<Record<Rarity, number>>;
  color: string;
}

export type MarkerShape = "round" | "diamond" | "star";

export interface EventDef {
  id: string;
  name: string;
  kind: EventKind;
  location: string;
  alt_locations?: string[];
  rarity: Rarity;
  time_of_day: TimeOfDayRule;
  requires?: string;
  cooldown_hours: [number, number];
  duration_hours: number;
  weather_trigger?: string;
  size: SiteSize;
  cells_override?: number;
  scatter?: number;
  scatter_kinds?: Record<string, number>;
  difficulty?: DifficultyId;
  marker?: { frame?: string };
  ground: Record<string, number>;
  items_per_site: [number, number];
  flavor: string;
  special?: string;
  guaranteed?: string[];
  guaranteed_min_rarity?: Rarity;
  triggers_merchant?: string;
  loot: LootEntry[];
  dev?: boolean;
  scripted?: boolean;
  stamina?: number;
}

export interface GroundDef {
  name: string;
  hardness: number;
  journal_goal: number;
  color: string;
  clean_style: CleanStyle;
  texture: DustTexture;
  clean_hint: string;
  journal: string;
  solid?: boolean;
  chunks?: [number, number];
  deck?: boolean;
  dust?: boolean;
}

export type CleanStyle = "sweep" | "scrape" | "remove";
export type DustTexture = "speckle" | "smooth" | "chips" | "blocks" | "boards";

export interface GroundPatchesDef {
  per_100_cells: number;
  extra_per_layer: number;
  size: [number, number];
}

export interface CleanDef {
  loose_threshold: number;
  styles: Record<CleanStyle, CleanStyleDef>;
}

export interface CleanStyleDef {
  brush: number;
  strength: number;
  follow: number;
}

export interface EventsFile {
  legacy_loot_stacks: Record<string, Record<string, [number, number]>>;
  legacy_loot: Record<string, [string, number][]>;
  version: number;
  travel_cost: number;
  locations: LocationDef[];
  site_sizes: Record<SiteSize, SiteSizeDef>;
  difficulties: Record<DifficultyId, DifficultyDef>;
  difficulty_weights: { from_level: number; weights: Partial<Record<DifficultyId, number>> }[];
  size_weights?: { from_level: number; weights: Partial<Record<SiteSize, number>> }[];
  site_slots: {
    by_level: { from_level: number; count: number }[];
    lifetime_stagger: number[];
  };
  markers: { shape_by_rarity: Record<Rarity, MarkerShape>; frames: string[] };
  ground: Record<string, GroundDef>;
  clean: CleanDef;
  ground_patches: GroundPatchesDef;
  ground_clusters: GroundPatchesDef;
  events: EventDef[];
}

export type SeasonId = "winter" | "spring" | "summer" | "autumn";
export type DayPhase = "dawn" | "day" | "dusk" | "night";

export interface SeasonDef {
  id: SeasonId;
  name: string;
  months_north: number[];
  months_south: number[];
  kind_mult: Record<EventKind, number>;
}

export interface WeatherDef {
  id: string;
  name: string;
  duration_hours: [number, number];
  kind_mult: Partial<Record<EventKind, number>>;
  effects?: Record<string, unknown>;
  season_weight: Record<SeasonId, number>;
}

export interface WorldFile {
  version: number;
  time: {
    timezone_change_cooldown_days: number;
    daily_reset_hour: number;
    phases: { id: DayPhase; from: number; to: number }[];
  };
  seasons: {
    southern_timezone_prefixes: string[];
    list: SeasonDef[];
  };
  weather: {
    forecast_hours: number;
    types: WeatherDef[];
  };
}

export interface RewardDef {
  shells?: number;
  pearls?: number;
  items?: string[];
  profile?: string[];
}

export interface AchievementsFile {
  version: number;
  achievements: AchievementDef[];
}

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  metric: string;
  tiers: { at: number; reward: RewardDef }[];
}

export interface FriendshipBonusDef {
  level: number;
  text: string;
  discount?: number;
  extra_stock?: number;
  gift?: boolean;
}

export interface MerchantRules {
  arrival_hour: number;
  stay_hours: number;
  schedule_preview_days: number;
  sell_ratio: number;
  buy_markup: number;
  stock_copies: number;
  orders_per_visit: [number, number];
  first_visitor: string;
  friendship_per_shells: { points: number; per: number };
  friendship_per_order: number;
  wanted_multiplier: number;
  saturation_per_copy: number;
  friendship_levels: number[];
  friendship_bonuses: FriendshipBonusDef[];
  friendship_rewards?: (RewardDef & { level: number })[];
}

export interface MerchantStockEntry {
  item: string;
  weight: number;
}

export interface MerchantDef {
  id: string;
  name: string;
  species: string;
  rare: boolean;
  rare_chance?: number;
  cooldown_days?: number;
  personality: string;
  greeting: string;
  journal: string;
  affinity: Record<ItemTag, number>;
  stock_size: number;
  stock_pool: MerchantStockEntry[];
  wanted_pool: string[];
  friendship_exclusives?: Record<string, string>;
  gift_pool?: MerchantStockEntry[];
  unlock_level?: number;
  region?: string;
}

export interface MerchantsFile {
  version: number;
  rules: MerchantRules;
  merchants: MerchantDef[];
}

export type JournalSectionId = "items" | "ground" | "npc" | "region";

export interface JournalSectionDef {
  id: JournalSectionId;
  rewards: (RewardDef & { at: number })[];
}

export interface NpcDef {
  id: string;
  name: string;
  species: string;
  journal: string;
  greeting?: string;
}

export interface JournalDef {
  sections: JournalSectionDef[];
  npcs: NpcDef[];
}

export interface HomeDef {
  id: string;
  name: string;
  unlock_level: number;
  cost: { shells: number; materials: Record<string, number> } | null;
  doorbell: string;
  floor: [number, number];
  wall_cm: number;
  shelves: ShelfDef[];
  bonus: { stat: string; value: number; target?: string } | null;
  desc: string;
}

export interface NpcHomesFile {
  version: number;
  homes: NpcHomeDef[];
}

export interface NpcHomeDef {
  id: string;
  merchant: string;
  friendship: number;
  host?: [number, number];
  doorbell: string;
  floor: [number, number];
  wall_cm: number;
  shelves: ShelfDef[];
  items: NpcHomeItem[];
}

export interface NpcHomeItem {
  uid: string;
  item: string;
  mode: PlaceMode;
  on: string;
  x: number;
  y: number;
  flip?: boolean;
  angle?: number;
  scale?: number;
  traits?: import("../traits").ItemTraits;
}

export interface ShelfDef {
  x0: number;
  x1: number;
  h: number;
  depth: number;
}

export interface LevelRewardDef {
  level: number;
  unlock?: string[];
  items?: string[];
  profile?: string[];
  shells?: number;
  pearls?: number;
}

export interface LevelTierDef {
  id: Rarity;
  from_level: number;
}

export interface CrabLevelFile {
  max_level: number;
  xp_to_next_formula: string;
  xp_sources: {
    sortie: { xp: number; min_digs: number };
    clean_site: { by_size: Record<SiteSize, number> };
    find_by_rarity: Record<Rarity, number>;
    first_discovery_mult: number;
    item_donated_to_set: number;
    set_completed: number;
    [other: string]: unknown;
  };
  tiers: LevelTierDef[];
  every_level: { shells_formula: string };
  every_5_levels: { pearls: number };
  rewards: LevelRewardDef[];
}

export interface HomeEditDef {
  scale: [number, number];
  min_cm: number;
  grid_cm: number;
  grid_angle: number;
  floor_cut: number;
  max_ops: number;
  undo_depth: number;
  max_items: number;
  max_anims: number;
}

export interface HomeFunDef {
  feed_cooldown_h: number;
  postcard: { max_lines: number; max_stamps: number };
  photos: { max: number; width: number; max_kb: number };
}

export interface ProgressionFile {
  version: number;
  resources: Record<string, { name: string; max_stock?: number }>;
  crab_level: CrabLevelFile;
  journal: JournalDef;
  homes: HomeDef[];
  home_edit: HomeEditDef;
  home_fun: HomeFunDef;
  gear: { slot_levels: number[] };
}

export type StatUnit = "count" | "pct" | "min";

export interface UpgradeStatDef {
  name: string;
  base: unknown;
  unit: StatUnit;
}

export interface UpgradeTrackDef {
  id: string;
  name: string;
  desc?: string;
  stat: string;
  max_level: number;
  per_level?: number;
  levels?: unknown[];
  requires_level?: number;
  cost_formula: string;
}

export interface PerkDef {
  id: string;
  name: string;
  desc: string;
  stat: string;
  per_rank: number;
  max_rank: number;
  cost: number[];
  requires_level: number;
}

export interface PerksDef {
  points: { per_level: number };
  reset: { first_free: boolean; pearls: number };
  list: PerkDef[];
}

export interface UpgradesFile {
  version: number;
  stats: Record<string, UpgradeStatDef>;
  tracks: UpgradeTrackDef[];
  perks: PerksDef;
}


export interface RecipeDef {
  id: string;
  result: string;
  count?: number;
  materials: Record<string, number>;
  slots?: RecipeSlotDef[];
  shells?: number;
  level?: number;
}

export interface RecipeSlotDef {
  accepts: string[];
  count?: number;
}

export interface CraftingFile {
  version: number;
  master: string;
  unlock_level: number;
  max_batch: number;
  recipes: RecipeDef[];
}


export type HubNodeKind = "home" | "zone" | "workshop" | "fair" | "event" | "friend_home";
export type HubBiome = "grass" | "sand" | "rock" | "shore";

export interface HubNodeDef {
  id: string;
  region: string;
  kind: HubNodeKind;
  ref?: string;
  name?: string;
  pos: [number, number];
  biome: HubBiome;
  links: string[];
  spots?: [number, number][];
  area?: [number, number][];
  status?: "soon";

}

export interface HubRegionDef {
  id: string;
  name: string;
  desc: string;
  journal: string;
  unlock_level?: number;
  status?: "soon";
  merchant?: string;
  island?: {
    shape: [number, number][];
    label?: [number, number];
    count?: [number, number];
    lights?: { at: [number, number]; kind: "beacon" | "windows" | "lava" }[];
    fog?: [number, number][];
    fx?: { at: [number, number]; to?: [number, number]; kind: "waterfall" | "smoke" }[];
  };
  map?: string;
}

export interface HubFile {
  version: number;
  regions: HubRegionDef[];
  nodes: HubNodeDef[];
}


export interface ShopGrant {
  pearls?: number;
  shells?: number;
  travel_energy?: number;
  items?: Record<string, number>;
}

export type ShopBadge = "popular" | "best" | "once";

export interface ShopSectionDef {
  id: string;
  name: string;
}

export interface ShopProductDef {
  id: string;
  section: string;
  sku: string;
  price_hint: number;
  once?: boolean;
  badge?: ShopBadge;
  grant: ShopGrant;
  name: string;
  desc?: string;
}

export interface ShopOfferDef {
  id: string;
  section: string;
  cost: number;
  daily?: number;
  once?: boolean;
  tutorial?: boolean;
  grant: ShopGrant;
  name: string;
  desc?: string;
}

export interface ShopFile {
  version: number;
  sections: ShopSectionDef[];
  products: ShopProductDef[];
  offers: ShopOfferDef[];
}


export interface AdDailyDef {
  id: string;
  section: string;
  limit: number;
  grant: ShopGrant;
}

export interface AdsFile {
  version: number;
  daily: AdDailyDef[];
  supply: { items: string[] };
}


export type CalendarSlotDef = ShopGrant & { season_box?: true };

export interface RouletteSlotDef {
  weight: number;
  grant: ShopGrant;
}

export interface DailyFile {
  version: number;
  calendar: {
    slots: CalendarSlotDef[];
    after: ShopGrant;
  };
  season_box: {
    default: Record<string, string[]>;
    by_season: Record<string, string[]>;
    first_season: string;
    price: Record<string, number>;
    empty_grant: ShopGrant;
  };
  roulette: { slots: RouletteSlotDef[] };
}


export interface TutorialLesson {
  id: string;
  event: string;
  grid: string[];
  ground: string[][];
  items: { item: string; x: number; y: number; rot: 0 | 1 | 2 | 3; layer: number; count: number }[];
  hints: number;
  block_home: boolean;
  goals: { found?: Record<string, number>; cleaned?: number };
  reward: { shells: number };
  sieve?: { layers_per_fill: number; first_loot?: { item: string; count: number }[]; lock_leave?: boolean };
}

export interface TutorialFile {
  version: number;
  lessons: TutorialLesson[];
}
