"use client";

import { useTranslations } from "next-intl";
import commerce from "../commerce/commerce.module.css";
import { countWriting } from "./writing";

/** Words in English, and characters with and without punctuation in Chinese. */
export function WritingCount({ text }: { text: string }) {
  const t = useTranslations("work");
  const { words, characters, withPunctuation } = countWriting(text);
  return <p className={commerce.note}>{characters > words ? t("characters", { count: characters, all: withPunctuation }) : t("words", { count: words })}</p>;
}
