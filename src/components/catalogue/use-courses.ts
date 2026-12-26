import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { courseDetailSchema, type CourseDetail } from "../../contracts/catalogue";
import type { Locale } from "../../i18n/locales";
import { callApi, type Failure } from "../identity/api-client";
import { withQuery } from "./public-read";

export const coursePath = (slug: string, locale: Locale) => withQuery(`/courses/${encodeURIComponent(slug)}`, { locale });

type Loaded = { key: string; courses: CourseDetail[]; hasMissing: boolean; failure: Failure | null };

/** Reads a few courses by their addresses, in that order. One that is gone is left out. */
export function useCourses(slugs: readonly string[]) {
  const locale = useLocale();
  const [attempt, setAttempt] = useState(0);
  const names = slugs.join(",");
  const key = `${attempt} ${locale} ${names}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!names) return;
    const stop = new AbortController();
    const reads = names
      .split(",")
      .map((slug) => callApi({ method: "GET", path: coursePath(slug, locale), reply: courseDetailSchema, signal: stop.signal }));
    void Promise.all(reads).then((results) => {
      if (stop.signal.aborted) return;
      const failures = results.flatMap((result) => (result.ok ? [] : [result.failure]));
      setLoaded({
        key,
        courses: results.flatMap((result) => (result.ok ? [result.data] : [])),
        hasMissing: failures.some(({ code }) => code === "NOT_FOUND"),
        failure: failures.find(({ code }) => code !== "NOT_FOUND") ?? null,
      });
    });
    return () => stop.abort();
  }, [key, names, locale]);

  const current = names === "" ? { courses: [], hasMissing: false, failure: null } : loaded?.key === key ? loaded : null;
  return {
    courses: current?.courses ?? [],
    hasMissing: current?.hasMissing ?? false,
    failure: current?.failure ?? null,
    isLoading: current === null,
    retry: () => setAttempt((count) => count + 1),
  };
}
