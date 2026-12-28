"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { libraryKinds, libraryResponseSchema, type LibraryItem } from "../../contracts/operations";
import { managedFeedbackResponseSchema } from "../../contracts/requests";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { FeedbackItem } from "../feedback/staff-feedback-page";
import { useCoursesOnSale } from "../learners/access-change";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";

type LibraryKind = (typeof libraryKinds)[number];

/** P28b. Everything that tutors made, to look at. Only the tutor changes it. */
export function ContentLibraryPage() {
  return (
    <NeedsPermission anyOf={["course.approve"]}>
      <AdminLibrary />
    </NeedsPermission>
  );
}

function AdminLibrary() {
  const t = useTranslations("library");
  const courses = useCoursesOnSale().options ?? [];
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide>
      <Items courses={courses} isAdmin />
    </PageFrame>
  );
}

type ItemsProps = { courses?: readonly { id: string; label: string }[]; kind?: LibraryKind; isAdmin?: boolean };

export function Items({ courses = [], kind, isAdmin = false }: ItemsProps) {
  const t = useTranslations("library");
  const locale = useLocale();
  return (
    <StaffList
      path={withQuery("/content-library", { locale, kind })}
      reply={libraryResponseSchema}
      label={t("list")}
      empty={t("none")}
      searchHelp={t("searchHelp")}
      choices={[
        ...(kind ? [] : [{ key: "kind", label: t("kind"), options: libraryKinds.map((id) => ({ id, label: t(`kinds.${id}`) })) }]),
        ...(courses.length > 0 ? [{ key: "courseId", label: t("course"), options: courses }] : []),
        { key: "used", label: t("use"), options: [{ id: "no", label: t("unused") }], asks: () => ({ unused: "true" }) },
      ]}
    >
      {(item) => <Item key={item.id} item={item} isAdmin={isAdmin} />}
    </StaffList>
  );
}

function Item({ item: { kind, title, course, ownerName, state, isInPublishedCourse, updatedAt }, isAdmin }: { item: LibraryItem; isAdmin: boolean }) {
  const t = useTranslations("library");
  const locale = useLocale();
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>{title}</strong>
        <StateBadge look={state === "ready" ? "good" : state === "failed" ? "wait" : undefined}>{t(`states.${state}`)}</StateBadge>
      </p>
      <p>{course ? isAdmin ? <Link href={linkedPagePath(locale, "courseReview", { courseId: course.id })}>{course.title}</Link> : course.title : t("noCourse")}</p>
      <p className={commerce.note}>{[t(`kinds.${kind}`), t("by", { name: ownerName }), t(isInPublishedCourse ? "inUse" : "notInUse"), t("changed", { time: shownMoment(locale, updatedAt) })].join(" · ")}</p>
    </li>
  );
}

/** P13d. The notes of every course, for Content to read through. */
export function ContentNotesPage() {
  const t = useTranslations("library");
  return (
    <NeedsPermission anyOf={["note.publish"]}>
      <PageFrame title={t("notes")} intro={t("notesIntro")} isWide>
        <Items kind="document" />
      </PageFrame>
    </NeedsPermission>
  );
}

/** What Content has to look at: mistakes that readers reported, and files that failed. */
export function ContentReviewPage() {
  return (
    <NeedsPermission anyOf={["feedback.answer"]}>
      <Review />
    </NeedsPermission>
  );
}

function Review() {
  const t = useTranslations("library");
  const locale = useLocale();
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  return (
    <PageFrame title={t("review")} intro={t("reviewIntro")}>
      <Said>{said}</Said>
      <Section title={t("mistakes")}>
        <OwnList key={round} path={withQuery("/managed-feedback", { locale, kind: "contentMistake", state: "open" })} reply={managedFeedbackResponseSchema} label={t("mistakes")} empty={t("noMistakes")}>
          {(one) => (
            <FeedbackItem
              key={one.id}
              feedback={one}
              onChanged={(words) => {
                setSaid(words);
                setRound((count) => count + 1);
              }}
            />
          )}
        </OwnList>
        <p>
          <Link href={destinationPath(locale, "content", "feedback")}>{t("allFeedback")}</Link>
        </p>
      </Section>
      <Section title={t("failedItems")}>
        <Failed />
      </Section>
    </PageFrame>
  );
}

function Failed() {
  const t = useTranslations("library");
  const locale = useLocale();
  const videos = useAll(withQuery("/content-library", { locale, kind: "video" }), libraryResponseSchema);
  const documents = useAll(withQuery("/content-library", { locale, kind: "document" }), libraryResponseSchema);
  if (videos.hasFailed || documents.hasFailed) return <p role="status">{t("notLoaded")}</p>;
  if (!videos.items || !documents.items) return <p role="status">{t("loading")}</p>;
  const failed = [...videos.items, ...documents.items].filter(({ state }) => state === "failed");
  if (failed.length === 0) return <p>{t("noFailed")}</p>;
  return (
    <>
      <p>{t("failedHelp")}</p>
      <ul aria-label={t("failedItems")} className={commerce.list}>
        {failed.map((item) => (
          <Item key={item.id} item={item} isAdmin={false} />
        ))}
      </ul>
    </>
  );
}
