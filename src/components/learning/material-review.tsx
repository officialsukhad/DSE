"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { MaterialReview } from "../../contracts/material-review";
import { materialReviewSchema } from "../../contracts/material-review";
import type { Material } from "../../contracts/materials";
import type { CourseDraft } from "../../contracts/publishing";
import { useOwn } from "../account/use-own";
import { locales } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { shownIn } from "../publishing/form-values";
import styles from "../publishing/publishing.module.css";
import { DocumentView } from "./document-view";
import { usePdf } from "./pdf";
import { QuestionWithAnswers } from "./question-view";
import { TaskWithAnswers } from "./task-view";
import { shownTime } from "./time";
import { Preview } from "./video-page";

/** Everything the students of this version would open. Whoever approves the course can look at each. */
export function CourseMaterials({ courseId, modules }: { courseId: string; modules: CourseDraft["modules"] }) {
  const t = useTranslations();
  const locale = useLocale();
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const lessons = modules.flatMap((module, moduleIndex) =>
    module.lessons.map((lesson, index) => ({
      id: lesson.id,
      name: `${t("courseEditor.module", { number: moduleIndex + 1 })}, ${t("courseEditor.lesson", { number: index + 1 })}: ${shownIn(locale, lesson.title)}`,
      materials: lesson.materials ?? [],
    })),
  );
  const all = new Set(lessons.flatMap(({ materials }) => materials.map(({ id }) => id)));
  return (
    <section className={styles.section}>
      <h2>{t("materials.reviewTitle")}</h2>
      {all.size === 0 ? (
        <p>{t("materials.reviewNone")}</p>
      ) : (
        <>
          <p>{t("materials.reviewIntro")}</p>
          <p role="status">
            <strong>{t("materials.reviewed", { count: [...opened].filter((id) => all.has(id)).length, total: all.size })}</strong>
          </p>
          {lessons
            .filter(({ materials }) => materials.length > 0)
            .map(({ id, name, materials }) => (
              <div key={id} className={styles.stack}>
                <h3>{name}</h3>
                <ul className={styles.list}>
                  {materials.map((material) => {
                    const place = `${id} ${material.id}`;
                    const isOpen = open === place;
                    const label = materialName(t, material);
                    return (
                      <li key={material.id} className={styles.stack}>
                        <div className={styles.row}>
                          <span>{label}</span>
                          {opened.has(material.id) && <span className={styles.note}>{t("materials.wasOpened")}</span>}
                          <Button
                            variant="outline"
                            aria-expanded={isOpen}
                            aria-label={`${t(isOpen ? "action.close" : "action.open")}: ${label}`}
                            onPress={() => {
                              setOpen(isOpen ? null : place);
                              setOpened(new Set([...opened, material.id]));
                            }}
                          >
                            {t(isOpen ? "action.close" : "action.open")}
                          </Button>
                        </div>
                        {isOpen && <OneMaterial courseId={courseId} material={material} />}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
        </>
      )}
    </section>
  );
}

type Translate = ReturnType<typeof useTranslations<never>>;

/** Its kind, version and what students may do with it. The title is not in the course. */
export function materialName(t: Translate, material: Material): string {
  const parts = [t(`materials.kind.${material.kind}`)];
  if (material.kind !== "video") parts.push(t("items.version", { number: material.number }));
  if (material.kind === "document" && material.canDownload) parts.push(t("materials.canDownload"));
  return parts.join(" · ");
}

function OneMaterial({ courseId, material }: { courseId: string; material: Material }) {
  const t = useTranslations();
  const path = withQuery(`/managed-courses/${encodeURIComponent(courseId)}/materials/${encodeURIComponent(material.id)}`, {
    number: material.kind === "video" ? undefined : String(material.number),
  });
  const { data, failure, reload } = useOwn(path, materialReviewSchema);
  if (data) {
    return (
      <div className={styles.box}>
        <MaterialContent review={data} />
      </div>
    );
  }
  if (!failure) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
  return (
    <>
      <FormProblem failure={failure} waitSeconds={0} />
      <div>
        <Button variant="outline" onPress={() => void reload()}>
          {t("action.tryAgain")}
        </Button>
      </div>
    </>
  );
}

function MaterialContent({ review }: { review: MaterialReview }) {
  const t = useTranslations();
  const locale = useLocale();
  switch (review.kind) {
    case "video": {
      const { id, title, chapters, durationSeconds, captions } = review.video;
      return (
        <div className={styles.stack}>
          <BothTitles title={title} />
          <p className={styles.note}>
            {durationSeconds !== null && `${shownTime(durationSeconds)} · `}
            {t("videos.captionsCount", { count: captions.length })}
          </p>
          {chapters.length > 0 && (
            <ul>
              {chapters.map(({ atSeconds, title: name }) => (
                <li key={atSeconds}>
                  {shownTime(atSeconds)} {shownIn(locale, name)}
                </li>
              ))}
            </ul>
          )}
          <Preview videoId={id} title={title} />
        </div>
      );
    }
    case "document":
      return (
        <div className={styles.stack}>
          <BothTitles title={review.document.title} />
          <ReviewedPdf fileId={review.fileId} />
        </div>
      );
    case "test": {
      const { test, questions } = review;
      return (
        <div className={styles.stack}>
          <BothTitles title={test.title} />
          <p className={styles.note}>
            {[
              t(`tests.kinds.${test.content.kind}`),
              t("tests.questions", { count: questions.length }),
              test.content.minutes === null ? t("tests.noLimit") : t("tests.minutes", { count: test.content.minutes }),
              test.content.attempts === null ? t("tests.anyAttempts") : t("tests.attempts", { count: test.content.attempts }),
              test.content.shuffle && t("tests.isShuffled"),
              ...(questions.some(({ content }) => content.parts.some(({ kind }) => kind === "written"))
                ? [`${t("tests.field.writtenMarkedBy")}: ${t(`tests.markedBy.${test.content.writtenMarkedBy}`)}`]
                : []),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <h4>{t("tests.field.instructions")}</h4>
          {locales.map((language) => (
            <p key={language} lang={language} className={commerce.words}>
              {test.content.instructions[language] || t("tests.noInstructions", { language: t(`publishing.language.${language}`) })}
            </p>
          ))}
          <ol className={styles.list}>
            {questions.map(({ id, content }, index) => (
              <li key={id} className={styles.box}>
                <strong>{t("tests.question", { number: index + 1 })}</strong>
                <QuestionWithAnswers content={content} />
              </li>
            ))}
          </ol>
        </div>
      );
    }
    case "task": {
      const { task } = review;
      return (
        <div className={styles.stack}>
          <BothTitles title={task.title} />
          <TaskWithAnswers content={task.content} />
        </div>
      );
    }
  }
}

export function BothTitles({ title }: { title: { en: string; "zh-HK": string } }) {
  return (
    <p>
      <strong lang="en">{title.en}</strong>
      <br />
      <span lang="zh-HK">{title["zh-HK"]}</span>
    </p>
  );
}

function ReviewedPdf({ fileId }: { fileId: string }) {
  return <DocumentView {...usePdf(fileId)} />;
}
