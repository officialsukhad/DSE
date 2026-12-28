"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useId, type ReactNode } from "react";
import {
  catalogueOptionsSchema,
  courseDetailSchema,
  relatedCoursesResponseSchema,
  type Batch,
  type CourseDetail,
} from "../../contracts/catalogue";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { courseEnrolmentSchema, type CourseEnrolment } from "../../contracts/commerce";
import { AddToCart } from "../commerce/add-to-cart";
import { Button } from "../controls/button";
import { GiveLink } from "../giving/give-link";
import { failureWording } from "../identity/failure-wording";
import { usePublishedPages } from "../site/published-pages";
import { SellerDetails } from "../site/seller";
import { TextBlocks } from "../site/text-blocks";
import { Loading, Skeleton } from "../states/loading";
import { StateMessage } from "../states/state-message";
import { Artwork } from "./artwork";
import { CourseGrid } from "./course-card";
import styles from "./course-page.module.css";
import { shownExamYear, shownLength, shownList, shownMoment, shownPrice } from "./format";
import { HeartButton } from "./heart-button";
import { usePublicRead, withQuery } from "./public-read";
import { recentCourses } from "./recent";
import { tutorAddress } from "./search-addresses";
import { coursePath } from "./use-courses";
import { WaitlistButton } from "./waitlist-button";

/** P06b. `initial` is what the server read. Without it the browser asks. */
export function CoursePage({ slug, initial }: { slug: string; initial: CourseDetail | null }) {
  const t = useTranslations();
  const locale = useLocale();
  const { data: course, failure, isLoading, retry } = usePublicRead(coursePath(slug, locale), courseDetailSchema, initial);
  const isFound = course !== null;
  // The rest of the page may be some minutes old. This is asked each time, and the page works without it.
  const { data: places } = usePublicRead(
    isFound ? `/courses/${encodeURIComponent(slug)}/enrolment` : null,
    courseEnrolmentSchema,
  );
  useEffect(() => {
    if (isFound) recentCourses.add(slug);
  }, [isFound, slug]);

  const catalogue = destinationPath(locale, "public", "courses");
  const again = (
    <Button variant="outline" onPress={retry}>
      {t("action.tryAgain")}
    </Button>
  );
  return (
    <Loading
      isLoading={isLoading}
      label={t("a11y.loadingContent")}
      placeholder={<Skeleton height="36rem" />}
      slow={
        <>
          {t("state.slow")}
          {again}
        </>
      }
    >
      {course ? (
        <>
          <p>
            <Link href={catalogue}>{t("coursePage.backToCourses")}</Link>
          </p>
          <CourseOffer course={course} places={places} />
          <RelatedCourses slug={slug} />
        </>
      ) : failure?.code === "NOT_FOUND" ? (
        <StateMessage
          kind="unavailable"
          isPage
          title={t("coursePage.goneTitle")}
          message={t("coursePage.gone")}
          actions={<Link href={catalogue}>{t("coursePage.backToCourses")}</Link>}
        />
      ) : (
        failure && <StateMessage kind="error" isPage {...failureWording(t, failure)} actions={again} />
      )}
    </Loading>
  );
}

/** The course with its enrolment as it is now, and what the visitor can do about it. */
function CourseOffer({ course: read, places }: { course: CourseDetail; places: CourseEnrolment | null }) {
  const course: CourseDetail = places
    ? {
        ...read,
        enrolment: places.enrolment,
        batches: read.batches.map((batch) => ({
          ...batch,
          enrolment: places.batches.find(({ id }) => id === batch.id)?.enrolment ?? batch.enrolment,
        })),
      }
    : read;
  const placesLeft = new Map(places?.batches.map(({ id, placesLeft }) => [id, placesLeft]));
  return (
    <CourseContent
      course={course}
      placesLeft={placesLeft}
      actions={
        <>
          <AddToCart course={course} placesLeft={placesLeft} />
          <GiveLink course={course} />
          <WaitlistButton course={course} />
        </>
      }
    />
  );
}

type CourseContentProps = {
  course: CourseDetail;
  /** By batch. Left out where nobody can buy. */
  placesLeft?: ReadonlyMap<string, number>;
  /** What the visitor can do. Left out in a preview, where nothing can be saved. */
  actions?: ReactNode;
};

/** Everything a course says about itself. Staff see the same in a preview. */
export function CourseContent({ course, placesLeft, actions }: CourseContentProps) {
  const t = useTranslations("coursePage");
  const c = useTranslations("course");
  const locale = useLocale();
  const forms = shownList(locale, course.forms.map((form) => c(`form.${form}`)));
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Artwork name={course.artwork} className={styles.art!} />
        <div className={styles.intro}>
          <p className={styles.kicker}>
            {course.subject.name} · {c(`type.${course.type}`)}
          </p>
          <h1>{course.title}</h1>
          <p>{course.summary}</p>
          {course.tutors.length > 0 && (
            <p>
              {t("taughtBy")}{" "}
              {course.tutors.map(({ slug, name }, index) => (
                <span key={slug}>
                  {index > 0 && ", "}
                  <Link href={tutorAddress(locale, slug)}>{name}</Link>
                </span>
              ))}
            </p>
          )}
        </div>
      </header>

      <aside aria-label={t("price")} className={styles.offer}>
        <div className={styles.price}>
          <strong>{shownPrice(locale, course.price)}</strong>
          {actions && <HeartButton courseId={course.id} title={course.title} />}
        </div>
        <p>{course.enrolment === "closed" ? t("closed") : course.enrolment === "notOpenYet" ? t("noOpenYet") : c(`enrolment.${course.enrolment}`)}</p>
        {actions}
        <ul aria-label={t("facts")} className={styles.facts}>
          <li>{t("forWhom", { forms })}</li>
          <li>{shownExamYear(c, course.examYear)}</li>
          <li>{c("taughtIn", { language: c(`language.${course.teachingLanguage}`) })}</li>
          {course.lessonCount > 0 && (
            <li>
              {c("lessons", { count: course.lessonCount })}
              {course.totalMinutes !== null && ` · ${shownLength(c, course.totalMinutes)}`}
            </li>
          )}
          <li>{t("access", { days: course.accessDays })}</li>
        </ul>
        <RefundLink />
        {actions && <Seller />}
      </aside>

      <div className={styles.sections}>
        <Part title={t("about")}>
          <TextBlocks blocks={course.description} level={3} />
        </Part>
        {course.objectives.length > 0 && (
          <Part title={t("objectives")}>
            <ul className={styles.list}>
              {course.objectives.map((objective, index) => (
                <li key={index}>{objective}</li>
              ))}
            </ul>
          </Part>
        )}
        {course.includes.length > 0 && (
          <Part title={t("includes")}>
            <ul className={styles.list}>
              {course.includes.map((item) => (
                <li key={item}>{c(`includes.${item}`)}</li>
              ))}
            </ul>
          </Part>
        )}
        {course.bundledCourses.length > 0 && (
          <Part title={t("bundle")}>
            <ul className={styles.list}>
              {course.bundledCourses.map(({ slug, title }) => (
                <li key={slug}>
                  <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: slug })}>{title}</Link>
                </li>
              ))}
            </ul>
          </Part>
        )}
        {course.modules.length > 0 && (
          <Part title={t("outline")}>
            <p className={styles.note}>{t("outlineIntro")}</p>
            {course.modules.map((module, index) => (
              <details key={module.id} open={index === 0} className={styles.fold}>
                <summary>
                  {module.title}
                  <span className={styles.note}>{c("lessons", { count: module.lessons.length })}</span>
                </summary>
                <ol>
                  {module.lessons.map((lesson) => (
                    <li key={lesson.id}>
                      <span>{lesson.title}</span>
                      {lesson.minutes !== null && <span className={styles.note}>{c("minutes", { count: lesson.minutes })}</span>}
                    </li>
                  ))}
                </ol>
              </details>
            ))}
          </Part>
        )}
        {course.batches.length > 0 && (
          <Part title={t("batches")}>
            <div className={styles.batches}>
              {course.batches.map((batch) => (
                <BatchFacts key={batch.id} batch={batch} placesLeft={placesLeft?.get(batch.id)} />
              ))}
            </div>
          </Part>
        )}
        <SubjectLevels subjectKey={course.subject.key} />
        {course.faqs.length > 0 && (
          <Part title={t("faqs")}>
            {course.faqs.map(({ question, answer }, index) => (
              <details key={index} className={styles.fold}>
                <summary>{question}</summary>
                <p>{answer}</p>
              </details>
            ))}
          </Part>
        )}
      </div>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.part}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

function BatchFacts({ batch, placesLeft }: { batch: Batch; placesLeft: number | undefined }) {
  const t = useTranslations("batch");
  const c = useTranslations("course");
  const locale = useLocale();
  return (
    <div className={styles.batch}>
      <h3>{batch.title}</h3>
      <p>{batch.timetable}</p>
      <p>
        {t("starts", { date: shownMoment(locale, batch.startsAt) })} ({t("hongKongTime")})
      </p>
      <p className={styles.note}>
        {batch.enrolment === "closed" ? c("enrolment.closed") : t("closes", { date: shownMoment(locale, batch.enrolmentClosesAt) })} ·{" "}
        {t("places", { count: batch.places })}
        {placesLeft !== undefined && batch.enrolment !== "closed" && <PlacesLeft count={placesLeft} />}
      </p>
    </div>
  );
}

function PlacesLeft({ count }: { count: number }) {
  return ` · ${useTranslations("buying")("placesLeft", { count })}`;
}

/** Shown only once an academic reviewer has approved the levels. */
function SubjectLevels({ subjectKey }: { subjectKey: string }) {
  const t = useTranslations("coursePage");
  const locale = useLocale();
  const { data } = usePublicRead(withQuery("/catalogue/options", { locale }), catalogueOptionsSchema);
  const levels = data?.subjects.find(({ key }) => key === subjectKey)?.resultLevels;
  if (!levels) return null;
  return (
    <Part title={t("levels")}>
      <p>{shownList(locale, levels)}</p>
    </Part>
  );
}

/** Not in a preview, where nothing is sold. */
function Seller() {
  return <SellerDetails label={useTranslations("buying")("seller")} className={styles.note} />;
}

function RefundLink() {
  const t = useTranslations("coursePage");
  const locale = useLocale();
  if (!usePublishedPages().some(({ key }) => key === "refunds")) return null;
  return (
    <p>
      <Link href={linkedPagePath(locale, "policy", { policy: "refunds" })}>{t("refunds")}</Link>
    </p>
  );
}

/** Left out if it cannot be read, because the page is complete without it. */
function RelatedCourses({ slug }: { slug: string }) {
  const t = useTranslations("coursePage");
  const locale = useLocale();
  const { data } = usePublicRead(
    withQuery(`/courses/${encodeURIComponent(slug)}/related`, { locale }),
    relatedCoursesResponseSchema,
  );
  if (!data?.items.length) return null;
  return (
    <section aria-labelledby="related-courses" className={styles.related}>
      <h2 id="related-courses">{t("related")}</h2>
      <CourseGrid courses={data.items} level={3} />
    </section>
  );
}
