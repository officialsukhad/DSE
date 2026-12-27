"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { z } from "zod";
import { legalPageKeys, type PageKey } from "../../contracts/publishing";
import { articleSchema, publicPageSchema, type Article, type PublicPage } from "../../contracts/site-content";
import { Artwork } from "../catalogue/artwork";
import { shownDay } from "../catalogue/format";
import { usePublicRead, withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { Loading, Skeleton } from "../states/loading";
import { StateMessage } from "../states/state-message";
import { isAcceptedByAll } from "./accepted-pages";
import { PolicyChanges } from "./policy-changes";
import styles from "./site.module.css";
import { TextBlocks } from "./text-blocks";

type ReadingProps<T> = {
  path: `/${string}`;
  reply: z.ZodType<T>;
  /** What the server read for this page. Without it the browser asks. */
  initial: T | null;
  children: (found: T) => ReactNode;
};

function Reading<T>({ path, reply, initial, children }: ReadingProps<T>) {
  const t = useTranslations();
  const { data, failure, isLoading, retry } = usePublicRead(path, reply, initial);
  const again = (
    <Button variant="outline" onPress={retry}>
      {t("action.tryAgain")}
    </Button>
  );
  return (
    <Loading
      isLoading={isLoading}
      label={t("a11y.loadingContent")}
      placeholder={<Skeleton height="24rem" />}
      slow={
        <>
          {t("state.slow")}
          {again}
        </>
      }
    >
      {data
        ? children(data)
        : failure && (
            <StateMessage
              kind={failure.code === "NOT_FOUND" ? "unavailable" : "error"}
              isPage
              {...failureWording(t, failure)}
              actions={failure.code === "NOT_FOUND" ? undefined : again}
            />
          )}
    </Loading>
  );
}

/** About, Contact or a policy, as staff wrote it. */
export function InformationPage({ pageKey, initial }: { pageKey: PageKey; initial: PublicPage | null }) {
  const locale = useLocale();
  return (
    <Reading path={withQuery(`/pages/${pageKey}`, { locale })} reply={publicPageSchema} initial={initial}>
      {({ version, ...page }) => (
        <>
          {legalPageKeys.some((key) => key === pageKey) && <PolicyChanges only={pageKey} />}
          {/* The number that sign-up and sign-in name. */}
          <InformationContent page={page} {...(isAcceptedByAll(pageKey) && { version })} />
        </>
      )}
    </Reading>
  );
}

type InformationContentProps = {
  page: Pick<PublicPage, "title" | "summary" | "body" | "updatedAt">;
  version?: number;
};

/** Staff see the same in a preview. */
export function InformationContent({ page, version }: InformationContentProps) {
  const t = useTranslations("site");
  const locale = useLocale();
  const date = shownDay(locale, page.updatedAt);
  return (
    <article className={styles.page}>
      <div className={styles.heading}>
        <h1>{page.title}</h1>
        <p>{page.summary}</p>
      </div>
      <TextBlocks blocks={page.body} level={2} />
      <p className={styles.note}>{version ? t("updatedVersion", { version: String(version), date }) : t("updated", { date })}</p>
    </article>
  );
}

export function ArticlePage({ slug, initial }: { slug: string; initial: Article | null }) {
  const locale = useLocale();
  return (
    <Reading path={withQuery(`/articles/${encodeURIComponent(slug)}`, { locale })} reply={articleSchema} initial={initial}>
      {(article) => <ArticleContent article={article} />}
    </Reading>
  );
}

/** Staff see the same in a preview. */
export function ArticleContent({ article }: { article: Omit<Article, "slug" | "updatedAt"> }) {
  const t = useTranslations("site");
  const locale = useLocale();
  return (
    <article className={styles.page}>
      <Artwork name={article.artwork} className={styles.articleHead!} />
      <div className={styles.heading}>
        <h1>{article.title}</h1>
        <p>{article.summary}</p>
        <p className={styles.note}>
          {t("by", { name: article.byline })} · {shownDay(locale, article.publishedAt)}
        </p>
      </div>
      <TextBlocks blocks={article.body} level={2} />
    </article>
  );
}
