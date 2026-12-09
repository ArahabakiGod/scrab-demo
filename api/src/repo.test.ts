import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { emptySocial } from "./commands";
import { FilePhotoRepo, FileRepo, FileSocialRepo, MemoryPhotoRepo, MemoryRepo, type PhotoRepo, type PlayerRepo } from "./repo";

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function tempDir() {
  const d = await mkdtemp(join(tmpdir(), "scrab-repo-test-"));
  dirs.push(d);
  return d;
}

const repos: [string, () => Promise<PlayerRepo>][] = [
  ["MemoryRepo", async () => new MemoryRepo()],
  ["FileRepo", async () => new FileRepo(await tempDir())],
];

describe.each(repos)("ключи игроков: %s", (_name, make) => {
  it("ключ занимает только один игрок, даже при одновременных запросах", async () => {
    const repo = await make();
    const ids = [A, B, B, A];
    const results = await Promise.all(ids.map((id) => repo.claim("code:ABCDEFGH", id)));
    const owner = await repo.lookup("code:ABCDEFGH");
    expect([A, B]).toContain(owner);
    results.forEach((r, i) => expect(r).toBe(ids[i] === owner));
    expect(await repo.claim("code:ABCDEFGH", owner!)).toBe(true);
    expect(await repo.claim("code:ABCDEFGH", owner === A ? B : A)).toBe(false);
  });

  it("освободить ключ может только владелец", async () => {
    const repo = await make();
    await repo.claim("google:123", A);
    await repo.release("google:123", B);
    expect(await repo.lookup("google:123")).toBe(A);
    await repo.release("google:123", A);
    expect(await repo.lookup("google:123")).toBeNull();
    expect(await repo.claim("google:123", B)).toBe(true);
  });

  it("releaseAll освобождает все ключи игрока и не трогает чужие; повтор безопасен; delete стирает сохранение", async () => {
    const repo = await make();
    await repo.claim("uuid:u-a", A);
    await repo.claim("code:AAAAAAAA", A);
    await repo.claim("google:pgs-77", A);
    await repo.claim("google:dev-bob", B);
    await repo.releaseAll(A);
    await repo.releaseAll(A);
    for (const key of ["uuid:u-a", "code:AAAAAAAA", "google:pgs-77"]) expect(await repo.lookup(key)).toBeNull();
    expect(await repo.lookup("google:dev-bob")).toBe(B);
    await repo.delete(A);
    expect(await repo.get(A)).toBeNull();
  });
});

describe("FileRepo на диске", () => {
  it("releaseAll без каталога ключей не падает; дружба и сохранение удаляются файлами", async () => {
    const dir = await tempDir();
    const repo = new FileRepo(dir);
    await repo.releaseAll(A);
    const social = new FileSocialRepo(dir);
    await social.put(A, { ...emptySocial(), friends: [{ uuid: B, at: 1 }] });
    await social.delete(A);
    await social.delete(A);
    expect(await social.get(A)).toEqual(emptySocial());
  });

  it("в именах файлов ключей нет самих ключей (идентификатора Google), временных файлов не остаётся", async () => {
    const dir = await tempDir();
    const repo = new FileRepo(dir);
    await repo.claim("google:109876543210", A);
    const files = await readdir(join(dir, "keys"));
    expect(files).toHaveLength(1);
    expect(files[0]).not.toContain("109876543210");
    expect(files[0]).toMatch(/^[0-9a-f]{64}\.json$/);
  });

  it("дружба: пустой документ по умолчанию, запись и чтение, чужой путь вместо UUID отвергается", async () => {
    const social = new FileSocialRepo(await tempDir());
    expect(await social.get(A)).toEqual(emptySocial());
    await social.put(A, { ...emptySocial(), friends: [{ uuid: B, at: 1 }] });
    expect((await social.get(A)).friends).toEqual([{ uuid: B, at: 1 }]);
    await expect(social.get("../../secret")).rejects.toThrow();
  });

  it("дружба: документ, записанный до визитов (без лайков), читается с пустыми лайками", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "social"), { recursive: true });
    await writeFile(join(dir, "social", `${A}.json`), JSON.stringify({ friends: [{ uuid: B, at: 5 }], incoming: [], outgoing: [] }));
    const doc = await new FileSocialRepo(dir).get(A);
    expect(doc.friends).toEqual([{ uuid: B, at: 5 }]);
    expect(doc.likes).toEqual({ total: 0, day: "", today: [] });
  });
});

describe.each<[string, () => Promise<PhotoRepo>]>([
  ["MemoryPhotoRepo", async () => new MemoryPhotoRepo()],
  ["FilePhotoRepo", async () => new FilePhotoRepo(await tempDir())],
])("%s: снимки", (_name, make) => {
  it("кладёт, отдаёт, удаляет; чужой uuid и нет файла - null", async () => {
    const repo = await make();
    expect(await repo.get(A, "p1")).toBeNull();
    await repo.put(A, "p1", new Uint8Array([1, 2, 3]));
    expect(Array.from((await repo.get(A, "p1"))!)).toEqual([1, 2, 3]);
    expect(await repo.get(B, "p1")).toBeNull();
    await repo.delete(A, "p1");
    expect(await repo.get(A, "p1")).toBeNull();
    await repo.delete(A, "p1");
  });

  it("FilePhotoRepo не пускает путь наружу", async () => {
    const repo = new FilePhotoRepo(await tempDir());
    await expect(repo.put(A, "../x", new Uint8Array([1]))).rejects.toThrow();
    await expect(repo.get("..", "p1")).rejects.toThrow();
  });
});
