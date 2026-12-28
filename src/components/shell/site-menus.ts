import { useLocale } from "next-intl";
import { siteMenusSchema, type SiteMenus } from "../../contracts/operations";
import { destinationPath, linkedPagePath, type Destination } from "../../contracts/routes";
import { locales, type Locale } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";
import { createResource, useResource, type Resource } from "../identity/resource";

const resources = Object.fromEntries(
  locales.map((locale) => [locale, createResource(withQuery("/site-menus", { locale }), siteMenusSchema)]),
) as Record<Locale, Resource<SiteMenus>>;

/** The public links that staff chose. Null while they are not known, and then the usual ones show. */
export const useSiteMenus = (): SiteMenus | null => useResource(resources[useLocale()]).data;

type Entry = SiteMenus["header"][number];
/** The names of the pages. An article has its own title. */
export type LinkLabels = Record<Extract<Entry, { kind: "page" }>["key"], string>;

export const hrefOfEntry = (locale: Locale, entry: Entry) =>
  entry.kind === "article"
    ? linkedPagePath(locale, "article", { articleSlug: entry.slug })
    : entry.key === "help"
      ? linkedPagePath(locale, "help")
      : destinationPath(locale, "public", entry.key);

/** Which small picture stands beside it in the menu on a phone. */
export const iconOfEntry = (entry: Entry): Destination => (entry.kind === "article" ? "insights" : entry.key === "help" ? "helpCentre" : entry.key);
