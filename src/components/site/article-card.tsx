"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { linkedPagePath } from "../../contracts/routes";
import type { ArticleSummary } from "../../contracts/site-content";
import { Artwork } from "../catalogue/artwork";
import { shownDay } from "../catalogue/format";
import styles from "./site.module.css";

export function ArticleCard({ article, level }: { article: ArticleSummary; level: 2 | 3 }) {
  const t = useTranslations("site");
  const locale = useLocale();
  const Heading = `h${level}` as const;
  const { slug, title, summary, byline, artwork, publishedAt } = article;
  return (
    <article className={styles.article}>
      <Artwork name={artwork} className={styles.articleArt!} />
      <div className={styles.articleText}>
        <Heading>
          <Link href={linkedPagePath(locale, "article", { articleSlug: slug })}>{title}</Link>
        </Heading>
        <p>{summary}</p>
        <p className={styles.note}>
          {t("by", { name: byline })} · {shownDay(locale, publishedAt)}
        </p>
      </div>
    </article>
  );
}
