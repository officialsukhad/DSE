import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function whereItSends(endpoint: string): Promise<string[]> {
  vi.stubEnv("FILES_ENDPOINT", endpoint);
  vi.resetModules();
  const { securityHeaders } = await import("../../security-headers");
  return securityHeaders["Content-Security-Policy"].match(/connect-src ([^;]*)/)![1]!.split(" ");
}

it("lets a browser send files to our own storage and to no other", async () => {
  const without = await whereItSends("");
  expect(await whereItSends("https://storage.example.invalid/some/path")).toEqual(expect.arrayContaining([...without, "https://storage.example.invalid"]));
  expect(without).toEqual(["'self'", "https://video.bunnycdn.com", "https://uploads.example.invalid"]);
});
