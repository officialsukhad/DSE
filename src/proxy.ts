import type { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";
import { mayBeListed } from "./server/launch/listing";

const addLanguage = createMiddleware(routing);

/**
 * Adds the language to an address that has none, and remembers the one in use. It runs for every page, also one that was built
 * in advance, so it is also where search engines hear that they may list the site. Private pages have a line of their own that
 * still keeps them out.
 */
export default async function proxy(request: NextRequest) {
  // Any kind of Chinese gets our Chinese. By itself, next-intl gives "zh" and "zh-CN" English.
  const languages = request.headers.get("accept-language");
  if (languages) request.headers.set("accept-language", languages.replace(/\bzh\b[-\w]*/gi, "zh-HK"));
  const response = addLanguage(request);
  if (await mayBeListed()) response.headers.set("X-Robots-Tag", "all");
  return response;
}

export const config = {
  // Pages only: not the API, Next.js's own files, or files with an extension.
  matcher: "/((?!api/|_next/|.*\\..*).*)",
};
