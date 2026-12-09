// Demo build only: stand-in for node:fs/promises, node:path, node:url. The demo uses MemoryRepo, so none of this is ever called.
const no = (): never => {
  throw new Error("not available in the browser demo");
};
export const link = no, mkdir = no, readdir = no, readFile = no, rename = no, rm = no, unlink = no, writeFile = no;
export const join = (...parts: string[]): string => parts.join("/");
export const fileURLToPath = no;
export default {};
