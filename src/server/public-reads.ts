import "server-only";
import { connection } from "next/server";
import { slugSchema, type CourseDetail } from "../contracts/catalogue";
import type { PageKey } from "../contracts/publishing";
import type { Article, PublicPage } from "../contracts/site-content";
import type { Locale } from "../i18n/locales";
import { readCourse as course } from "./catalogue/courses";
import { readArticle as article, readPage as page } from "./catalogue/site-content";
import { ApiError } from "./http/api-error";
import { log } from "./log";

/**
 * What the public pages read while they are built on the server, so that search engines and slow phones get the text
 * and a missing course answers 404. Each gives exactly what its request in docs/contracts/s03-publishing.md gives.
 * On `unavailable` the page asks again from the browser.
 *
 * Each waits for `connection()` first, so that Next.js builds the page for every request. A kept page would still show
 * a course that has been withdrawn.
 */
export type PublicRead<Found> = { outcome: "found"; data: Found } | { outcome: "missing" } | { outcome: "unavailable" };

/** A wrong address is missing, exactly like a hidden record. */
function publicRead<Address extends string, Found>(
  read: (address: string, locale: Locale) => Promise<Found>,
): (address: Address, locale: Locale) => Promise<PublicRead<Found>> {
  return async (address, locale) => {
    await connection();
    if (!slugSchema.safeParse(address).success) return { outcome: "missing" };
    try {
      return { outcome: "found", data: await read(address, locale) };
    } catch (error) {
      if (error instanceof ApiError && error.code === "NOT_FOUND") return { outcome: "missing" };
      log("error", "page.readFailed", {}, error);
      return { outcome: "unavailable" };
    }
  };
}

export const readCourse: (slug: string, locale: Locale) => Promise<PublicRead<CourseDetail>> = publicRead(course);
export const readArticle: (slug: string, locale: Locale) => Promise<PublicRead<Article>> = publicRead(article);
export const readPage: (key: PageKey, locale: Locale) => Promise<PublicRead<PublicPage>> = publicRead(page);
