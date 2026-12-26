import { useLocale } from "next-intl";
import type { z } from "zod";
import { publicPagesResponseSchema } from "../../contracts/site-content";
import { locales, type Locale } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";
import { createResource, useResource, type Resource } from "../identity/resource";

type PublishedPages = z.infer<typeof publicPagesResponseSchema>;

const resources = Object.fromEntries(
  locales.map((locale) => [locale, createResource(withQuery("/pages", { locale }), publicPagesResponseSchema)]),
) as Record<Locale, Resource<PublishedPages>>;

const none: PublishedPages["items"] = [];

/** Which fixed pages visitors can open. Empty until that is known, so that no link leads nowhere. */
export function usePublishedPages(): PublishedPages["items"] {
  return useResource(resources[useLocale()]).data?.items ?? none;
}
