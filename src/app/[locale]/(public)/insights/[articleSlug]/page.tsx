import type { Metadata } from "next";
import type { Locale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArticlePage } from "../../../../../components/site/reading-page";
import { slugSchema } from "../../../../../contracts/catalogue";
import { readArticle } from "../../../../../server/public-reads";

type Props = { params: Promise<{ locale: Locale; articleSlug: string }> };

/** The page and its title need the same article, so it is read once for each request. */
const read = cache(async (slug: string, locale: Locale) => {
  if (!slugSchema.safeParse(slug).success) return { outcome: "missing" } as const;
  return readArticle(slug, locale);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, articleSlug } = await params;
  const article = await read(articleSlug, locale);
  if (article.outcome === "found") return { title: article.data.title, description: article.data.summary };
  const t = await getTranslations({ locale });
  return { title: t(article.outcome === "missing" ? "error.notFound.title" : "site.articles") };
}

export default async function Page({ params }: Props) {
  const { locale, articleSlug } = await params;
  setRequestLocale(locale);
  const article = await read(articleSlug, locale);
  if (article.outcome === "missing") notFound();
  return <ArticlePage key={articleSlug} slug={articleSlug} initial={article.outcome === "found" ? article.data : null} />;
}
