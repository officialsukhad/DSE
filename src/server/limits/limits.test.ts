import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { networkOf } from "./network";

const from = (address: string) => networkOf(new Headers({ "Visitor-Address": address }));

beforeAll(() => {
  vi.stubEnv("APP_ENV", "test");
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
  vi.stubEnv("VISITOR_ADDRESS_HEADER", "Visitor-Address");
});
afterAll(() => void vi.unstubAllEnvs());

describe("the visitor's network", () => {
  it("is the address that the hosting gives, never one the visitor can send", () => {
    expect(networkOf(new Headers({ "Visitor-Address": "192.0.2.1", "X-Forwarded-For": "198.51.100.1" }))).toBe("192.0.2.1");
    expect(networkOf(new Headers({ "X-Forwarded-For": "198.51.100.1", "X-Real-IP": "198.51.100.1" }))).toBe("unknown");
    vi.stubEnv("VISITOR_ADDRESS_HEADER", "");
    expect(from("192.0.2.1")).toBe("unknown");
    vi.stubEnv("VISITOR_ADDRESS_HEADER", "Visitor-Address");
  });

  it("is one network for every address of the same home over IPv6", () => {
    const home = "2001:db8:0:1";
    for (const address of ["2001:db8:0:1::1", "2001:0DB8:0000:0001:ffff:ffff:ffff:ffff", "2001:db8:0:1:0:0:0:9"]) {
      expect(from(address)).toBe(home);
    }
    expect(from("2001:db8:0:2::1")).not.toBe(home);
    expect(from("2001:db8::1")).toBe("2001:db8:0:0");
    expect(from("::1")).toBe("0:0:0:0");
    expect(from("fe80::")).toBe("fe80:0:0:0");
  });

  it("stays the same when the hosting writes a port after the address", () => {
    for (const port of ["1", "4653", "46532"]) {
      expect(from(`192.0.2.1:${port}`)).toBe("192.0.2.1");
      expect(from(`[2001:db8:0:1::1]:${port}`)).toBe("2001:db8:0:1");
      expect(from(`2001:db8:0:1::1:${port}`)).toBe("2001:db8:0:1");
      expect(from(`2001:db8:0:1:0:0:0:9:${port}`)).toBe("2001:db8:0:1");
    }
    expect(from("[2001:db8:0:1::1]")).toBe("2001:db8:0:1");
    expect(from("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(from("[::ffff:192.0.2.1]:46532")).toBe("192.0.2.1");
  });

  it("is one count for everything that is no address, and the log says so without the value", () => {
    const said = vi.spyOn(console, "warn").mockReturnValue();
    // It says so again after a while. Another test here may have made it speak just now.
    vi.useFakeTimers({ now: Date.now() + 60 * 60 * 1000 });
    for (const value of ["", "made-up", "192.0.2.1, 198.51.100.1", "192.0.2.256", "192.0.2.1:port", "192.0.2.1:123456", "[192.0.2.1", "2001:db8:::x", "https://192.0.2.1"]) {
      expect(from(value), value).toBe("unknown");
    }
    expect(networkOf(new Headers())).toBe("unknown");
    expect(said.mock.calls).toHaveLength(1);
    expect(said.mock.calls[0]![0]).toContain("limits.noVisitorAddress");
    expect(said.mock.calls[0]![0]).not.toMatch(/192|made-up/);
    said.mockRestore();
    vi.useRealTimers();
  });
});
