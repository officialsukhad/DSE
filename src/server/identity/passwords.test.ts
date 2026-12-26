import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword, hasLeaked, isPredictable, usesCurrentSettings, verifyPassword } from "./passwords";

describe("passwords", () => {
  it("are hashed with Argon2id, differently each time", async () => {
    const [one, two] = await Promise.all([hashPassword("made-up password 1"), hashPassword("made-up password 1")]);
    expect(one).toMatch(/^\$argon2id\$/);
    expect(one).not.toBe(two);
    expect(usesCurrentSettings(one)).toBe(true);
    expect(await verifyPassword(one, "made-up password 1")).toBe(true);
    expect(await verifyPassword(one, "made-up password 2")).toBe(false);
  });

  it("can be checked against a hash from the native Argon2 package", async () => {
    const native = "$argon2id$v=19$m=19456,t=2,p=1$U24S8EUswsSXQou97vnBIg$NpacqNPO2feByf5jewSR3/wC0ucKoxyHI6e25at91mA";
    expect(await verifyPassword(native, "made-up password 1")).toBe(true);
    expect(await verifyPassword(native, "made-up password 2")).toBe(false);
  });

  it("refuses a stored value that is not an Argon2id hash", async () => {
    await expect(verifyPassword("$2b$12$made-up", "made-up password 1")).rejects.toThrow("cannot be read");
  });

  it("match however a device writes an accent", async () => {
    expect(await verifyPassword(await hashPassword("caf\u00E9 made-up password"), "cafe\u0301 made-up password")).toBe(true);
  });

  it.each([
    "passwordpassword",
    "aaaaaaaaaaaaaaaa",
    "123456789012345",
    "qwertyuiopasdfgh",
    "Correct Horse Battery Staple",
    "ThisIsAPassword1",
    "...............",
    "Person@example.invalid",
  ])("refuses the obvious choice %s", (password) => {
    expect(isPredictable(password, "person@example.invalid")).toBe(true);
  });

  it.each(["made-up test password 7", "我最喜歡的一本書是在圖書館找到的", "violet tram umbrella 42"])("allows %s", (password) => {
    expect(isPredictable(password, "person@example.invalid")).toBe(false);
  });
});

describe("the leak check", () => {
  const password = "a leaked made-up password";
  const digest = createHash("sha1").update(password).digest("hex").toUpperCase();
  const answer = vi.fn<typeof fetch>();
  beforeEach(() => {
    vi.stubGlobal("fetch", answer);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    answer.mockReset();
  });

  it("sends five characters of a hash and nothing else about the password", async () => {
    answer.mockResolvedValue(new Response(`${"0".repeat(35)}:3\r\n${digest.slice(5)}:12`));
    expect(await hasLeaked(password)).toBe(true);
    expect(answer.mock.calls[0]![0]).toBe(`https://api.pwnedpasswords.com/range/${digest.slice(0, 5)}`);
    expect(JSON.stringify(answer.mock.calls)).not.toContain(digest.slice(5));
  });

  it("ignores padding and other passwords", async () => {
    answer.mockResolvedValue(new Response(`${digest.slice(5)}:0\r\n${"A".repeat(35)}:9`));
    expect(await hasLeaked(password)).toBe(false);
  });

  it.each([
    ["does not answer", () => Promise.reject(new DOMException("too slow", "TimeoutError"))],
    ["refuses", () => Promise.resolve(new Response("", { status: 503 }))],
  ])("accepts the password when the service %s", async (_, respond) => {
    answer.mockImplementation(respond);
    expect(await hasLeaked(password)).toBe(false);
    expect(console.warn).toHaveBeenCalledOnce();
  });
});
