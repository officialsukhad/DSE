import { useLocale } from "next-intl";
import { practiceTopicsResponseSchema } from "../../contracts/assessment";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";

/** The subjects of the student's own courses, by name. Empty until they are known. */
export function useStudentSubjects(): { id: string; label: string }[] {
  const locale = useLocale();
  const { data } = useOwn(withQuery("/practice-topics", { locale }), practiceTopicsResponseSchema);
  return [...new Map((data?.items ?? []).map(({ subject, subjectName }) => [subject, subjectName]))].map(([id, label]) => ({ id, label }));
}
