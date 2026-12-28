import { afterAll, beforeAll, expect, it } from "vitest";
import { startSite, type Site } from "./site";

let site: Site;
beforeAll(async () => {
  site = await startSite(3111, { DATABASE_URL: "", AUTH_DATABASE_URL: "", PAYMENTS_DATABASE_URL: "", JOBS_DATABASE_URL: "" }, { waitFor: "/en" });
});
afterAll(() => site?.stop());

it.each([["a page built in advance", "/en"], ["a page made for each visit", "/zh-HK/courses"], ["a missing page", "/en/nothing-here"], ["a redirect", "/"], ["a reply of the API", "/api/v1/health"], ["a file", "/logo.png"]])(
  "tells the browser what to refuse, on %s", async (_, path) => {
    const { headers } = await fetch(`${site.address}${path}`, { redirect: "manual" });
    const policy = headers.get("Content-Security-Policy") ?? "";
    for (const rule of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'self'"]) expect(policy).toContain(rule);
    // Only `next dev` may turn text into scripts. Nothing may come from any site at all.
    expect(policy).not.toMatch(/'unsafe-eval'|ws:|(^|\s)(\*|https?:)(\s|;|$)/);
    expect(Object.fromEntries(["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Strict-Transport-Security", "Cross-Origin-Opener-Policy"].map((name) => [name, headers.get(name)]))).toEqual({
      "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin", "Strict-Transport-Security": "max-age=31536000", "Cross-Origin-Opener-Policy": "same-origin",
    });
    expect(headers.get("Permissions-Policy")).toContain("camera=()");
    expect([headers.get("X-Powered-By"), headers.get("Access-Control-Allow-Origin")]).toEqual([null, null]);
  },
);
