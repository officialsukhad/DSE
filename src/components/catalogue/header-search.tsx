"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Input, TextField } from "react-aria-components";
import { searchResponseSchema, type SearchResponse } from "../../contracts/catalogue";
import { linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import { Button } from "../controls/button";
import styles from "./header-search.module.css";
import { usePublicRead, withQuery } from "./public-read";
import { recentSearches, useRecent } from "./recent";
import { faqAddress, tutorAddress } from "./search-addresses";
import { isWorthSearching, maximumSearchLength, useTypedSearch } from "./use-typed-search";

const panelId = "header-search-results";

/** U08. The icon opens a field over the header, which keeps its height. What was typed stays when it is closed. */
export function HeaderSearch() {
  const t = useTranslations("search");
  const locale = useLocale();
  const router = useRouter();
  const recent = useRecent(recentSearches);
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const typed = useTypedSearch("", setQuery);
  const root = useRef<HTMLDivElement>(null);

  const { data, failure, isLoading } = usePublicRead(
    isOpen && isWorthSearching(query) ? withQuery("/search", { locale, q: query }) : null,
    searchResponseSchema,
  );

  // Leaving it by pointer or keyboard closes it, and leaves the focus where the person put it.
  useEffect(() => {
    if (!isOpen) return;
    const leave = ({ target }: Event) => {
      if (target instanceof Node && target.isConnected && !root.current?.contains(target)) setIsOpen(false);
    };
    document.addEventListener("pointerdown", leave);
    document.addEventListener("focusin", leave);
    return () => {
      document.removeEventListener("pointerdown", leave);
      document.removeEventListener("focusin", leave);
    };
  }, [isOpen]);

  const wasOpen = useRef(false);
  const mustReturnFocus = useRef(false);
  useEffect(() => {
    if (isOpen) root.current?.querySelector("input")?.focus();
    else if (wasOpen.current && mustReturnFocus.current) root.current?.querySelector("button")?.focus();
    wasOpen.current = isOpen;
    mustReturnFocus.current = false;
  }, [isOpen]);

  const close = () => {
    mustReturnFocus.current = true;
    setIsOpen(false);
  };
  const keep = () => {
    if (typed.value.trim()) recentSearches.add(typed.value.trim());
  };
  const opened = () => {
    keep();
    setIsOpen(false);
  };
  const allResults = withQuery(linkedPagePath(locale, "search") as `/${string}`, { q: typed.value.trim() });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typed.isComposing() || !typed.value.trim()) return;
    opened();
    router.push(allResults);
  };

  const count = data ? data.courses.length + data.tutors.length + data.articles.length + data.faqs.length : 0;
  return (
    <div
      ref={root}
      className={styles.search}
      onKeyDown={(event) => {
        // While composing, Escape belongs to the input method.
        if (event.key === "Escape" && isOpen && !event.nativeEvent.isComposing) close();
      }}
    >
      <Button aria-label={t("open")} aria-expanded={isOpen} aria-controls={isOpen ? panelId : undefined} onPress={() => setIsOpen(true)}>
        <svg aria-hidden="true" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.5 15.5 5 5" />
        </svg>
      </Button>
      {isOpen && (
        <div id={panelId} className={styles.open}>
          <form role="search" onSubmit={submit} className={styles.form}>
            <TextField {...typed.fieldProps} aria-label={t("label")} className={styles.field!} maxLength={maximumSearchLength} type="search">
              <Input placeholder={t("label")} className={styles.input!} enterKeyHint="search" autoComplete="off" />
            </TextField>
            <Button aria-label={t("close")} onPress={close}>
              <svg aria-hidden="true" width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
                <path d="M5 5l14 14M19 5 5 19" />
              </svg>
            </Button>
          </form>
          <div className={styles.panel} aria-busy={isLoading}>
            <p role="status" className={data || failure ? styles.status : styles.quiet}>
              {failure && t(failure.code === "RATE_LIMITED" ? "tooMany" : "failed")}
              {data && (count === 0 ? t("none", { query }) : t("count", { count }))}
            </p>
            {data && count > 0 && (
              <>
                <Results results={data} locale={locale} onOpen={opened} />
                <Link href={allResults} onClick={opened} className={styles.all}>
                  {t("submit")}
                </Link>
              </>
            )}
            {!query && recent.length > 0 && (
              <Group title={t("recent")}>
                {recent.map((text) => (
                  <li key={text}>
                    <Button
                      onPress={() => {
                        root.current?.querySelector("input")?.focus();
                        typed.searchNow(text);
                      }}
                    >
                      {text}
                    </Button>
                  </li>
                ))}
                <li>
                  <Button
                    onPress={() => {
                      root.current?.querySelector("input")?.focus();
                      recentSearches.clear();
                    }}
                  >
                    {t("clearRecent")}
                  </Button>
                </li>
              </Group>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Results({ results, locale, onOpen }: { results: SearchResponse; locale: Locale; onOpen: () => void }) {
  const t = useTranslations("search");
  const { courses, tutors, articles, faqs } = results;
  const groups = [
    {
      title: t("courses"),
      links: courses.map(({ slug, title }) => ({ text: title, href: linkedPagePath(locale, "courseDetails", { courseSlug: slug }) })),
    },
    { title: t("tutors"), links: tutors.map(({ slug, name }) => ({ text: name, href: tutorAddress(locale, slug) })) },
    {
      title: t("articles"),
      links: articles.map(({ slug, title }) => ({ text: title, href: linkedPagePath(locale, "article", { articleSlug: slug }) })),
    },
    { title: t("faqs"), links: faqs.map(({ id, question }) => ({ text: question, href: faqAddress(locale, id) })) },
  ];
  return groups.map(
    ({ title, links }) =>
      links.length > 0 && (
        <Group key={title} title={title}>
          {links.map(({ text, href }) => (
            <li key={href}>
              <Link href={href} onClick={onOpen} className={styles.result}>
                {text}
              </Link>
            </li>
          ))}
        </Group>
      ),
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.group}>
      <h2>{title}</h2>
      <ul>{children}</ul>
    </section>
  );
}
