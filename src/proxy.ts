import type { NextRequest } from "next/server";
import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

const addLanguage = createMiddleware(routing);

/** Adds the language to an address that has none, and remembers the one in use. */
export default function proxy(request: NextRequest) {
  // Any kind of Chinese gets our Chinese. By itself, next-intl gives "zh" and "zh-CN" English.
  const languages = request.headers.get("accept-language");
  if (languages) request.headers.set("accept-language", languages.replace(/\bzh\b[-\w]*/gi, "zh-HK"));
  return addLanguage(request);
}

export const config = {
  // Pages only: not the API, Next.js's own files, or files with an extension.
  matcher: "/((?!api/|_next/|.*\\..*).*)",
};
