import { expect, test } from "@playwright/test";
import { locales } from "../src/i18n/locales";

/**
 * What pages themselves tell search engines. The server keeps them away from every page until the launch, with a header
 * that `tests/built/listing.test.ts` checks. After that only these lines count, so a page must not have one by accident.
 */
const listed = ["", "/about", "/contact", "/courses", "/help", "/insights", "/mock-tests", "/notes", "/policies", "/status", "/tutors"];
const chosen = ["/search", "/compare"];
const kept = ["/sign-in", "/register", "/recover", "/cart", "/checkout", "/account", "/student", "/admin", "/certificates/made-up"];

for (const locale of locales) {
  test(`search engines may list the public pages in ${locale}, and nothing private`, async ({ request }) => {
    const lineOf = async (path: string) => {
      const response = await request.get(`/${locale}${path}`);
      expect(response.headers()["x-robots-tag"], path).toBe("noindex, nofollow");
      return /<meta name="robots" content="([^"]*)"/.exec(await response.text())?.[1] ?? null;
    };
    for (const path of listed) expect(await lineOf(path), path).toBeNull();
    for (const path of chosen) expect(await lineOf(path), path).toBe("noindex, follow");
    for (const path of kept) expect(await lineOf(path), path).toBe("noindex, nofollow");
  });
}
