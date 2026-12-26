import "server-only";
import type { CourseDetail } from "../contracts/catalogue";
import type { PageKey } from "../contracts/publishing";
import type { Article, PublicPage } from "../contracts/site-content";
import type { Locale } from "../i18n/locales";

/**
 * What the public pages read while they are built on the server, so that search engines and slow phones get the text
 * and a missing course answers 404. Each gives exactly what its request in docs/contracts/s03-publishing.md gives.
 * On `unavailable` the page asks again from the browser.
 */
export type PublicRead<Found> = { outcome: "found"; data: Found } | { outcome: "missing" } | { outcome: "unavailable" };

/** Until the S03 server is built, nothing can be read. */
const notBuilt = async (): Promise<{ outcome: "unavailable" }> => ({ outcome: "unavailable" });

export const readCourse: (slug: string, locale: Locale) => Promise<PublicRead<CourseDetail>> = notBuilt;
export const readArticle: (slug: string, locale: Locale) => Promise<PublicRead<Article>> = notBuilt;
export const readPage: (key: PageKey, locale: Locale) => Promise<PublicRead<PublicPage>> = notBuilt;
