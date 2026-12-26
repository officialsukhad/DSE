"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { destinationPath } from "../../contracts/routes";
import type { Tutor } from "../../contracts/site-content";
import { shownList } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import styles from "./site.module.css";
import { TextBlocks } from "./text-blocks";

type TutorCardProps = { tutor: Tutor; level: 2 | 3; isFull?: boolean };

/** `isFull` adds the whole profile. */
export function TutorCard({ tutor, level, isFull = false }: TutorCardProps) {
  const t = useTranslations("site");
  const locale = useLocale();
  const Heading = `h${level}` as const;
  const { slug, name, headline, bio, subjects } = tutor;
  return (
    <article id={isFull ? slug : undefined} tabIndex={isFull ? -1 : undefined} className={styles.card}>
      <Heading>{name}</Heading>
      <p>{headline}</p>
      {subjects.length > 0 && <p className={styles.note}>{shownList(locale, subjects.map((subject) => subject.name))}</p>}
      {isFull && <TextBlocks blocks={bio} level={3} />}
      <p>
        <Link href={withQuery(destinationPath(locale, "public", "courses") as `/${string}`, { tutor: slug })}>
          {t("coursesBy", { name })}
        </Link>
      </p>
    </article>
  );
}
