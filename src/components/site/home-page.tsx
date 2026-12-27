"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  batchesResponseSchema,
  catalogueOptionsSchema,
  coursesResponseSchema,
  type CourseSummary,
  type CourseType,
} from "../../contracts/catalogue";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import {
  articlesResponseSchema,
  faqsResponseSchema,
  publicPageSchema,
  reviewsResponseSchema,
  tutorsResponseSchema,
  type PublicPage,
} from "../../contracts/site-content";
import { BannerPlace } from "../campaigns/banner-place";
import { CourseGrid } from "../catalogue/course-card";
import { shownPrice } from "../catalogue/format";
import { usePublicList, usePublicRead, withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { failureWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { Skeleton } from "../states/loading";
import { StateMessage } from "../states/state-message";
import { ArticleCard } from "./article-card";
import { BatchCard } from "./batch-card";
import { FaqItem } from "./faq-item";
import { HeroDrawing } from "./hero-drawing";
import { ReviewCarousel } from "./review-carousel";
import styles from "./site.module.css";
import { TutorCard } from "./tutor-card";

const few = "3";

type HomePageProps = {
  /** What the server read. Null when it could not, and the browser then asks. `missing` when it is not published. */
  hero: PublicPage | "missing" | null;
  announcement: PublicPage | "missing" | null;
};

/**
 * P04. Each part shows only what is published, and is left out while there is nothing.
 * A part that cannot be read is left out too, except the courses, which say what went wrong.
 */
export function HomePage({ hero, announcement }: HomePageProps) {
  return (
    <div className={styles.home}>
      <BannerPlace place="strip" fallback={<Announcement given={announcement} />} />
      <Hero given={hero} />
      <BannerPlace place="homeTop" />
      <Subjects />
      <HomeCourses />
      <Batches />
      <OneType type="digitalNotes" title="notes" destination="digitalNotes" />
      <OneType type="mockExamSeries" title="mocks" destination="mockTests" />
      <Tutors />
      <Articles />
      <Reviews />
      <Faqs />
    </div>
  );
}

function useHomePart(key: "home" | "announcement", given: PublicPage | "missing" | null) {
  const locale = useLocale();
  const read = usePublicRead(given ? null : withQuery(`/pages/${key}`, { locale }), publicPageSchema);
  return given === "missing" ? null : (given ?? read.data);
}

function Announcement({ given }: { given: PublicPage | "missing" | null }) {
  const t = useTranslations("site");
  const page = useHomePart("announcement", given);
  if (!page) return null;
  return (
    <aside aria-label={t("announcement")} className={styles.announcement}>
      <strong>{page.title}</strong> <span>{page.summary}</span>
    </aside>
  );
}

/** Until staff publish their own words, it says only what the site is. */
function Hero({ given }: { given: PublicPage | "missing" | null }) {
  const t = useTranslations();
  const locale = useLocale();
  const page = useHomePart("home", given);
  return (
    <div className={styles.hero}>
      <div className={styles.heroText}>
        <h1>{page?.title ?? t("brand.name")}</h1>
        <p>{page?.summary ?? t("brand.tagline")}</p>
        <Link href={destinationPath(locale, "public", "courses")} className={styles.mainLink}>
          {t("site.exploreCourses")}
        </Link>
      </div>
      <HeroDrawing className={styles.heroDrawing} />
    </div>
  );
}

type HomeSectionProps = {
  title: string;
  /** Where the whole list is. */
  all?: string;
  children: ReactNode;
};

function HomeSection({ title, all, children }: HomeSectionProps) {
  const t = useTranslations("site");
  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        <h2>{title}</h2>
        {all && (
          <Link href={all} aria-label={t("viewAllNamed", { section: title })}>
            {t("viewAll")}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Subjects() {
  const t = useTranslations("site");
  const locale = useLocale();
  const courses = destinationPath(locale, "public", "courses");
  const { data, isLoading } = usePublicRead(withQuery("/catalogue/options", { locale }), catalogueOptionsSchema);
  if (isLoading) return <Skeleton height="7rem" />;
  if (!data?.subjects.length) return null;
  return (
    <HomeSection title={t("subjects")}>
      <ul className={styles.subjects}>
        {data.subjects.map(({ key, name }) => (
          <li key={key}>
            <Link href={withQuery(courses as `/${string}`, { subject: key })}>{name}</Link>
          </li>
        ))}
      </ul>
    </HomeSection>
  );
}

/** What a Super admin chose for this page. The newest courses, while nothing is chosen or the choice cannot be read. */
function HomeCourses() {
  const t = useTranslations();
  const locale = useLocale();
  const { data, isLoading } = usePublicRead(withQuery("/courses", { locale, sort: "featured", limit: "12" }), coursesResponseSchema);
  if (isLoading) return <Skeleton height="24rem" />;
  if (!data?.items.length) return <NewestCourses />;
  return (
    <HomeSection title={t("site.featured")} all={destinationPath(locale, "public", "courses")}>
      <CourseGrid courses={data.items} level={3} />
    </HomeSection>
  );
}

function NewestCourses() {
  const t = useTranslations();
  const locale = useLocale();
  const { data, failure, isLoading, retry } = usePublicRead(withQuery("/courses", { locale, limit: few }), coursesResponseSchema);
  if (isLoading) return <Skeleton height="24rem" />;
  if (!data?.items.length && !failure) return null;
  return (
    <HomeSection title={t("site.newest")} all={destinationPath(locale, "public", "courses")}>
      {data ? (
        <CourseGrid courses={data.items} level={3} />
      ) : (
        failure && (
          <StateMessage
            kind="error"
            {...failureWording(t, failure)}
            actions={
              <Button variant="outline" onPress={retry}>
                {t("action.tryAgain")}
              </Button>
            }
          />
        )
      )}
    </HomeSection>
  );
}

function Batches() {
  const t = useTranslations("site");
  const locale = useLocale();
  const { items, hasMore, isAdding, showMore, moreFailure } = usePublicList(
    withQuery("/batches", { locale, limit: few }),
    batchesResponseSchema,
  );
  if (!items?.length) return null;
  return (
    <HomeSection title={t("batches")}>
      <div className={styles.cards}>
        {items.map((batch) => (
          <BatchCard key={batch.id} batch={batch} />
        ))}
      </div>
      <FormProblem failure={moreFailure} waitSeconds={0} />
      {hasMore && (
        <div>
          <Button variant="outline" isBusy={isAdding} onPress={() => void showMore()}>
            {t("moreBatches")}
          </Button>
        </div>
      )}
    </HomeSection>
  );
}

type OneTypeProps = { type: CourseType; title: "notes" | "mocks"; destination: "digitalNotes" | "mockTests" };

/** Notes and mock tests are courses like any other: paid, with nothing to open from here. */
function OneType({ type, title, destination }: OneTypeProps) {
  const t = useTranslations("site");
  const locale = useLocale();
  const { data } = usePublicRead(withQuery("/courses", { locale, type, limit: few }), coursesResponseSchema);
  if (!data?.items.length) return null;
  return (
    <HomeSection title={t(title)} all={destinationPath(locale, "public", destination)}>
      <ul className={styles.rows}>
        {data.items.map((course) => (
          <CourseRow key={course.id} course={course} />
        ))}
      </ul>
    </HomeSection>
  );
}

function CourseRow({ course }: { course: CourseSummary }) {
  const locale = useLocale();
  return (
    <li>
      <div>
        <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: course.slug })}>{course.title}</Link>
        <p className={styles.note}>{course.subject.name}</p>
      </div>
      <strong>{shownPrice(locale, course.price)}</strong>
    </li>
  );
}

function Tutors() {
  const t = useTranslations("site");
  const locale = useLocale();
  const { data } = usePublicRead(withQuery("/tutors", { locale, limit: few }), tutorsResponseSchema);
  if (!data?.items.length) return null;
  return (
    <HomeSection title={t("tutors")} all={destinationPath(locale, "public", "ourTutors")}>
      <div className={styles.cards}>
        {data.items.map((tutor) => (
          <TutorCard key={tutor.slug} tutor={tutor} level={3} />
        ))}
      </div>
    </HomeSection>
  );
}

function Articles() {
  const t = useTranslations("site");
  const locale = useLocale();
  const { data } = usePublicRead(withQuery("/articles", { locale, limit: few }), articlesResponseSchema);
  if (!data?.items.length) return null;
  return (
    <HomeSection title={t("articles")} all={destinationPath(locale, "public", "insights")}>
      <div className={styles.cards}>
        {data.items.map((article) => (
          <ArticleCard key={article.slug} article={article} level={3} />
        ))}
      </div>
    </HomeSection>
  );
}

function Reviews() {
  const t = useTranslations("site");
  const locale = useLocale();
  const { data } = usePublicRead(withQuery("/reviews", { locale, limit: "8" }), reviewsResponseSchema);
  if (!data?.items.length) return null;
  return (
    <HomeSection title={t("reviews")}>
      <ReviewCarousel reviews={data.items} />
    </HomeSection>
  );
}

function Faqs() {
  const t = useTranslations("site");
  const locale = useLocale();
  const { data } = usePublicRead(withQuery("/faqs", { locale, limit: "4" }), faqsResponseSchema);
  if (!data?.items.length) return null;
  return (
    <HomeSection title={t("faqs")} all={linkedPagePath(locale, "help")}>
      <div className={styles.faqs}>
        {data.items.map((faq) => (
          <FaqItem key={faq.id} faq={faq} />
        ))}
      </div>
    </HomeSection>
  );
}
