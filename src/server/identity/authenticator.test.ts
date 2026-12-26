import { randomUUID } from "node:crypto";
import { Secret } from "otpauth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptKey, encryptKey, hashBackupCode, newBackupCodes, newKey, timeSlotOf } from "./authenticator";

const person = randomUUID();
/** The key of RFC 6238's examples. */
const exampleKey = Secret.fromUTF8("12345678901234567890").base32;

beforeEach(() => {
  vi.stubEnv("APP_ENV", "test");
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
  vi.stubEnv("SECOND_STEP_SECRET", "made-up-second-step-secret-for-tests");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("an authenticator code", () => {
  // The last six digits of the RFC's eight.
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [2000000000, "279037"],
  ])("matches RFC 6238 at second %i", (seconds, code) => {
    vi.useFakeTimers({ now: seconds * 1000 });
    expect(timeSlotOf(code, exampleKey)).toBe(Math.floor(seconds / 30));
  });

  it("counts as the slot it was made in, when the clock is one slot out", () => {
    for (const [seconds, slot] of [[1111111109 - 30, 37037036], [1111111109 + 30, 37037036], [1111111109 + 60, null], [1111111109 - 60, null]] as const) {
      vi.useFakeTimers({ now: seconds * 1000 });
      expect(timeSlotOf("081804", exampleKey)).toBe(slot);
    }
  });
});

describe("a stored key", () => {
  it("opens only for its own person, with the same secret, unchanged", () => {
    const key = newKey();
    const stored = encryptKey(key, person);
    expect(key).toMatch(/^[A-Z2-7]{32}$/);
    expect(stored).not.toContain(key);
    expect(encryptKey(key, person)).not.toBe(stored);
    expect(decryptKey(stored, person)).toBe(key);
    expect(() => decryptKey(stored, randomUUID())).toThrow();
    const changed = Buffer.from(stored, "base64");
    changed[changed.length - 1]! ^= 1;
    expect(() => decryptKey(changed.toString("base64"), person)).toThrow();
    vi.stubEnv("SECOND_STEP_SECRET", "another-made-up-second-step-secret-here");
    expect(() => decryptKey(stored, person)).toThrow();
  });
});

describe("backup codes", () => {
  it("are all different, and easy to read", () => {
    const codes = newBackupCodes();
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  });

  it("may be typed in small letters, without the dash or with a misread letter", () => {
    const stored = hashBackupCode("01ABC-DEF01", person);
    for (const typed of ["01abcdef01", "OIabc def0l", " 01ABC - DEF01 "]) expect(hashBackupCode(typed, person)).toBe(stored);
    expect(hashBackupCode("01ABC-DEF02", person)).not.toBe(stored);
    expect(hashBackupCode("01ABC-DEF01", randomUUID())).not.toBe(stored);
  });
});
