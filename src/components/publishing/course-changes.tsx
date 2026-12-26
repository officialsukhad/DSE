"use client";

import { useLocale, useTranslations } from "next-intl";
import type { CourseDraft } from "../../contracts/publishing";
import { locales } from "../../i18n/locales";
import { shownList, shownPrice } from "../catalogue/format";
import { materialName } from "../learning/material-review";
import { textOf } from "./block-text";
import type { Both } from "./form-values";
import styles from "./publishing.module.css";

const both = (text: Both) => locales.map((locale) => text[locale] || "—").join("\n");

/** What visitors see now beside what they would see, for each field that differs. */
export function CourseChanges({ before, after }: { before: CourseDraft; after: CourseDraft }) {
  const t = useTranslations("courseEditor");
  const all = useTranslations();
  const c = useTranslations("course");
  const p = useTranslations("publishing");
  const locale = useLocale();
  const changed = (Object.keys(after) as (keyof CourseDraft)[]).filter(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
  );
  if (changed.length === 0) return <p>{t("changedNone")}</p>;

  const words = (course: CourseDraft, field: keyof CourseDraft): string => {
    switch (field) {
      case "title":
      case "summary":
        return both(course[field]);
      case "description":
        return locales.map((language) => textOf(course.description[language])).join("\n\n");
      case "type":
        return c(`type.${course.type}`);
      case "forms":
        return shownList(locale, course.forms.map((form) => c(`form.${form}`)));
      case "includes":
        return shownList(locale, course.includes.map((item) => c(`includes.${item}`)));
      case "teachingLanguage":
      case "examLanguage":
        return c(`language.${course[field]}`);
      case "price":
        return course.price ? shownPrice(locale, course.price) : "";
      case "artwork":
        return p(`artwork.${course.artwork}`);
      case "objectives":
        return course.objectives.map(both).join("\n\n");
      case "modules":
        return course.modules
          .map(({ title, lessons }, index) =>
            [
              `${t("module", { number: index + 1 })}\n${both(title)}`,
              ...lessons.map((lesson, position) => {
                const minutes = lesson.minutes === null ? "" : ` (${c("minutes", { count: lesson.minutes })})`;
                const materials = (lesson.materials ?? []).map((material) => `\n– ${materialName(all, material)}`).join("");
                return `${t("lesson", { number: position + 1 })}${minutes}\n${both(lesson.title)}${materials}`;
              }),
            ].join("\n"),
          )
          .join("\n\n");
      case "faqs":
        return course.faqs.map(({ question, answer }) => `${both(question)}\n${both(answer)}`).join("\n\n");
      // These hold identifiers, which say nothing to a reader.
      case "tutors":
      case "bundledCourses":
        return t("seePreview");
      default:
        return String(course[field] ?? "");
    }
  };
  return (
    <div className={styles.stack}>
      <h3>{t("changed")}</h3>
      {changed.map((field) => (
        <details key={field} open={field === "price"} className={styles.fold}>
          <summary>{t(`field.${field}`)}</summary>
          <div className={styles.changes}>
            <div>
              <h4>{t("before")}</h4>
              {words(before, field) || t("empty")}
            </div>
            <div>
              <h4>{t("after")}</h4>
              {words(after, field) || t("empty")}
            </div>
          </div>
        </details>
      ))}
    </div>
  );
}
