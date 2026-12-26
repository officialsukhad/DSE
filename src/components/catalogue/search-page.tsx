"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { searchResponseSchema } from "../../contracts/catalogue";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { FormProblem } from "../identity/form-problem";
import styles from "./catalogue.module.css";
import { CourseGrid } from "./course-card";
import { CoursesLoading } from "./courses-loading";
import { usePublicRead, withQuery } from "./public-read";
import { recentSearches } from "./recent";
import { faqAddress, tutorAddress } from "./search-addresses";
import { useAddressText } from "./use-address-text";
import { isWorthSearching, maximumSearchLength } from "./use-typed-search";

/** Everything that matches, a few of each kind. The words stand in the page's address. */
export function SearchPage() {
  const t = useTranslations();
  const locale = useLocale();
  const query = (useSearchParams().get("q") ?? "").trim().slice(0, maximumSearchLength);
  const typed = useAddressText(query, (text) => {
    const address = new URLSearchParams(text && { q: text }).toString();
    history.replaceState(null, "", location.pathname + (address && `?${address}`));
    if (isWorthSearching(text)) recentSearches.add(text);
  });
  const { data, failure, isLoading, retry } = usePublicRead(
    isWorthSearching(query) ? withQuery("/search", { locale, q: query }) : null,
    searchResponseSchema,
  );
  const count = data ? data.courses.length + data.tutors.length + data.articles.length + data.faqs.length : 0;
  const links = (items: readonly { href: string; text: string }[]) => (
    <ul className={styles.links}>
      {items.map(({ href, text }) => (
        <li key={href}>
          <Link href={href}>{text}</Link>
        </li>
      ))}
    </ul>
  );
  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <h1>{query ? t("search.titleFor", { query }) : t("search.title")}</h1>
        <p>{t("search.intro")}</p>
      </div>
      <div role="search" className={styles.searchField}>
        <TextField {...typed.fieldProps} type="search" label={t("search.label")} maxLength={maximumSearchLength} />
      </div>
      <p role="status">{data && (count === 0 ? t("search.none", { query }) : t("search.count", { count }))}</p>
      <FormProblem
        failure={failure}
        waitSeconds={failure?.code === "RATE_LIMITED" ? (failure.retryAfterSeconds ?? 0) : 0}
        action={
          <div>
            <Button variant="outline" onPress={retry}>
              {t("action.tryAgain")}
            </Button>
          </div>
        }
      />
      {isLoading && <CoursesLoading onRetry={retry} />}
      {data && data.courses.length > 0 && (
        <Group title={t("search.courses")}>
          <CourseGrid courses={data.courses} level={3} />
          <p>
            <Link href={withQuery(destinationPath(locale, "public", "courses") as `/${string}`, { q: query })}>
              {t("search.allCourses")}
            </Link>
          </p>
        </Group>
      )}
      {data && data.tutors.length > 0 && (
        <Group title={t("search.tutors")}>
          {links(data.tutors.map(({ slug, name }) => ({ href: tutorAddress(locale, slug), text: name })))}
        </Group>
      )}
      {data && data.articles.length > 0 && (
        <Group title={t("search.articles")}>
          {links(
            data.articles.map(({ slug, title }) => ({
              href: linkedPagePath(locale, "article", { articleSlug: slug }),
              text: title,
            })),
          )}
        </Group>
      )}
      {data && data.faqs.length > 0 && (
        <Group title={t("search.faqs")}>
          {links(data.faqs.map(({ id, question }) => ({ href: faqAddress(locale, id), text: question })))}
        </Group>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.group}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
