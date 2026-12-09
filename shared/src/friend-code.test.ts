import { describe, expect, it } from "vitest";
import { FRIEND_CODE_ALPHABET, FRIEND_CODE_LENGTH, formatFriendCode, friendCodeFromBytes, normalizeFriendCode } from "./friend-code";

describe("дружеский код", () => {
  it("в алфавите нет похожих символов", () => {
    for (const c of "01OIL") expect(FRIEND_CODE_ALPHABET).not.toContain(c);
    expect(new Set(FRIEND_CODE_ALPHABET).size).toBe(FRIEND_CODE_ALPHABET.length);
  });

  it("код из байт: нужной длины, только из алфавита, байты с перекосом пропускаются", () => {
    const code = friendCodeFromBytes(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]));
    expect(code).toBe(FRIEND_CODE_ALPHABET.slice(0, 8));
    expect(friendCodeFromBytes(new Uint8Array([255, 0, 1, 2, 3, 4, 5, 6, 7]))).toBe(code);
    expect(friendCodeFromBytes(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(code).toHaveLength(FRIEND_CODE_LENGTH);
  });

  it("ввод игрока: регистр, пробелы и дефис не важны, чужие символы отклоняются", () => {
    expect(normalizeFriendCode(" abcd-efgh ")).toBe("ABCDEFGH");
    expect(normalizeFriendCode("ABCD EFGH")).toBe("ABCDEFGH");
    expect(normalizeFriendCode("ABCD-EFG0")).toBeNull();
    expect(normalizeFriendCode("ABCDEFG")).toBeNull();
    expect(normalizeFriendCode("")).toBeNull();
  });

  it("показ: две половинки через дефис", () => {
    expect(formatFriendCode("ABCDEFGH")).toBe("ABCD-EFGH");
  });
});
