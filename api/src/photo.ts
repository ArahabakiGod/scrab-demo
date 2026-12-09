// Photo-mode snapshots: file validation and numbering. Files are checked by header only (size limit, WebP/JPEG signature, dimensions) without decoding the image; the save stores just the id.

export type PhotoType = "webp" | "jpeg";

export interface PhotoInfo {
  type: PhotoType;
  width: number;
  height: number;
}

export const PHOTO_MIME: Record<PhotoType, string> = { webp: "image/webp", jpeg: "image/jpeg" };

const u16le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8);
const u24le = (b: Uint8Array, i: number) => b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

function webpInfo(b: Uint8Array): PhotoInfo | null {
  if (b.length < 30 || ascii(b, 0, 4) !== "RIFF" || ascii(b, 8, 4) !== "WEBP") return null;
  const chunk = ascii(b, 12, 4);
  if (chunk === "VP8 ") {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { type: "webp", width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    if (b[20] !== 0x2f) return null;
    const bits = (b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24)) >>> 0;
    return { type: "webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8X") {
    return { type: "webp", width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  }
  return null;
}

function jpegInfo(b: Uint8Array): PhotoInfo | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    let marker = b[i + 1]!;
    while (marker === 0xff && i + 2 < b.length) marker = b[++i + 1]!;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 9 > b.length) return null;
      return { type: "jpeg", height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! };
    }
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

export function inspectPhoto(bytes: Uint8Array): PhotoInfo | null {
  const info = webpInfo(bytes) ?? jpegInfo(bytes);
  return info && info.width > 0 && info.height > 0 ? info : null;
}

const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

export function decodePhoto(data: string, limits: { width: number; max_kb: number }): { bytes: Uint8Array; info: PhotoInfo } | null {
  const maxBytes = limits.max_kb * 1024;
  if (data.length > Math.ceil((maxBytes * 4) / 3) + 4 || data.length % 4 !== 0 || !BASE64_RE.test(data)) return null;
  const bytes = new Uint8Array(Buffer.from(data, "base64"));
  if (bytes.length === 0 || bytes.length > maxBytes) return null;
  const info = inspectPhoto(bytes);
  if (!info || info.width > limits.width || info.height > limits.width) return null;
  return { bytes, info };
}

export function nextPhotoId(photos: readonly string[]): string {
  let max = 0;
  for (const id of photos) {
    const m = /^p(\d{1,9})$/.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `p${max + 1}`;
}

export const isPhotoId = (id: string): boolean => /^p\d{1,9}$/.test(id);
