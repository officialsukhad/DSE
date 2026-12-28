"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { coursesResponseSchema, maximumCompared, type CourseSummary, type CourseType } from "../../contracts/catalogue";
import { linkedPagePath } from "../../contracts/routes";
import { BannerPlace } from "../campaigns/banner-place";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { failureWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { StateMessage } from "../states/state-message";
import styles from "./catalogue.module.css";
import { CatalogueFilters } from "./catalogue-filters";
import { clearCompared, comparedQuery, setCompared, useCompared } from "./compared";
import { CourseGrid } from "./course-card";
import { CoursesLoading } from "./courses-loading";
import { changeFilters, filtersQuery, readFilters, type CourseFilters } from "./course-filters";
import { usePublicList, withQuery } from "./public-read";
import { recentCourses, useRecent } from "./recent";
import { useCourses } from "./use-courses";

type CataloguePageProps = {
  title: string;
  intro: string;
  /** For the pages that show one type only, such as Digital Notes. */
  onlyType?: CourseType;
};

/** P06. The filters stand in the page's address, so a link, a reload, Back and a change of language keep them. */
export function CataloguePage({ title, intro, onlyType }: CataloguePageProps) {
  const t = useTranslations();
  const locale = useLocale();
  const params = useSearchParams();
  const chosen = changeFilters(readFilters(params), onlyType ? { type: "" } : {});
  const filters = changeFilters(chosen, onlyType ? { type: onlyType } : {});
  const list = usePublicList(withQuery("/courses", { locale, ...filters }), coursesResponseSchema);
  const results = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [clearings, setClearings] = useState(0);

  /** The address may be newer than this render, so the change is made to the address itself. */
  const change = (part: CourseFilters, { isTyping = false } = {}) => {
    const next = filtersQuery(changeFilters(readFilters(new URLSearchParams(location.search)), part));
    if (next === filtersQuery(readFilters(new URLSearchParams(location.search)))) return;
    // Going back undoes one choice, not one letter.
    if (isTyping) history.replaceState(null, "", location.pathname + next);
    else history.pushState(null, "", location.pathname + next);
  };
  const clear = () => {
    history.pushState(null, "", location.pathname);
    setClearings((count) => count + 1);
    // The pressed button is gone now.
    requestAnimationFrame(() => page.current?.querySelector("input")?.focus());
  };
  // The new courses follow the last one, so the keyboard continues with the first of them.
  const continueFrom = useRef<number | null>(null);
  const shown = list.items?.length ?? 0;
  useEffect(() => {
    const first = continueFrom.current;
    if (first === null || shown <= first) return;
    continueFrom.current = null;
    results.current?.querySelectorAll<HTMLElement>("article h2 a")[first]?.focus();
  }, [shown]);
  const showMore = () => {
    continueFrom.current = shown;
    void list.showMore();
  };

  // While newer results load, the last ones stay, dimmed, so the page does not jump.
  const courses = list.items ?? (list.isLoading ? list.previous?.items : null) ?? null;
  const hasFilters = Object.keys(changeFilters(chosen, { sort: "" })).length > 0;
  return (
    <div ref={page} className={styles.page}>
      <div className={styles.heading}>
        <h1>{title}</h1>
        <p>{intro}</p>
      </div>
      <BannerPlace place={onlyType === "digitalNotes" ? "notes" : onlyType === "mockExamSeries" ? "mockTests" : "catalogue"} />
      <CatalogueFilters key={clearings} filters={chosen} hasType={!onlyType} onChange={change} />
      <div className={styles.summary}>
        <p role="status">{list.items && t("catalogue.resultsShown", { count: list.items.length })}</p>
        {Object.keys(chosen).length > 0 && (
          <Button variant="outline" onPress={clear}>
            {t("action.clearFilters")}
          </Button>
        )}
      </div>
      {list.failure ? (
        <StateMessage
          kind="error"
          {...failureWording(t, list.failure)}
          actions={
            <Button variant="outline" onPress={list.retry}>
              {t("action.tryAgain")}
            </Button>
          }
        />
      ) : courses === null ? (
        <CoursesLoading onRetry={list.retry} />
      ) : courses.length === 0 ? (
        <StateMessage
          kind="empty"
          title={t(hasFilters ? "state.noResultsTitle" : "catalogue.noneYetTitle")}
          message={t(hasFilters ? "state.noResultsMessage" : "catalogue.noneYet")}
        />
      ) : (
        <div ref={results} aria-busy={list.isLoading} className={list.isLoading ? styles.dimmed : undefined}>
          <CourseGrid courses={courses} extra={(course) => <CompareChoice course={course} />} />
        </div>
      )}
      <FormProblem failure={list.moreFailure} waitSeconds={0} />
      {list.hasMore && (
        <div className={styles.more}>
          <Button variant="outline" isBusy={list.isAdding} onPress={showMore}>
            {t("catalogue.showMore")}
          </Button>
        </div>
      )}
      <CompareBar />
      <RecentCourses />
    </div>
  );
}

function CompareChoice({ course: { slug, title } }: { course: CourseSummary }) {
  const t = useTranslations("course");
  const compared = useCompared();
  const isChosen = compared.includes(slug);
  return (
    <div className={styles.choice}>
      <Checkbox
        isSelected={isChosen}
        isDisabled={!isChosen && compared.length >= maximumCompared}
        onChange={(isSelected) => setCompared(slug, isSelected)}
        label={
          <>
            {t("compare")}
            <span className={styles.hidden}> {title}</span>
          </>
        }
      />
    </div>
  );
}

/** Stays in view while courses are being chosen. */
function CompareBar() {
  const t = useTranslations("catalogue");
  const locale = useLocale();
  const compared = useCompared();
  if (compared.length === 0) return null;
  return (
    <div className={styles.compareBar}>
      {compared.length > 1 ? (
        <Link href={linkedPagePath(locale, "compare") + comparedQuery(compared)}>{t("compareSelected", { count: compared.length })}</Link>
      ) : (
        <p>{t("compareHint", { count: maximumCompared })}</p>
      )}
      <Button onPress={clearCompared}>{t("clearCompared")}</Button>
    </div>
  );
}

/** Kept in this browser only. A course that was withdrawn since is left out. */
function RecentCourses() {
  const t = useTranslations("catalogue");
  const slugs = useRecent(recentCourses);
  const { courses } = useCourses(slugs.slice(0, 4));
  if (courses.length === 0) return null;
  return (
    <section aria-labelledby="recent-courses" className={styles.recent}>
      <div className={styles.summary}>
        <h2 id="recent-courses">{t("recentTitle")}</h2>
        <Button onPress={() => recentCourses.clear()}>{t("clearRecent")}</Button>
      </div>
      <CourseGrid courses={courses} level={3} />
    </section>
  );
}
