// Player storage behind one interface: memory (tests, and this browser demo), files (development), Postgres later. A save is a JSON string that migrates on read. Unique keys (public uuid, friend code, linked Google account) work like unique indexes.

import { createHash, randomBytes } from "node:crypto";
import { link, mkdir, readdir, readFile, rename, rm, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSave, serializeSave, type SaveData } from "@scrab/shared/save";
import { isPlayerId } from "./auth";
import { isPhotoId } from "./photo";
import { emptySocial, normalizeSocial, type SocialDoc } from "./commands";

export interface PlayerRepo {
  get(id: string): Promise<SaveData | null>;
  put(id: string, save: SaveData): Promise<void>;
  lookup(key: string): Promise<string | null>;
  claim(key: string, id: string): Promise<boolean>;
  release(key: string, id: string): Promise<void>;
  releaseAll(id: string): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface SocialRepo {
  get(uuid: string): Promise<SocialDoc>;
  put(uuid: string, doc: SocialDoc): Promise<void>;
  delete(uuid: string): Promise<void>;
}

export interface PhotoRepo {
  put(uuid: string, id: string, bytes: Uint8Array): Promise<void>;
  get(uuid: string, id: string): Promise<Uint8Array | null>;
  delete(uuid: string, id: string): Promise<void>;
}

export class MemoryRepo implements PlayerRepo {
  private rows = new Map<string, string>();
  private keys = new Map<string, string>();

  async get(id: string) {
    const raw = this.rows.get(id);
    return raw ? parseSave(raw) : null;
  }

  async put(id: string, save: SaveData) {
    this.rows.set(id, serializeSave(save));
  }

  async lookup(key: string) {
    return this.keys.get(key) ?? null;
  }

  async claim(key: string, id: string) {
    const owner = this.keys.get(key);
    if (owner !== undefined) return owner === id;
    this.keys.set(key, id);
    return true;
  }

  async release(key: string, id: string) {
    if (this.keys.get(key) === id) this.keys.delete(key);
  }

  async releaseAll(id: string) {
    for (const [key, owner] of [...this.keys]) if (owner === id) this.keys.delete(key);
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

export class MemorySocialRepo implements SocialRepo {
  private rows = new Map<string, string>();

  async get(uuid: string) {
    const raw = this.rows.get(uuid);
    return raw ? normalizeSocial(JSON.parse(raw) as Partial<SocialDoc>) : emptySocial();
  }

  async put(uuid: string, doc: SocialDoc) {
    this.rows.set(uuid, JSON.stringify(doc));
  }

  async delete(uuid: string) {
    this.rows.delete(uuid);
  }
}

export class MemoryPhotoRepo implements PhotoRepo {
  private rows = new Map<string, Uint8Array>();

  async put(uuid: string, id: string, bytes: Uint8Array) {
    this.rows.set(`${uuid}/${id}`, new Uint8Array(bytes));
  }

  async get(uuid: string, id: string) {
    return this.rows.get(`${uuid}/${id}`) ?? null;
  }

  async delete(uuid: string, id: string) {
    this.rows.delete(`${uuid}/${id}`);
  }
}

async function writeAtomic(file: string, data: string): Promise<void> {
  await writeFile(`${file}.tmp`, data, "utf8");
  await rename(`${file}.tmp`, file);
}

async function readOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

export class FileRepo implements PlayerRepo {
  constructor(private readonly dir: string) {}

  private path(id: string): string {
    if (!isPlayerId(id)) throw new Error(`Bad player id: ${id}`);
    return join(this.dir, `${id}.json`);
  }

  private keyPath(key: string): string {
    return join(this.dir, "keys", `${createHash("sha256").update(key).digest("hex")}.json`);
  }

  async get(id: string) {
    const raw = await readOrNull(this.path(id));
    return raw === null ? null : parseSave(raw);
  }

  async put(id: string, save: SaveData) {
    await mkdir(this.dir, { recursive: true });
    await writeAtomic(this.path(id), serializeSave(save));
  }

  async lookup(key: string) {
    const raw = await readOrNull(this.keyPath(key));
    if (raw === null) return null;
    const row = JSON.parse(raw) as { key: string; id: string };
    return row.key === key ? row.id : null;
  }

  async claim(key: string, id: string) {
    const file = this.keyPath(key);
    await mkdir(join(this.dir, "keys"), { recursive: true });
    const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
    await writeFile(tmp, JSON.stringify({ key, id }), "utf8");
    try {
      await link(tmp, file);
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      return (await this.lookup(key)) === id;
    } finally {
      await unlink(tmp).catch(() => undefined);
    }
  }

  async release(key: string, id: string) {
    if ((await this.lookup(key)) !== id) return;
    await unlink(this.keyPath(key)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== "ENOENT") throw e;
    });
  }

  async releaseAll(id: string) {
    let names: string[];
    try {
      names = await readdir(join(this.dir, "keys"));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const file = join(this.dir, "keys", name);
      const raw = await readOrNull(file);
      if (raw === null) continue;
      let row: { id?: unknown };
      try {
        row = JSON.parse(raw) as { id?: unknown };
      } catch {
        continue;
      }
      if (row.id === id) await rm(file, { force: true });
    }
  }

  async delete(id: string) {
    await rm(this.path(id), { force: true });
  }
}

export class FileSocialRepo implements SocialRepo {
  constructor(private readonly dir: string) {}

  private path(uuid: string): string {
    if (!isPlayerId(uuid)) throw new Error(`Bad player uuid: ${uuid}`);
    return join(this.dir, "social", `${uuid}.json`);
  }

  async get(uuid: string) {
    const raw = await readOrNull(this.path(uuid));
    return raw === null ? emptySocial() : normalizeSocial(JSON.parse(raw) as Partial<SocialDoc>);
  }

  async put(uuid: string, doc: SocialDoc) {
    await mkdir(join(this.dir, "social"), { recursive: true });
    await writeAtomic(this.path(uuid), JSON.stringify(doc));
  }

  async delete(uuid: string) {
    await rm(this.path(uuid), { force: true });
  }
}

export class FilePhotoRepo implements PhotoRepo {
  constructor(private readonly dir: string) {}

  private path(uuid: string, id: string): string {
    if (!isPlayerId(uuid) || !isPhotoId(id)) throw new Error(`Bad photo path: ${uuid}/${id}`);
    return join(this.dir, "photos", uuid, `${id}.webp`);
  }

  async put(uuid: string, id: string, bytes: Uint8Array) {
    const file = this.path(uuid, id);
    await mkdir(join(this.dir, "photos", uuid), { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, bytes);
    await rename(tmp, file);
  }

  async get(uuid: string, id: string) {
    try {
      return new Uint8Array(await readFile(this.path(uuid, id)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  async delete(uuid: string, id: string) {
    await rm(this.path(uuid, id), { force: true });
  }
}

export function createPlayerLock() {
  const tails = new Map<string, Promise<unknown>>();
  const withLock = async function withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = tails.get(id) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => undefined);
    tails.set(id, tail);
    try {
      return await run;
    } finally {
      if (tails.get(id) === tail) tails.delete(id);
    }
  };
  return withLock;
}

export type PlayerLock = ReturnType<typeof createPlayerLock>;

export function withLocks<T>(lock: PlayerLock, ids: readonly (string | null | undefined)[], fn: () => Promise<T>): Promise<T> {
  const sorted = [...new Set(ids.filter((id): id is string => !!id))].sort();
  const run = (i: number): Promise<T> => (i === sorted.length ? fn() : lock(sorted[i]!, () => run(i + 1)));
  return run(0);
}
