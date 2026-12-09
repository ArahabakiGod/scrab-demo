// Keys of game texts from data/*.json. The Russian text lives in the data (it is the source); translations are in locales/<lang>/content.json under these keys.

export const CONTENT_NAMESPACES = [
  "rarity", "category", "tag", "set", "item", "location", "site_size", "difficulty", "ground", "event", "merchant", "npc", "friendship",
  "resource", "home", "hub", "region", "profile", "leaderboard", "stat", "track", "track_desc", "perk", "season", "weather", "trait", "shop", "preset", "postcard", "achievement",
] as const;

export type ContentNamespace = (typeof CONTENT_NAMESPACES)[number];
export type ContentKey = `${ContentNamespace}.${string}`;

export const ck = {
  rarity: (id: string) => `rarity.${id}` as const,
  category: (id: string) => `category.${id}` as const,
  tag: (id: string) => `tag.${id}` as const,
  set: (id: string, field: "name" | "bonus") => `set.${id}.${field}` as const,
  item: (id: string, field: "name" | "desc" | "journal") => `item.${id}.${field}` as const,
  location: (id: string) => `location.${id}` as const,
  siteSize: (id: string, field: "name" | "expedition") => `site_size.${id}.${field}` as const,
  difficulty: (id: string) => `difficulty.${id}` as const,
  ground: (id: string, field: "name" | "journal" | "clean_hint") => `ground.${id}.${field}` as const,
  event: (id: string, field: "name" | "flavor") => `event.${id}.${field}` as const,
  merchant: (id: string, field: "name" | "species" | "greeting" | "journal") => `merchant.${id}.${field}` as const,
  npc: (id: string, field: "name" | "species" | "journal" | "greeting") => `npc.${id}.${field}` as const,
  friendship: (level: number) => `friendship.${level}` as const,
  resource: (id: string) => `resource.${id}` as const,
  home: (id: string, field: "name" | "desc") => `home.${id}.${field}` as const,
  hub: (id: string) => `hub.${id}` as const,
  region: (id: string, field: "name" | "desc" | "journal") => `region.${id}.${field}` as const,
  profile: (id: string) => `profile.${id}` as const,
  leaderboard: (id: string) => `leaderboard.${id}` as const,
  stat: (id: string) => `stat.${id}` as const,
  track: (id: string) => `track.${id}` as const,
  trackDesc: (id: string) => `track_desc.${id}` as const,
  perk: (id: string, field: "name" | "desc") => `perk.${id}.${field}` as const,
  season: (id: string) => `season.${id}` as const,
  weather: (id: string, field: "name" | "effect") => `weather.${id}.${field}` as const,
  trait: (kind: "color" | "size" | "pattern", id: string) => `trait.${kind}.${id}` as const,
  shopSection: (id: string) => `shop.section.${id}` as const,
  shop: (id: string, field: "name" | "desc") => `shop.${id}.${field}` as const,
  preset: (id: string, field: "name" | "desc") => `preset.${id}.${field}` as const,
  postcard: (kind: "phrase" | "stamp", id: string) => `postcard.${kind}.${id}` as const,
  achievement: (id: string, field: "name" | "desc") => `achievement.${id}.${field}` as const,
};

type Named = { id: string; name: string };

export interface ContentSource {
  items: {
    rarities: Record<string, { name: string }>;
    categories: Record<string, string>;
    tags: Record<string, string>;
    trait_colors: Record<string, { name: string }>;
    trait_sizes: Record<string, { name: string }>;
    trait_patterns: Record<string, string>;
    sets: (Named & { bonus_text: string })[];
    items: (Named & { desc: string; journal?: string })[];
  };
  events: {
    locations: Named[];
    site_sizes: Record<string, { name: string; expedition: string }>;
    difficulties: Record<string, { name: string }>;
    ground: Record<string, { name: string; journal: string; clean_hint: string }>;
    events: (Named & { flavor: string })[];
  };
  merchants: {
    rules: { friendship_bonuses: { level: number; text: string }[] };
    merchants: (Named & { species: string; greeting: string; journal: string })[];
  };
  hub: {
    regions: (Named & { desc: string; journal: string })[];
    nodes: { id: string; name?: string }[];
  };
  progression: {
    resources: Record<string, { name: string }>;
    homes: (Named & { desc: string })[];
    journal: { npcs: (Named & { species: string; journal: string; greeting?: string })[] };
  };
  social: {
    profile_cosmetics: Named[];
    leaderboards: Named[];
  };
  upgrades: {
    stats: Record<string, { name: string }>;
    tracks: (Named & { desc?: string })[];
    perks: { list: (Named & { desc: string })[] };
  };
  world: {
    seasons: { list: Named[] };
    weather: { types: (Named & { effects?: { text?: string } })[] };
  };
  shop: {
    sections: Named[];
    products: (Named & { desc?: string })[];
    offers: (Named & { desc?: string })[];
  };
  home_presets: { presets: (Named & { desc: string })[] };
  postcard: { phrases: { id: string; text: string }[]; stamps: Named[] };
  achievements?: { achievements: (Named & { desc: string })[] };
}

export function contentStrings(d: ContentSource): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (key: string, text: string | undefined) => {
    if (text === undefined) return;
    if (key in out) throw new Error(`Duplicate content key: ${key}`);
    out[key] = text;
  };

  for (const [id, r] of Object.entries(d.items.rarities)) put(ck.rarity(id), r.name);
  for (const [id, text] of Object.entries(d.items.categories)) put(ck.category(id), text);
  for (const [id, text] of Object.entries(d.items.tags)) put(ck.tag(id), text);
  for (const [id, c] of Object.entries(d.items.trait_colors)) put(ck.trait("color", id), c.name);
  for (const [id, z] of Object.entries(d.items.trait_sizes)) put(ck.trait("size", id), z.name);
  for (const [id, text] of Object.entries(d.items.trait_patterns)) put(ck.trait("pattern", id), text);
  for (const s of d.items.sets) {
    put(ck.set(s.id, "name"), s.name);
    put(ck.set(s.id, "bonus"), s.bonus_text);
  }
  for (const it of d.items.items) {
    put(ck.item(it.id, "name"), it.name);
    put(ck.item(it.id, "desc"), it.desc);
    put(ck.item(it.id, "journal"), it.journal);
  }

  for (const l of d.events.locations) put(ck.location(l.id), l.name);
  for (const [id, s] of Object.entries(d.events.site_sizes)) {
    put(ck.siteSize(id, "name"), s.name);
    put(ck.siteSize(id, "expedition"), s.expedition);
  }
  for (const [id, s] of Object.entries(d.events.difficulties)) put(ck.difficulty(id), s.name);
  for (const [id, g] of Object.entries(d.events.ground)) {
    put(ck.ground(id, "name"), g.name);
    put(ck.ground(id, "journal"), g.journal);
    put(ck.ground(id, "clean_hint"), g.clean_hint);
  }
  for (const e of d.events.events) {
    put(ck.event(e.id, "name"), e.name);
    put(ck.event(e.id, "flavor"), e.flavor);
  }

  for (const m of d.merchants.merchants) {
    put(ck.merchant(m.id, "name"), m.name);
    put(ck.merchant(m.id, "species"), m.species);
    put(ck.merchant(m.id, "greeting"), m.greeting);
    put(ck.merchant(m.id, "journal"), m.journal);
  }
  for (const b of d.merchants.rules.friendship_bonuses) put(ck.friendship(b.level), b.text);

  for (const [id, r] of Object.entries(d.progression.resources)) put(ck.resource(id), r.name);
  for (const n of d.progression.journal.npcs) {
    put(ck.npc(n.id, "name"), n.name);
    put(ck.npc(n.id, "species"), n.species);
    put(ck.npc(n.id, "journal"), n.journal);
    put(ck.npc(n.id, "greeting"), n.greeting);
  }
  for (const h of d.progression.homes) {
    put(ck.home(h.id, "name"), h.name);
    put(ck.home(h.id, "desc"), h.desc);
  }

  for (const n of d.hub.nodes) put(ck.hub(n.id), n.name);
  for (const r of d.hub.regions) {
    put(ck.region(r.id, "name"), r.name);
    put(ck.region(r.id, "desc"), r.desc);
    put(ck.region(r.id, "journal"), r.journal);
  }

  for (const p of d.social.profile_cosmetics) put(ck.profile(p.id), p.name);
  for (const l of d.social.leaderboards) put(ck.leaderboard(l.id), l.name);

  for (const [id, s] of Object.entries(d.upgrades.stats)) put(ck.stat(id), s.name);
  for (const t of d.upgrades.tracks) {
    put(ck.track(t.id), t.name);
    put(ck.trackDesc(t.id), t.desc);
  }
  for (const p of d.upgrades.perks.list) {
    put(ck.perk(p.id, "name"), p.name);
    put(ck.perk(p.id, "desc"), p.desc);
  }

  for (const s of d.world.seasons.list) put(ck.season(s.id), s.name);
  for (const w of d.world.weather.types) {
    put(ck.weather(w.id, "name"), w.name);
    put(ck.weather(w.id, "effect"), w.effects?.text);
  }

  for (const s of d.shop.sections) put(ck.shopSection(s.id), s.name);
  for (const p of [...d.shop.products, ...d.shop.offers]) {
    put(ck.shop(p.id, "name"), p.name);
    put(ck.shop(p.id, "desc"), p.desc);
  }

  for (const p of d.home_presets.presets) {
    put(ck.preset(p.id, "name"), p.name);
    put(ck.preset(p.id, "desc"), p.desc);
  }
  for (const p of d.postcard.phrases) put(ck.postcard("phrase", p.id), p.text);
  for (const p of d.postcard.stamps) put(ck.postcard("stamp", p.id), p.name);
  for (const a of d.achievements?.achievements ?? []) {
    put(ck.achievement(a.id, "name"), a.name);
    put(ck.achievement(a.id, "desc"), a.desc);
  }
  return out;
}
