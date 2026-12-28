"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { faqTopics } from "../../contracts/publishing";
import { faqsResponseSchema, type Faq } from "../../contracts/site-content";
import { usePublicList, withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { FaqItem } from "../site/faq-item";
import styles from "./help.module.css";

/** Without spaces and capitals, so that Chinese and English are found the same way. */
const plain = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const wordsOf = ({ question, answer }: Faq) => plain(`${question} ${JSON.stringify(answer)}`);

type ArticlesProps = { topic?: (typeof faqTopics)[number]; hasSearch?: boolean };

/** The published help articles, of one topic or with a search in all of them. */
export function Articles({ topic, hasSearch = false }: ArticlesProps) {
  const t = useTranslations();
  const locale = useLocale();
  const [search, setSearch] = useState("");
  const { items, failure, retry, hasMore, showMore, isAdding } = usePublicList(withQuery("/faqs", { locale, topic, limit: "100" }), faqsResponseSchema);
  if (failure) {
    return (
      <div className={styles.row}>
        <span role="alert">{t("helpChat.articlesFailed")}</span>
        <Button variant="outline" onPress={retry}>
          {t("action.tryAgain")}
        </Button>
      </div>
    );
  }
  if (!items) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
  if (items.length === 0) return <p>{t("helpChat.noArticles")}</p>;
  const words = plain(search);
  const found = words ? items.filter((faq) => wordsOf(faq).includes(words)) : items;
  return (
    <div className={styles.articles}>
      {hasSearch && <TextField type="search" label={t("helpChat.search")} autoComplete="off" maxLength={100} value={search} onChange={setSearch} />}
      {found.map((faq) => (
        <FaqItem key={faq.id} faq={faq} />
      ))}
      <p role="status">{found.length === 0 && t("helpChat.noMatch")}</p>
      {hasMore && (
        <div>
          <Button variant="outline" isBusy={isAdding} onPress={() => void showMore()}>
            {t("helpChat.more")}
          </Button>
        </div>
      )}
    </div>
  );
}
