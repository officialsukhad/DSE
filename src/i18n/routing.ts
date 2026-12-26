import { defineRouting } from "next-intl/routing";
import { defaultLocale, locales } from "./locales";

/** Remembers the reader's language for a year. */
export const localeCookie = { name: "NEXT_LOCALE", maxAge: 60 * 60 * 24 * 365 } as const;

/** Every address names its language. Without one, the saved choice wins, then the browser's, then English. */
export const routing = defineRouting({ locales, defaultLocale, localePrefix: "always", localeCookie });
