"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { ContentDraft, ContentKind } from "../../contracts/publishing";
import type { Locale } from "../../i18n/locales";
import { BatchCard } from "../site/batch-card";
import { FaqItem } from "../site/faq-item";
import { ArticleContent, InformationContent } from "../site/reading-page";
import { ReviewCarousel } from "../site/review-carousel";
import { TutorCard } from "../site/tutor-card";
import { missingFromContent } from "./content-draft";
import { useCourseChoices } from "./content-fields";
import { useSubjectChoices } from "./course-fields";
import { LanguageButtons } from "./course-preview";
import styles from "./publishing.module.css";

type ContentPreviewProps = { id: string; kind: ContentKind; content: ContentDraft<ContentKind>; updatedAt: string };

/** The saved text, as the public pages show it. */
export function ContentPreview({ id, kind, content, updatedAt }: ContentPreviewProps) {
  const t = useTranslations();
  const [language, setLanguage] = useState<Locale | null>(null);
  const isReady = missingFromContent(t, kind, content).length === 0;
  return (
    <section className={styles.section}>
      <h2>{t("publishing.preview")}</h2>
      {isReady ? (
        <>
          <p className={styles.note}>{t("publishing.previewIntro")}</p>
          <LanguageButtons shown={language} onShow={setLanguage} />
          {language && (
            <div lang={language} className={styles.preview}>
              <Shown id={id} content={content} language={language} updatedAt={updatedAt} />
            </div>
          )}
        </>
      ) : (
        <p>{t("publishing.previewUnready")}</p>
      )}
    </section>
  );
}

type ShownProps<Draft> = { id: string; content: Draft; language: Locale; updatedAt: string };

function Shown({ id, content, language, updatedAt }: ShownProps<ContentDraft<ContentKind>>) {
  if ("key" in content) {
    const { title, summary, body } = content;
    return <InformationContent page={{ title: title[language], summary: summary[language], body: body[language], updatedAt }} />;
  }
  if ("byline" in content) {
    const { title, summary, byline, artwork, body } = content;
    return (
      <ArticleContent
        article={{
          title: title[language],
          summary: summary[language],
          byline: byline[language],
          artwork,
          body: body[language],
          publishedAt: updatedAt,
        }}
      />
    );
  }
  if ("topic" in content) {
    const { topic, question, answer } = content;
    return <FaqItem faq={{ id, topic, question: question[language], answer: answer[language] }} />;
  }
  if ("bio" in content) return <ShownTutor content={content} language={language} />;
  if ("quote" in content) return <ShownReview id={id} content={content} />;
  return <ShownBatch id={id} content={content} language={language} />;
}

function ShownTutor({ content, language }: { content: ContentDraft<"tutors">; language: Locale }) {
  const { choices } = useSubjectChoices("");
  const { slug, name, headline, bio, subjects } = content;
  return (
    <TutorCard
      level={3}
      isFull
      tutor={{
        slug: slug ?? "",
        name: name[language],
        headline: headline[language],
        bio: bio[language],
        subjects: choices.filter(({ id }) => subjects.includes(id)).map(({ id, label }) => ({ key: id, name: label })),
      }}
    />
  );
}

function useCourseNamed(id: string | null) {
  const course = useCourseChoices().items?.find((candidate) => candidate.id === id);
  return course ? { slug: course.slug, title: course.title } : null;
}

function ShownReview({ id, content }: { id: string; content: ContentDraft<"reviews"> }) {
  const course = useCourseNamed(content.courseId);
  const { displayName, language, quote, stars } = content;
  return <ReviewCarousel reviews={[{ id, displayName, language, quote, stars, course }]} />;
}

function ShownBatch({ id, content, language }: { id: string; content: ContentDraft<"batches">; language: Locale }) {
  const t = useTranslations("publishing");
  const course = useCourseNamed(content.courseId);
  const { title, timetable, startsAt, enrolmentClosesAt, places } = content;
  if (!startsAt || !enrolmentClosesAt || !places) return null;
  // A batch is public only while its course is.
  if (!course) return <p>{t("notInList")}</p>;
  return (
    <BatchCard
      batch={{
        id,
        title: title[language],
        timetable: timetable[language],
        startsAt,
        enrolmentClosesAt,
        places,
        course,
        enrolment: "notOpenYet",
      }}
    />
  );
}
