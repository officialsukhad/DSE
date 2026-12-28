"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { faqTopics, legalPageKeys } from "../../contracts/publishing";
import { linkedPagePath } from "../../contracts/routes";
import { articlesResponseSchema, faqsResponseSchema, publicPagesResponseSchema, tutorsResponseSchema } from "../../contracts/site-content";
import { usePublicList, usePublicRead, withQuery } from "../catalogue/public-read";
import { ArticleCard } from "./article-card";
import { FaqItem } from "./faq-item";
import { PublicListPage } from "./public-list";
import { PolicyChanges } from "./policy-changes";
import styles from "./site.module.css";
import { TutorCard } from "./tutor-card";

export function TutorsPage() {
  const t = useTranslations("site");
  const locale = useLocale();
  // Search links to a place in this list, so it asks for as many as it may.
  const list = usePublicList(withQuery("/tutors", { locale, limit: "100" }), tutorsResponseSchema);
  return (
    <PublicListPage title={t("tutors")} intro={t("tutorsIntro")} emptyTitle={t("noTutors")} list={list}>
      {(tutors) => (
        <div className={styles.wide}>
          {tutors.map((tutor) => (
            <TutorCard key={tutor.slug} tutor={tutor} level={2} isFull />
          ))}
        </div>
      )}
    </PublicListPage>
  );
}

export function InsightsPage() {
  const t = useTranslations("site");
  const locale = useLocale();
  const list = usePublicList(withQuery("/articles", { locale }), articlesResponseSchema);
  return (
    <PublicListPage title={t("articles")} intro={t("insightsIntro")} emptyTitle={t("noArticles")} list={list}>
      {(articles) => (
        <div className={styles.cards}>
          {articles.map((article) => (
            <ArticleCard key={article.slug} article={article} level={2} />
          ))}
        </div>
      )}
    </PublicListPage>
  );
}

export function HelpPage() {
  const t = useTranslations("site");
  const locale = useLocale();
  const list = usePublicList(withQuery("/faqs", { locale, limit: "100" }), faqsResponseSchema);
  const askSupport = (
    <section className={styles.faqs}>
      <h2>{t("askSupport")}</h2>
      <p>{t("askSupportNote")}</p>
      <p>
        <Link href={linkedPagePath(locale, "tickets")}>{t("askSupportLink")}</Link>
      </p>
    </section>
  );
  return (
    <PublicListPage title={t("helpTitle")} intro={t("helpIntro")} emptyTitle={t("noFaqs")} list={list} after={askSupport}>
      {(faqs) => (
        <div className={styles.page}>
          {faqTopics
            .map((topic) => ({ topic, questions: faqs.filter((faq) => faq.topic === topic) }))
            .filter(({ questions }) => questions.length > 0)
            .map(({ topic, questions }) => (
              <section key={topic} className={styles.faqs}>
                <h2>{t(`faqTopic.${topic}`)}</h2>
                {questions.map((faq) => (
                  <FaqItem key={faq.id} faq={faq} hasPlace />
                ))}
              </section>
            ))}
        </div>
      )}
    </PublicListPage>
  );
}

export function PoliciesPage() {
  const t = useTranslations("site");
  const locale = useLocale();
  const read = usePublicRead(withQuery("/pages", { locale }), publicPagesResponseSchema);
  const legal = read.data?.items.filter(({ key }) => legalPageKeys.some((legalKey) => legalKey === key)) ?? null;
  const list = { ...read, previous: null, data: null, items: legal, hasMore: false, isAdding: false, moreFailure: null, showMore: async () => {} };
  return (
    <PublicListPage title={t("policiesTitle")} intro={t("policiesIntro")} emptyTitle={t("noPolicies")} list={list}>
      {(pages) => (
        <>
          <PolicyChanges />
          <ul className={styles.links}>
            {pages.map(({ key, title }) => (
              <li key={key}>
                <Link href={linkedPagePath(locale, "policy", { policy: key })}>{title}</Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </PublicListPage>
  );
}
