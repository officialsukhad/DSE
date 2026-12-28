import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { practiceTopicsResponseSchema } from "../../contracts/assessment";
import { courseDetailSchema } from "../../contracts/catalogue";
import { ownedCoursesResponseSchema } from "../../contracts/commerce";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import { callApi } from "../identity/api-client";

type Subject = { id: string; label: string };

/**
 * The subjects of the student's own open courses, by name. Empty until they are known.
 * Those with practice questions come in one reply. A course without any names its subject only on its public page.
 */
export function useStudentSubjects(): Subject[] {
  const locale = useLocale();
  const { data } = useOwn(withQuery("/practice-topics", { locale }), practiceTopicsResponseSchema);
  const courses = useOwn(withQuery("/my-courses", { locale }), ownedCoursesResponseSchema).data;
  const slugs = (courses?.items ?? []).flatMap(({ slug, state }) => (slug && state === "active" ? [slug] : [])).join(" ");
  const [taught, setTaught] = useState<Subject[]>([]);
  useEffect(() => {
    if (!slugs) return;
    const stop = new AbortController();
    void Promise.all(
      slugs.split(" ").map((slug) => callApi({ method: "GET", path: withQuery(`/courses/${slug}`, { locale }), reply: courseDetailSchema, signal: stop.signal })),
    ).then((replies) => {
      if (stop.signal.aborted) return;
      setTaught(replies.flatMap((reply) => (reply.ok ? [{ id: reply.data.subject.key, label: reply.data.subject.name }] : [])));
    });
    return () => stop.abort();
  }, [slugs, locale]);
  const practised = (data?.items ?? []).map(({ subject, subjectName }) => ({ id: subject, label: subjectName }));
  return [...new Map([...practised, ...taught].map((one) => [one.id, one])).values()];
}
