
export const FRIEND_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const FRIEND_CODE_LENGTH = 8;

const VALID = new RegExp(`^[${FRIEND_CODE_ALPHABET}]{${FRIEND_CODE_LENGTH}}$`);

export function friendCodeFromBytes(bytes: Uint8Array): string | null {
  const n = FRIEND_CODE_ALPHABET.length;
  const limit = 256 - (256 % n);
  let code = "";
  for (const b of bytes) {
    if (b >= limit) continue;
    code += FRIEND_CODE_ALPHABET[b % n];
    if (code.length === FRIEND_CODE_LENGTH) return code;
  }
  return null;
}

export function normalizeFriendCode(raw: string): string | null {
  const code = raw.toUpperCase().replace(/[\s-]/g, "");
  return VALID.test(code) ? code : null;
}

export function formatFriendCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return code.length > 4 ? `${code.slice(0, half)}-${code.slice(half)}` : code;
}
