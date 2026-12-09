import { ApiPaths, photoPath, type ApiErrorBody, type PhotoUploadResponse, type StateResponse } from "@scrab/shared/api";
import { progressionData } from "@scrab/shared/data";
import { START_HOME_ID } from "@scrab/shared/home";
import type { SaveData } from "@scrab/shared/save";
import { describe, expect, it } from "vitest";
import { socialData } from "@scrab/shared/data";
import { decodePhoto, inspectPhoto, nextPhotoId } from "./photo";
import { testServer, withProgress } from "./testing";

const FRAME = "decor_picture_frame";
const LIMITS = progressionData.home_fun.photos;
const UNLOCK = socialData.home_visits.unlock_level;

function webp(width: number, height: number, kind: "lossy" | "lossless" | "extended" = "extended", size = 64): Uint8Array {
  const b = new Uint8Array(Math.max(size, 40));
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x45, 0x42, 0x50], 8);
  if (kind === "extended") {
    b.set([0x56, 0x50, 0x38, 0x58], 12);
    b[24] = (width - 1) & 255; b[25] = ((width - 1) >> 8) & 255; b[26] = ((width - 1) >> 16) & 255;
    b[27] = (height - 1) & 255; b[28] = ((height - 1) >> 8) & 255; b[29] = ((height - 1) >> 16) & 255;
  } else if (kind === "lossy") {
    b.set([0x56, 0x50, 0x38, 0x20], 12);
    b.set([0x9d, 0x01, 0x2a], 23);
    b[26] = width & 255; b[27] = (width >> 8) & 0x3f;
    b[28] = height & 255; b[29] = (height >> 8) & 0x3f;
  } else {
    b.set([0x56, 0x50, 0x38, 0x4c], 12);
    b[20] = 0x2f;
    const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
    b[21] = bits & 255; b[22] = (bits >> 8) & 255; b[23] = (bits >> 16) & 255; b[24] = (bits >>> 24) & 255;
  }
  return b;
}

function jpeg(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
    0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x01, 0x01, 0x11, 0x00,
    0xff, 0xd9,
  ]);
}

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");

async function owner(s: ReturnType<typeof testServer>, name = "Хозяин", level = UNLOCK) {
  const d = s.device();
  const { save } = await d.guest();
  await d.patch((x: SaveData) => ({ ...withProgress(name, level)(x), storage: [{ itemId: FRAME, count: 1 }] }));
  return Object.assign(d, { uuid: save.player.uuid, code: save.player.friendCode });
}
type P = Awaited<ReturnType<typeof owner>>;

const upload = (p: P, bytes: Uint8Array) => p.call<PhotoUploadResponse>(ApiPaths.photoUpload, { data: b64(bytes) });
const err = (r: { json: unknown }) => (r.json as ApiErrorBody).error;

async function frameWith(p: P, photo: string) {
  const r = await p.call<StateResponse>(ApiPaths.homeArrange, {
    ops: [{ op: "place", itemId: FRAME, target: { mode: "hang", on: { kind: "wall" }, x: 30, y: 30, angle: 0, flip: false } }],
  });
  expect(r.status).toBe(200);
  const uid = r.json.save.home.layouts[START_HOME_ID]!.items[0]!.uid;
  const r2 = await p.call<StateResponse>(ApiPaths.homeArrange, { ops: [{ op: "photo", uid, photo }] });
  expect(r2.status).toBe(200);
  return uid;
}

const get = (p: P, ownerUuid: string, id: string) => p.call<unknown>(photoPath(ownerUuid, id));
async function fetchPhoto(s: ReturnType<typeof testServer>, p: P, ownerUuid: string, id: string) {
  const res = await s.app.request(photoPath(ownerUuid, id), { headers: { authorization: `Bearer ${p.token}` } });
  return { status: res.status, type: res.headers.get("content-type"), bytes: new Uint8Array(await res.arrayBuffer()) };
}

describe("заголовок файла", () => {
  it("читает размеры WebP всех видов и JPEG, лишнее отвергает", () => {
    expect(inspectPhoto(webp(720, 540, "extended"))).toEqual({ type: "webp", width: 720, height: 540 });
    expect(inspectPhoto(webp(720, 540, "lossy"))).toEqual({ type: "webp", width: 720, height: 540 });
    expect(inspectPhoto(webp(720, 540, "lossless"))).toEqual({ type: "webp", width: 720, height: 540 });
    expect(inspectPhoto(jpeg(640, 480))).toEqual({ type: "jpeg", width: 640, height: 480 });
    expect(inspectPhoto(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull(); // PNG
    expect(inspectPhoto(new Uint8Array(0))).toBeNull();
  });

  it("decodePhoto: размер, ширина, строгая base64", () => {
    const ok = webp(LIMITS.width, 540);
    expect(decodePhoto(b64(ok), LIMITS)?.info.width).toBe(LIMITS.width);
    expect(decodePhoto(b64(webp(LIMITS.width + 1, 540)), LIMITS)).toBeNull();
    expect(decodePhoto(b64(webp(100, LIMITS.width + 1)), LIMITS)).toBeNull();
    expect(decodePhoto(b64(webp(100, 100, "extended", LIMITS.max_kb * 1024 + 1)), LIMITS)).toBeNull();
    expect(decodePhoto(b64(webp(100, 100, "extended", LIMITS.max_kb * 1024)), LIMITS)).not.toBeNull();
    expect(decodePhoto("не base64!", LIMITS)).toBeNull();
    expect(decodePhoto("", LIMITS)).toBeNull();
  });

  it("nextPhotoId: наибольший номер плюс один", () => {
    expect(nextPhotoId([])).toBe("p1");
    expect(nextPhotoId(["p1", "p2"])).toBe("p3");
    expect(nextPhotoId(["p4", "p2"])).toBe("p5");
    expect(nextPhotoId(["junk"])).toBe("p1");
  });
});

describe("загрузка и удаление", () => {
  it("снимок попадает в save.photos, файл отдаётся владельцу тем же содержимым", async () => {
    const s = testServer();
    const p = await owner(s);
    const bytes = webp(720, 540);
    const r = await upload(p, bytes);
    expect(r.status).toBe(200);
    expect(r.json.id).toBe("p1");
    expect(r.json.save.photos).toEqual(["p1"]);
    expect((await upload(p, jpeg(640, 480))).json.id).toBe("p2");

    const f = await fetchPhoto(s, p, p.uuid, "p1");
    expect(f.status).toBe(200);
    expect(f.type).toBe("image/webp");
    expect(Array.from(f.bytes)).toEqual(Array.from(bytes));
    expect((await fetchPhoto(s, p, p.uuid, "p2")).type).toBe("image/jpeg");
    expect(JSON.stringify((await p.save()).photos)).toBe('["p1","p2"]');
  });

  it("плохие файлы: не картинка, PNG, велик по размеру, широкий, битая base64, лишние поля", async () => {
    const s = testServer();
    const p = await owner(s);
    expect(err(await upload(p, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])))).toBe("photo_bad");
    expect(err(await upload(p, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])))).toBe("photo_bad");
    expect(err(await upload(p, webp(LIMITS.width + 1, 100)))).toBe("photo_bad");
    expect(err(await upload(p, webp(100, 100, "extended", LIMITS.max_kb * 1024 + 1)))).toBe("photo_bad");
    expect((await p.call(ApiPaths.photoUpload, { data: "!!!" })).json).toEqual({ error: "photo_bad" });
    expect((await p.call(ApiPaths.photoUpload, { data: "A".repeat(LIMITS.max_kb * 2000) })).status).toBe(400);
    expect((await p.call(ApiPaths.photoUpload, {})).status).toBe(400);
    expect((await p.call(ApiPaths.photoUpload, { data: b64(webp(10, 10)), extra: 1 })).status).toBe(400);
    expect((await p.save()).photos ?? []).toEqual([]);
  });

  it("без токена загрузка не проходит", async () => {
    const s = testServer();
    const anon = s.device();
    expect((await anon.call(ApiPaths.photoUpload, { data: b64(webp(10, 10)) })).status).toBe(401);
  });

  it("больше предела не принимается (photo_limit), после удаления снова можно", async () => {
    const s = testServer();
    const p = await owner(s);
    for (let i = 0; i < LIMITS.max; i++) expect((await upload(p, webp(100, 100))).status).toBe(200);
    const over = await upload(p, webp(100, 100));
    expect(over.status).toBe(409);
    expect(err(over)).toBe("photo_limit");
    expect((await p.save()).photos).toHaveLength(LIMITS.max);

    const del = await p.call<StateResponse>(ApiPaths.photoDelete, { id: "p3" });
    expect(del.json.save.photos).toHaveLength(LIMITS.max - 1);
    const again = await upload(p, webp(100, 100));
    expect(again.status).toBe(200);
    expect(again.json.id).toBe(`p${LIMITS.max + 1}`);
  });

  it("удаление чистит альбом, рамки и файл; повтор безвреден; чужой id не трогает", async () => {
    const s = testServer();
    const p = await owner(s);
    const other = await owner(s, "Другой");
    await upload(p, webp(100, 100));
    await upload(p, webp(200, 100));
    await upload(other, webp(300, 100));
    const uid = await frameWith(p, "p1");
    expect((await p.save()).home.layouts[START_HOME_ID]!.items.find((i) => i.uid === uid)?.photo).toBe("p1");

    const del = await p.call<StateResponse>(ApiPaths.photoDelete, { id: "p1" });
    expect(del.status).toBe(200);
    expect(del.json.save.photos).toEqual(["p2"]);
    expect(del.json.save.home.layouts[START_HOME_ID]!.items.find((i) => i.uid === uid)?.photo).toBeUndefined();
    expect((await fetchPhoto(s, p, p.uuid, "p1")).status).toBe(404);
    expect((await fetchPhoto(s, p, p.uuid, "p2")).status).toBe(200);
    expect((await fetchPhoto(s, other, other.uuid, "p1")).status).toBe(200);

    expect((await p.call(ApiPaths.photoDelete, { id: "p1" })).status).toBe(200);
    expect((await p.call(ApiPaths.photoDelete, { id: "../x" })).status).toBe(400);
    expect((await p.call(ApiPaths.photoDelete, {})).status).toBe(400);
    expect((await other.save()).photos).toEqual(["p1"]);
  });

  it("«Начать заново» убирает снимки и их файлы", async () => {
    const s = testServer();
    const p = await owner(s);
    await upload(p, webp(100, 100));
    const r = await p.call<StateResponse>(ApiPaths.reset, {});
    expect(r.json.save.photos ?? []).toEqual([]);
    expect((await fetchPhoto(s, p, p.uuid, "p1")).status).toBe(404);
  });

  it("в рамку встаёт только свой снимок", async () => {
    const s = testServer();
    const p = await owner(s);
    const other = await owner(s, "Другой");
    await upload(other, webp(100, 100));
    const r = await p.call<StateResponse>(ApiPaths.homeArrange, {
      ops: [{ op: "place", itemId: FRAME, target: { mode: "hang", on: { kind: "wall" }, x: 30, y: 30, angle: 0, flip: false } }, { op: "photo", uid: "d1", photo: "p1" }],
    });
    expect(r.status).toBe(400);
  });
});

describe("доступ к картинке", () => {
  async function scene() {
    const s = testServer();
    const host = await owner(s, "Боря");
    const friend = await owner(s, "Анна");
    const stranger = await owner(s, "Вера");
    await friend.call(ApiPaths.friendRequest, { code: host.code });
    await host.call(ApiPaths.friendAccept, { uuid: friend.uuid });
    await upload(host, webp(720, 540));
    await upload(host, webp(720, 540));
    await frameWith(host, "p1");
    return { s, host, friend, stranger };
  }

  it("друг видит снимок в рамке, но не остальной альбом; чужой при «друзьях» не видит ничего", async () => {
    const { s, host, friend, stranger } = await scene();
    expect((await fetchPhoto(s, friend, host.uuid, "p1")).status).toBe(200);
    expect(await fetchPhoto(s, friend, host.uuid, "p2")).toMatchObject({ status: 404 });
    const closed = await get(stranger, host.uuid, "p1");
    expect(closed.status).toBe(403);
    expect(closed.json).toEqual({ error: "visit_closed" });
  });

  it("приватность «все» открывает снимок в рамке чужому, «никто» закрывает даже друга", async () => {
    const { s, host, friend, stranger } = await scene();
    await host.call(ApiPaths.homePrivacy, { privacy: "everyone" });
    expect((await fetchPhoto(s, stranger, host.uuid, "p1")).status).toBe(200);
    await host.call(ApiPaths.homePrivacy, { privacy: "nobody" });
    expect((await fetchPhoto(s, friend, host.uuid, "p1")).status).toBe(403);
    expect((await fetchPhoto(s, stranger, host.uuid, "p1")).status).toBe(403);
    expect((await fetchPhoto(s, host, host.uuid, "p2")).status).toBe(200);
  });

  it("снимок вынули из рамки: гость его больше не видит; удалили: 404", async () => {
    const { s, host, friend } = await scene();
    const uid = (await host.save()).home.layouts[START_HOME_ID]!.items[0]!.uid;
    await host.call(ApiPaths.homeArrange, { ops: [{ op: "photo", uid, photo: null }] });
    expect((await fetchPhoto(s, friend, host.uuid, "p1")).status).toBe(404);
    await host.call(ApiPaths.homeArrange, { ops: [{ op: "photo", uid, photo: "p1" }] });
    expect((await fetchPhoto(s, friend, host.uuid, "p1")).status).toBe(200);
    await host.call(ApiPaths.photoDelete, { id: "p1" });
    expect((await fetchPhoto(s, friend, host.uuid, "p1")).status).toBe(404);
  });

  it("без токена, с чужой подписью, с плохими id и несуществующим хозяином: отказ", async () => {
    const { s, host } = await scene();
    const anon = s.device();
    expect((await anon.call(photoPath(host.uuid, "p1"))).status).toBe(401);
    const forged = s.device();
    forged.setToken(`${host.id()}.forged`);
    expect((await forged.call(photoPath(host.uuid, "p1"))).status).toBe(401);
    expect((await get(host, host.uuid, "p9")).status).toBe(404);
    expect((await get(host, host.uuid, "..%2Fp1")).status).toBe(404);
    expect((await get(host, "00000000-0000-0000-0000-000000000000", "p1")).status).toBe(404);
  });
});
