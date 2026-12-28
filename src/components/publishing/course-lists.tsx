"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  createCourseRequestSchema,
  managedCourseSchema,
  managedCoursesResponseSchema,
  type ManagedCourseSummary,
} from "../../contracts/publishing";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { newCourseDraft, openEditor } from "../identity/drafts";
import { FormProblem } from "../identity/form-problem";
import { useStore } from "../identity/store";
import { useRequest } from "../identity/use-request";
import { chooseCourse } from "../learning/chosen-course";
import { StateMessage } from "../states/state-message";
import { SubjectField, TypeField } from "./course-fields";
import { refusedCourse } from "./course-draft";
import { BothField } from "./fields";
import { shownIn } from "./form-values";
import { errorsOf } from "./problem-list";
import styles from "./publishing.module.css";
import { NeedsPermission, StaffFrame } from "./staff-frame";
import { StatusLine } from "./status";

/** P12a. The signed-in tutor's own courses. */
export function CourseBuilderPage() {
  const t = useTranslations("courseEditor");
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <StaffFrame title={t("listTitle")} intro={t("listIntro")}>
        <NewCourse />
        <CourseList
          view="own"
          filters={["all", "archived"]}
          empty={t("none")}
          hrefOf={(courseId) => linkedPagePath(locale, "courseEditor", { courseId })}
        />
      </StaffFrame>
    </NeedsPermission>
  );
}

/** The same courses in the tutor's own menu, each with the pages that belong to it. */
export function TutorCoursesPage() {
  const t = useTranslations("teaching");
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["course.edit"]}>
      <StaffFrame title={t("coursesTitle")} intro={t("coursesIntro")}>
        <CourseList
          view="own"
          filters={["all", "published", "draft", "archived"]}
          empty={t("noCourses")}
          emptyAction={<Link href={destinationPath(locale, "tutor", "courseBuilder")}>{t("startCourse")}</Link>}
          hrefOf={(courseId) => linkedPagePath(locale, "courseEditor", { courseId })}
          hasPages
        />
      </StaffFrame>
    </NeedsPermission>
  );
}

const coursePages = ["videoLibrary", "digitalNotes", "mockTests", "assignments"] as const;

/** Opens the page with this course chosen. */
function PagesOf({ courseId, title }: { courseId: string; title: string }) {
  const t = useTranslations();
  const names = useTranslations("teaching.pages");
  const locale = useLocale();
  return (
    <ul aria-label={t("teaching.materialsOf", { course: title })} className={styles.links}>
      {coursePages.map((page) => (
        <li key={page}>
          <Link href={destinationPath(locale, "tutor", page)} onClick={() => chooseCourse(courseId)}>
            {names(page)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** P29a. What waits for a decision. */
export function CourseApprovalsPage() {
  const t = useTranslations("courseEditor");
  return (
    <NeedsPermission anyOf={["course.approve"]}>
      <StaffFrame title={t("approvalsTitle")} intro={t("approvalsIntro")}>
        <EveryonesCourses filters={["inReview", "approved", "scheduled"]} />
      </StaffFrame>
    </NeedsPermission>
  );
}

export function AllCoursesPage() {
  const t = useTranslations("courseEditor");
  return (
    <NeedsPermission anyOf={["course.approve"]}>
      <StaffFrame title={t("allTitle")} intro={t("allIntro")}>
        <EveryonesCourses filters={["all", "published", "withdrawn", "draft", "inReview", "returned", "approved", "scheduled", "archived"]} />
      </StaffFrame>
    </NeedsPermission>
  );
}

function EveryonesCourses({ filters }: { filters: readonly CourseFilter[] }) {
  const t = useTranslations("courseEditor");
  const locale = useLocale();
  return (
    <CourseList
      view="all"
      filters={filters}
      empty={t("noneMatch")}
      hrefOf={(courseId) => linkedPagePath(locale, "courseReview", { courseId })}
    />
  );
}

const courseFilters = {
  all: {},
  draft: { working: "draft" },
  inReview: { working: "inReview" },
  returned: { working: "returned" },
  approved: { working: "approved" },
  scheduled: { working: "scheduled" },
  published: { live: "published" },
  withdrawn: { live: "withdrawn" },
  archived: { archived: "true" },
} as const;
type CourseFilter = keyof typeof courseFilters;

type CourseListProps = {
  view: "own" | "all";
  /** The first one is used until another is chosen. */
  filters: readonly CourseFilter[];
  empty: string;
  hrefOf: (id: string) => string;
  emptyAction?: ReactNode;
  /** Links to the videos, notes, questions, tests and tasks of each course. */
  hasPages?: boolean;
};

function CourseList({ view, filters, ...rest }: CourseListProps) {
  const t = useTranslations("publishing");
  const [filter, setFilter] = useState<CourseFilter>(filters[0]!);
  return (
    <section aria-label={t("list")} className={styles.stack}>
      <Select
        label={t("show")}
        placeholder={t("choose")}
        options={filters.map((id) => ({ id, label: t(`filter.${id}`) }))}
        value={filter}
        onChange={(key) => setFilter(key as CourseFilter)}
      />
      <CourseRows key={filter} path={withQuery("/managed-courses", { view, ...courseFilters[filter] })} {...rest} />
    </section>
  );
}

function CourseRows({ path, empty, emptyAction, hrefOf, hasPages = false }: { path: `/${string}` } & Omit<CourseListProps, "view" | "filters">) {
  const { items, isLoaded, failure, reload, hasMore, showMore, moreFailure } = useOwnPages(path, managedCoursesResponseSchema);
  const t = useTranslations();
  if (!isLoaded) {
    if (!failure) return <p role="status" data-loading="">{t("a11y.loadingContent")}</p>;
    return (
      <FormProblem failure={failure} waitSeconds={0} action={<Button onPress={() => void reload()}>{t("action.tryAgain")}</Button>} />
    );
  }
  if (items.length === 0) return <StateMessage kind="empty" title={empty} actions={emptyAction} />;
  return (
    <>
      <ul className={styles.list}>
        {items.map((course) => (
          <CourseRow key={course.id} course={course} href={hrefOf(course.id)} hasPages={hasPages} />
        ))}
      </ul>
      <FormProblem failure={moreFailure} waitSeconds={0} />
      {hasMore && (
        <div>
          <Button variant="outline" onPress={() => void showMore()}>
            {t("publishing.more")}
          </Button>
        </div>
      )}
    </>
  );
}

function CourseRow({ course, href, hasPages }: { course: ManagedCourseSummary; href: string; hasPages: boolean }) {
  const t = useTranslations();
  const locale = useLocale();
  const title = shownIn(locale, course.title) || t("publishing.untitled");
  return (
    <li className={styles.item}>
      <div className={styles.itemText}>
        <Link href={href}>{title}</Link>
        <span className={styles.note}>
          {t(`course.type.${course.type}`)}
          {course.ownerName && ` · ${t("courseEditor.owner", { name: course.ownerName })}`}
        </span>
        <StatusLine item={course} />
        {hasPages && <PagesOf courseId={course.id} title={title} />}
      </div>
    </li>
  );
}

const newCourse = "new-course";

function NewCourse() {
  const t = useTranslations();
  const isOpen = useStore(openEditor) === newCourse;
  if (isOpen) {
    return (
      <section aria-labelledby={newCourse} className={styles.box}>
        <h2 id={newCourse}>{t("courseEditor.newCourse")}</h2>
        <p className={styles.note}>{t("courseEditor.newIntro")}</p>
        <NewCourseForm />
      </section>
    );
  }
  return (
    <div>
      <Button
        variant="primary"
        onPress={() => {
          newCourseDraft.reset();
          openEditor.set(newCourse);
        }}
      >
        {t("courseEditor.newCourse")}
      </Button>
    </div>
  );
}

function NewCourseForm() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const draft = useStore(newCourseDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { send, isPending, failure, waitSeconds } = useRequest();
  const change = (part: Partial<typeof draft>) => newCourseDraft.set({ ...newCourseDraft.get(), ...part });

  const create = async () => {
    const parsed = createCourseRequestSchema.safeParse(draft);
    const wrong: Record<string, string> = {};
    if (!draft.title.en.trim() && !draft.title["zh-HK"].trim()) wrong["title.en"] = t("courseEditor.needTitle");
    if (!draft.subject) wrong.subject = t("form.required");
    if (!parsed.success) {
      for (const { path } of parsed.error.issues) {
        const name = path.join(".");
        if (path[0] === "title" && path.length === 2) wrong[name] ??= t("form.tooLong", { max: 150 });
      }
      return setErrors(wrong);
    }
    if (Object.keys(wrong).length > 0) return setErrors(wrong);
    setErrors({});
    const result = await send({ method: "POST", path: "/managed-courses", body: parsed.data, reply: managedCourseSchema, isKeyed: true });
    if (result?.ok) return router.push(linkedPagePath(locale, "courseEditor", { courseId: result.data.id }));
    if (result?.failure.code === "VALIDATION_FAILED") setErrors(errorsOf(refusedCourse(t, result.failure.fields)));
  };
  return (
    <>
      <FormProblem failure={failure?.code === "VALIDATION_FAILED" ? null : failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <BothField name="title" label={t("courseEditor.field.title")} value={draft.title} onChange={(title) => change({ title })} />
        <div className={styles.pair}>
          <TypeField value={draft.type} onChange={(type) => change({ type })} />
          <SubjectField value={draft.subject} onChange={(subject) => change({ subject })} />
        </div>
        <div className={styles.row}>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("publishing.create")}
          </Button>
          <Button onPress={() => openEditor.set(null)}>{t("action.cancel")}</Button>
        </div>
      </Form>
    </>
  );
}
