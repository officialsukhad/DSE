import "server-only";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { cache } from "react";
import type { PageKey } from "../../../contracts/publishing";
import type { Locale } from "../../../i18n/locales";
import { readPage } from "../../../server/public-reads";

/** The page and its title need the same text, so it is read once for each request. */
export const readInformation = cache((key: PageKey, locale: Locale) => readPage(key, locale));

export async function informationMetadata(key: PageKey, locale: Locale): Promise<Metadata> {
  const page = await readInformation(key, locale);
  if (page.outcome === "found") return { title: page.data.title, description: page.data.summary };
  const t = await getTranslations({ locale });
  return { title: page.outcome === "missing" ? t("error.notFound.title") : t("brand.name") };
}
