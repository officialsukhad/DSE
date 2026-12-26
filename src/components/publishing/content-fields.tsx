"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ComponentType } from "react";
import { coursesResponseSchema } from "../../contracts/catalogue";
import { faqTopics, legalPageKeys, type ContentKind } from "../../contracts/publishing";
import { locales, type Locale } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import type { ContentForm } from "./content-draft";
import { useSubjectChoices } from "./course-fields";
import { ArtworkField, BothField, choicesOf, PickSeveral, SlugField } from "./fields";
import styles from "./publishing.module.css";
import { useAll } from "./use-all";

export type FieldsProps<Kind extends ContentKind> = {
  form: ContentForm<Kind>;
  change: (part: Partial<ContentForm<Kind>>) => void;
  slugFixed: boolean;
};

/** People accept these two when they register, and again whenever a new version is published. */
export const isAcceptedByAll = (key: string) => key === "terms" || key === "privacy";

const useField = () => useTranslations("content.field");

function PageFields({ form, change }: FieldsProps<"pages">) {
  const t = useTranslations("content");
  const field = useField();
  const hasBody = form.key !== "home" && form.key !== "announcement";
  const isLegal = legalPageKeys.some((key) => key === form.key);
  return (
    <>
      {isLegal && (
        <p className={`${styles.box} ${styles.warning}`}>
          {t("legal")} {isAcceptedByAll(form.key) && t("acceptedByAll")}
        </p>
      )}
      <BothField name="title" label={field("title")} value={form.title} onChange={(title) => change({ title })} />
      <BothField name="summary" label={field("summary")} rows={4} value={form.summary} onChange={(summary) => change({ summary })} />
      {hasBody ? (
        <BothField name="body" label={field("body")} isLong rows={16} value={form.body} onChange={(body) => change({ body })} />
      ) : (
        <p className={styles.note}>{t("noBody")}</p>
      )}
    </>
  );
}

function ArticleFields({ form, change, slugFixed }: FieldsProps<"articles">) {
  const field = useField();
  return (
    <>
      <BothField name="title" label={field("title")} value={form.title} onChange={(title) => change({ title })} />
      <SlugField value={form.slug} isFixed={slugFixed} onChange={(slug) => change({ slug })} />
      <BothField name="summary" label={field("summary")} rows={3} value={form.summary} onChange={(summary) => change({ summary })} />
      <BothField name="byline" label={field("byline")} value={form.byline} onChange={(byline) => change({ byline })} />
      <BothField name="body" label={field("body")} isLong rows={16} value={form.body} onChange={(body) => change({ body })} />
      <ArtworkField value={form.artwork} onChange={(artwork) => change({ artwork })} />
    </>
  );
}

function FaqFields({ form, change }: FieldsProps<"faqs">) {
  const t = useTranslations();
  const field = useField();
  return (
    <>
      <Select
        name="topic"
        label={field("topic")}
        placeholder={t("publishing.choose")}
        options={choicesOf(faqTopics, (topic) => t(`site.faqTopic.${topic}`))}
        value={form.topic}
        onChange={(key) => change({ topic: key as (typeof faqTopics)[number] })}
      />
      <BothField name="question" label={field("question")} value={form.question} onChange={(question) => change({ question })} />
      <BothField name="answer" label={field("answer")} isLong value={form.answer} onChange={(answer) => change({ answer })} />
    </>
  );
}

function TutorFields({ form, change, slugFixed }: FieldsProps<"tutors">) {
  const field = useField();
  const { choices, hasFailed } = useSubjectChoices("");
  return (
    <>
      <BothField name="name" label={field("name")} value={form.name} onChange={(name) => change({ name })} />
      <SlugField value={form.slug} isFixed={slugFixed} onChange={(slug) => change({ slug })} />
      <BothField name="headline" label={field("headline")} value={form.headline} onChange={(headline) => change({ headline })} />
      <PickSeveral
        name="subjects"
        label={field("subjects")}
        choices={choices.length > 0 || hasFailed ? choices : null}
        hasFailed={hasFailed}
        maximum={12}
        value={form.subjects}
        onChange={(subjects) => change({ subjects })}
      />
      <BothField name="bio" label={field("bio")} isLong value={form.bio} onChange={(bio) => change({ bio })} />
    </>
  );
}

/** Every course that visitors can find, in the page's language. */
export function useCourseChoices() {
  return useAll(withQuery("/courses", { locale: useLocale() }), coursesResponseSchema);
}

const noCourse = "none";

type CourseFieldProps = { value: string | null; isOptional?: boolean; onChange: (value: string | null) => void };

function CourseField({ value, isOptional = false, onChange }: CourseFieldProps) {
  const t = useTranslations();
  const { items, hasFailed } = useCourseChoices();
  const known = items?.map(({ id, title }) => ({ id, label: title })) ?? [];
  const isMissing = value !== null && items !== null && !known.some(({ id }) => id === value);
  return (
    <Select
      name="courseId"
      label={t("content.field.courseId")}
      placeholder={t("publishing.choose")}
      {...(hasFailed && { help: t("publishing.choicesFailed") })}
      options={[
        ...(isOptional ? [{ id: noCourse, label: t("content.noCourse") }] : []),
        ...(isMissing ? [{ id: value, label: t("publishing.notInList") }] : []),
        ...known,
      ]}
      value={value ?? (isOptional ? noCourse : null)}
      onChange={(key) => onChange(key === noCourse || key === null ? null : String(key))}
    />
  );
}

function BatchFields({ form, change }: FieldsProps<"batches">) {
  const t = useTranslations("content");
  const field = useField();
  return (
    <>
      <CourseField value={form.courseId} onChange={(courseId) => change({ courseId })} />
      <BothField name="title" label={field("title")} value={form.title} onChange={(title) => change({ title })} />
      <BothField name="timetable" label={field("timetable")} value={form.timetable} onChange={(timetable) => change({ timetable })} />
      <div className={styles.pair}>
        <TextField
          name="startsAt"
          type="datetime-local"
          label={field("startsAt")}
          value={form.startsAt}
          onChange={(startsAt) => change({ startsAt })}
        />
        <TextField
          name="enrolmentClosesAt"
          type="datetime-local"
          label={field("enrolmentClosesAt")}
          value={form.enrolmentClosesAt}
          onChange={(enrolmentClosesAt) => change({ enrolmentClosesAt })}
        />
      </div>
      <TextField
        name="places"
        inputMode="numeric"
        label={field("places")}
        help={t("placesHelp")}
        value={form.places}
        onChange={(places) => change({ places })}
      />
    </>
  );
}

const stars = ["5", "4", "3", "2", "1"] as const;

function ReviewFields({ form, change }: FieldsProps<"reviews">) {
  const t = useTranslations();
  const field = useField();
  return (
    <>
      <TextField
        name="displayName"
        label={field("displayName")}
        value={form.displayName}
        onChange={(displayName) => change({ displayName })}
      />
      <div className={styles.pair}>
        <Select
          name="language"
          label={field("language")}
          placeholder={t("publishing.choose")}
          options={choicesOf(locales, (language) => t(`publishing.language.${language}`))}
          value={form.language}
          onChange={(key) => change({ language: key as Locale })}
        />
        <Select
          name="stars"
          label={field("stars")}
          placeholder={t("publishing.choose")}
          options={choicesOf(stars, (count) => t("reviews.stars", { count: Number(count) }))}
          value={String(form.stars)}
          onChange={(key) => change({ stars: Number(key) })}
        />
      </div>
      <TextField
        name="quote"
        rows={5}
        lang={form.language}
        label={field("quote")}
        value={form.quote}
        onChange={(quote) => change({ quote: quote.replaceAll(/\s*\n\s*/g, " ") })}
      />
      <CourseField isOptional value={form.courseId} onChange={(courseId) => change({ courseId })} />
      <TextField
        name="permission"
        rows={3}
        label={field("permission")}
        help={t("content.permissionHelp")}
        value={form.permission}
        onChange={(permission) => change({ permission: permission.replaceAll(/\s*\n\s*/g, " ") })}
      />
    </>
  );
}

export const contentFields: { [Kind in ContentKind]: ComponentType<FieldsProps<Kind>> } = {
  pages: PageFields,
  articles: ArticleFields,
  faqs: FaqFields,
  tutors: TutorFields,
  batches: BatchFields,
  reviews: ReviewFields,
};
