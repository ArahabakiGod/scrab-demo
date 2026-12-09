
export const PAL: Record<string, number> = {
  o: 0x3b2418,
  g: 0x5f9e4a,
  G: 0x3f7a35,
  l: 0x8cc26a,
  b: 0x9a6a3a,
  B: 0x6b4527,
  c: 0xd9a066,
  y: 0xf0d9a0,
  r: 0xe8553d,
  R: 0xb83f2c,
  w: 0xfaf6ea,
  k: 0xa7b0b8,
  K: 0x6a727a,
  f: 0xf2a93b,
  F: 0xffe27a,
  t: 0x3aa6a6,
  T: 0x2a7f80,
  n: 0x2b2118,
};

const OUT = 1;

class Grid {
  readonly w: number;
  readonly h: number;
  readonly cells: string[][];

  constructor(
    w: number,
    h: number,
  ) {
    this.w = w + 2 * OUT;
    this.h = h + 2 * OUT;
    this.cells = Array.from({ length: this.h }, () => Array<string>(this.w).fill("."));
  }

  set(x: number, y: number, c: string) {
    const gx = x + OUT;
    const gy = y + OUT;
    if (gx >= 0 && gy >= 0 && gx < this.w && gy < this.h) this.cells[gy]![gx] = c;
  }

  rect(x: number, y: number, w: number, h: number, c: string) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }

  disc(cx: number, cy: number, r: number, c: string) {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.set(x, y, c);
  }

  line(x0: number, y0: number, x1: number, y1: number, c: string) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) this.set(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), c);
  }

  outline(c = "o"): this {
    const add: [number, number][] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.cells[y]![x] !== ".") continue;
        const near = [this.cells[y - 1]?.[x], this.cells[y + 1]?.[x], this.cells[y]?.[x - 1], this.cells[y]?.[x + 1]];
        if (near.some((n) => n !== undefined && n !== "." && n !== c)) add.push([x, y]);
      }
    }
    for (const [x, y] of add) this.cells[y]![x] = c;
    return this;
  }

  rows(): string[] {
    return this.cells.map((r) => r.join(""));
  }
}

export interface Prop {
  rows: string[];
  w: number;
  h: number;
  ax: number;
  ay: number;
}

function done(g: Grid): Prop {
  return { rows: g.rows(), w: g.w, h: g.h, ax: Math.floor(g.w / 2), ay: g.h - OUT };
}

function tent(w: number, h: number): Prop {
  const g = new Grid(w, h + 1);
  const cx = Math.floor(w / 2);
  for (let y = 0; y < h; y++) {
    const half = Math.max(0, Math.round(((y + 1) / h) * (w / 2 - 0.5)));
    for (let x = cx - half; x <= cx + half; x++) {
      const stripe = (x + (y >> 1)) % 4 < 2 ? "g" : "l";
      g.set(x, y + 1, x > cx + half * 0.45 ? "G" : stripe);
    }
  }
  g.set(cx, 0, "b");
  for (let x = cx - Math.round(w / 2 - 0.5); x <= cx + Math.round(w / 2 - 0.5); x += 2) g.set(x, h, "G");
  const door = Math.max(3, Math.round(w / 4));
  for (let y = 0; y < Math.round(h * 0.6); y++) {
    const half = Math.floor((y * door) / (2 * Math.round(h * 0.6))) + 1;
    for (let x = cx - half; x <= cx + half; x++) g.set(x, h - y, y < 2 ? "B" : "n");
  }
  return done(g.outline());
}

function backpack(): Prop {
  const g = new Grid(9, 11);
  g.rect(1, 0, 7, 3, "B");
  g.rect(0, 2, 9, 9, "c");
  g.rect(0, 3, 9, 1, "B");
  g.rect(1, 6, 7, 4, "b");
  g.rect(2, 7, 5, 1, "B");
  g.rect(1, 4, 1, 5, "r");
  g.rect(7, 4, 1, 5, "r");
  g.set(4, 3, "y");
  g.set(0, 2, ".");
  g.set(8, 2, ".");
  return done(g.outline());
}

function campfire(frame: 0 | 1): Prop {
  const g = new Grid(13, 12);
  const flame = frame === 0 ? [1, 3, 3, 5, 5, 5, 3] : [1, 1, 3, 3, 5, 5, 3];
  const top = 0;
  flame.forEach((wd, i) => {
    const y = top + i;
    const x0 = 6 - Math.floor(wd / 2) + (frame === 1 && i < 3 ? 1 : 0);
    for (let k = 0; k < wd; k++) g.set(x0 + k, y, i < 3 ? "f" : k > 0 && k < wd - 1 && i > 3 ? "F" : "f");
  });
  g.rect(3, 7, 7, 2, "B");
  g.line(2, 9, 10, 7, "b");
  g.line(10, 9, 2, 7, "b");
  for (const [x, c] of [[0, "k"], [3, "K"], [6, "k"], [9, "K"], [11, "k"]] as const) g.rect(x, 9, 2, 2, c);
  return done(g.outline());
}

function umbrella(w: number): Prop {
  const g = new Grid(w, 13);
  const cx = Math.floor(w / 2);
  const r = Math.floor(w / 2);
  for (let y = 0; y < Math.floor(r * 0.8); y++) {
    const half = Math.round(Math.sqrt(Math.max(0, r * r - (r - y * 1.25) ** 2)));
    for (let x = cx - half; x <= cx + half; x++) g.set(x, y, Math.floor((x - cx + w) / 2) % 2 === 0 ? "g" : "l");
  }
  g.line(cx, Math.floor(r * 0.8), cx, 12, "b");
  g.rect(cx - 2, 12, 5, 1, "y");
  return done(g.outline());
}

function mat(w: number): Prop {
  const g = new Grid(w, 4);
  for (let x = 0; x < w; x++) g.rect(x, 0, 1, 4, Math.floor(x / 2) % 2 === 0 ? "r" : "w");
  g.rect(0, 0, w, 1, "R");
  return done(g.outline());
}

function bucket(): Prop {
  const g = new Grid(10, 7);
  g.rect(1, 1, 6, 6, "t");
  g.rect(2, 6, 4, 1, "T");
  g.rect(0, 0, 8, 1, "T");
  g.rect(6, 2, 1, 5, "T");
  g.line(8, 5, 9, 0, "b");
  g.rect(8, 0, 2, 2, "y");
  return done(g.outline());
}

function leanTo(): Prop {
  const g = new Grid(19, 11);
  g.line(2, 10, 2, 1, "b");
  g.line(16, 10, 16, 4, "b");
  for (let x = 0; x < 19; x++) {
    const top = Math.round(1 + (x / 18) * 4);
    g.rect(x, top, 1, 5, Math.floor((x + top) / 2) % 2 === 0 ? "g" : "l");
  }
  g.rect(3, 6, 12, 1, "G");
  g.rect(4, 7, 10, 4, "n");
  return done(g.outline());
}

function lantern(): Prop {
  const g = new Grid(7, 10);
  g.line(2, 0, 4, 0, "b");
  g.set(1, 1, "b");
  g.set(5, 1, "b");
  g.rect(1, 2, 5, 6, "B");
  g.rect(2, 3, 3, 4, "F");
  g.rect(3, 4, 1, 2, "w");
  g.rect(0, 8, 7, 1, "B");
  return done(g.outline());
}

function crate(): Prop {
  const g = new Grid(10, 8);
  g.rect(0, 0, 10, 8, "b");
  g.rect(0, 0, 10, 1, "B");
  g.rect(0, 7, 10, 1, "B");
  g.rect(0, 0, 1, 8, "B");
  g.rect(9, 0, 1, 8, "B");
  g.line(1, 1, 8, 6, "B");
  g.line(8, 1, 1, 6, "B");
  return done(g.outline());
}

function cooler(): Prop {
  const g = new Grid(12, 8);
  g.rect(0, 2, 12, 6, "t");
  g.rect(0, 0, 12, 3, "w");
  g.rect(0, 2, 12, 1, "T");
  g.rect(2, 4, 8, 1, "T");
  g.rect(5, 0, 2, 1, "k");
  return done(g.outline());
}

function hammock(): Prop {
  const g = new Grid(24, 13);
  g.line(1, 0, 1, 12, "b");
  g.line(22, 0, 22, 12, "b");
  g.rect(0, 12, 3, 1, "B");
  g.rect(21, 12, 3, 1, "B");
  for (let x = 2; x <= 21; x++) {
    const y = 3 + Math.round(Math.sin(((x - 2) / 19) * Math.PI) * 4);
    const c = Math.floor(x / 2) % 2 === 0 ? "r" : "w";
    g.set(x, y, c);
    g.set(x, y + 1, c === "r" ? "R" : "k");
  }
  return done(g.outline());
}

function tripod(): Prop {
  const g = new Grid(13, 13);
  g.line(1, 12, 6, 0, "b");
  g.line(11, 12, 6, 0, "b");
  g.line(6, 12, 6, 0, "B");
  return done(g.outline());
}

function pot(): Prop {
  const g = new Grid(9, 8);
  g.rect(1, 1, 7, 6, "K");
  g.rect(0, 0, 9, 2, "K");
  g.rect(1, 1, 2, 4, "k");
  g.rect(2, 7, 5, 1, "K");
  g.rect(3, 0, 3, 1, "n");
  return done(g.outline());
}

function table(): Prop {
  const g = new Grid(18, 10);
  g.rect(0, 0, 18, 2, "b");
  g.rect(0, 1, 18, 1, "B");
  g.rect(1, 2, 3, 8, "B");
  g.rect(14, 2, 3, 8, "B");
  g.rect(6, 5, 6, 5, "b");
  g.rect(6, 5, 6, 1, "B");
  return done(g.outline());
}

function flag(): Prop {
  const g = new Grid(8, 15);
  g.rect(0, 0, 1, 15, "b");
  g.rect(1, 0, 6, 4, "r");
  g.rect(1, 3, 6, 1, "R");
  g.rect(0, 14, 3, 1, "B");
  return done(g.outline());
}

export const PROPS: Record<string, Prop> = {
  tent_s: tent(19, 10),
  tent_m: tent(23, 12),
  tent_l: tent(29, 15),
  tent_xs: tent(15, 9),
  backpack: backpack(),
  campfire: campfire(0),
  campfire_b: campfire(1),
  umbrella: umbrella(17),
  mat: mat(14),
  bucket: bucket(),
  lean_to: leanTo(),
  lantern: lantern(),
  crate: crate(),
  cooler: cooler(),
  hammock: hammock(),
  tripod: tripod(),
  pot: pot(),
  table: table(),
  flag: flag(),
};

export interface CampPlacement {
  prop: keyof typeof PROPS;
  x: number;
  y: number;
}

export type CampSize = "small" | "medium" | "large";

export const CAMPS: Record<CampSize, CampPlacement[][]> = {
  small: [
    [{ prop: "tent_s", x: 7, y: 0 }, { prop: "backpack", x: -11, y: 0 }],
    [{ prop: "mat", x: -9, y: 3 }, { prop: "umbrella", x: 4, y: 0 }, { prop: "bucket", x: 18, y: 1 }],
    [{ prop: "lean_to", x: 5, y: 0 }, { prop: "lantern", x: -10, y: 1 }],
  ],
  medium: [
    [{ prop: "tent_m", x: 4, y: 0 }, { prop: "campfire", x: -17, y: 3 }, { prop: "backpack", x: 24, y: 1 }],
    [{ prop: "tent_m", x: -10, y: 0 }, { prop: "crate", x: 8, y: 1 }, { prop: "hammock", x: 28, y: 0 }],
    [{ prop: "umbrella", x: 0, y: 0 }, { prop: "cooler", x: -17, y: 1 }, { prop: "campfire", x: 17, y: 3 }],
  ],
  large: [
    [{ prop: "tent_l", x: 0, y: 0 }, { prop: "campfire", x: -25, y: 4 }, { prop: "backpack", x: -13, y: 6 }, { prop: "crate", x: 21, y: 1 }, { prop: "crate", x: 31, y: 1 }, { prop: "flag", x: 39, y: 1 }],
    [{ prop: "tent_m", x: -14, y: 0 }, { prop: "tent_xs", x: 8, y: 1 }, { prop: "campfire", x: -3, y: 9 }, { prop: "lantern", x: 20, y: 2 }, { prop: "hammock", x: 36, y: 0 }],
    [{ prop: "umbrella", x: -28, y: 0 }, { prop: "tent_s", x: -8, y: 0 }, { prop: "campfire", x: 12, y: 4 }, { prop: "tripod", x: 12, y: 1 }, { prop: "pot", x: 12, y: -3 }, { prop: "table", x: 31, y: 1 }, { prop: "flag", x: 44, y: 1 }],
  ],
};

export function campSizeOf(size: string): CampSize {
  return size === "large" || size === "medium" ? size : "small";
}

export function campVariant(size: CampSize, siteId: string): CampPlacement[] {
  let h = 2166136261;
  for (let i = 0; i < siteId.length; i++) h = Math.imul(h ^ siteId.charCodeAt(i), 16777619);
  const variants = CAMPS[size];
  return variants[(h >>> 0) % variants.length]!;
}

export function campBounds(placements: readonly CampPlacement[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of placements) {
    const pr = PROPS[p.prop]!;
    x0 = Math.min(x0, p.x - pr.ax);
    x1 = Math.max(x1, p.x - pr.ax + pr.w);
    y0 = Math.min(y0, p.y - pr.ay);
    y1 = Math.max(y1, p.y - pr.ay + pr.h);
  }
  return { x0, y0, x1, y1 };
}
