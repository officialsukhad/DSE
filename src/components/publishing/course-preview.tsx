"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { courseDetailSchema } from "../../contracts/catalogue";
import { locales, type Locale } from "../../i18n/locales";
import { useOwn } from "../account/use-own";
import { CourseContent } from "../catalogue/course-page";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { Loading, Skeleton } from "../states/loading";
import styles from "./publishing.module.css";

type CoursePreviewProps = { id: string; version: number; startsOpen?: boolean };

/** The course page of the version being written, read from the server as it is saved. */
export function CoursePreview({ id, version, startsOpen = false }: CoursePreviewProps) {
  const t = useTranslations("publishing");
  const [shown, setShown] = useState<Locale | null>(useLocale());
  const [isOpen, setIsOpen] = useState(startsOpen);
  const language = isOpen ? shown : null;
  return (
    <section className={styles.section}>
      <h2>{t("preview")}</h2>
      <p className={styles.note}>{t("previewIntro")}</p>
      <LanguageButtons
        shown={language}
        onShow={(next) => {
          setShown(next);
          setIsOpen(next !== null);
        }}
      />
      {language && <Shown key={`${version} ${language}`} id={id} language={language} />}
    </section>
  );
}

/** Opens a preview in either language, and closes it. */
export function LanguageButtons({ shown, onShow }: { shown: Locale | null; onShow: (language: Locale | null) => void }) {
  const t = useTranslations("publishing");
  return (
    <div className={styles.row}>
      {locales.map((language) => (
        <Button
          key={language}
          variant="outline"
          aria-pressed={shown === language}
          onPress={() => onShow(language)}
        >
          {t("previewIn", { language: t(`language.${language}`) })}
        </Button>
      ))}
      {shown && <Button onPress={() => onShow(null)}>{t("closePreview")}</Button>}
    </div>
  );
}

function Shown({ id, language }: { id: string; language: Locale }) {
  const t = useTranslations();
  const path = withQuery(`/managed-courses/${encodeURIComponent(id)}/preview`, { locale: language });
  const { data, failure, reload } = useOwn(path, courseDetailSchema);
  return (
    <Loading isLoading={!data && !failure} label={t("a11y.loadingContent")} placeholder={<Skeleton height="24rem" />}>
      {data ? (
        <div lang={language} className={styles.preview}>
          <CourseContent course={data} />
        </div>
      ) : failure?.code === "VALIDATION_FAILED" ? (
        <p>{t("publishing.previewUnready")}</p>
      ) : (
        <FormProblem
          failure={failure}
          waitSeconds={0}
          action={<Button onPress={() => void reload()}>{t("action.tryAgain")}</Button>}
        />
      )}
    </Loading>
  );
}
