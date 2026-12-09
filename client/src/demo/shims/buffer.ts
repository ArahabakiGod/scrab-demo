// Demo build only: the real API code (api/src) uses Node's Buffer; the browser gets the npm "buffer" package.
// That package has no "base64url" encoding (Node does, and tokens use it), so it is added here.
import { Buffer } from "buffer";

const toStd = (s: string) => s.replace(/-/g, "+").replace(/_/g, "/");
const toUrl = (s: string) => s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const origFrom = Buffer.from.bind(Buffer) as (...a: unknown[]) => Buffer;
(Buffer as unknown as { from: (...a: unknown[]) => Buffer }).from = (...a: unknown[]) =>
  a[1] === "base64url" && typeof a[0] === "string" ? origFrom(toStd(a[0]), "base64") : origFrom(...a);

const origToString = Buffer.prototype.toString;
Buffer.prototype.toString = function (this: Buffer, enc?: BufferEncoding | "base64url", ...rest: number[]) {
  return enc === "base64url" ? toUrl(origToString.call(this, "base64")) : origToString.call(this, enc as BufferEncoding, ...(rest as [number, number]));
} as typeof Buffer.prototype.toString;

(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;
