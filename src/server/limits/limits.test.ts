import { describe, expect, it } from "vitest";
import { networkOf } from "./network";

const from = (address: string) => networkOf(new Headers({ "CF-Connecting-IP": address }));

describe("the visitor's network", () => {
  it("is Cloudflare's address, never one the visitor can send", () => {
    expect(networkOf(new Headers({ "CF-Connecting-IP": "192.0.2.1", "X-Forwarded-For": "198.51.100.1" }))).toBe("192.0.2.1");
    expect(networkOf(new Headers({ "X-Forwarded-For": "198.51.100.1", "X-Real-IP": "198.51.100.1" }))).toBe("unknown");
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
});
