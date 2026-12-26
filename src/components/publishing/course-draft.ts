import type { FieldError } from "../../contracts/api";
import { courseDraftSchema, courseReadySchema, type CourseDraft } from "../../contracts/publishing";
import type { Translate } from "../identity/failure-wording";
import { draftInput, type FormOf } from "./form-values";
import { courseFieldName, problemsOf, refusedProblems, type Problem } from "./problems";

export type CourseForm = FormOf<CourseDraft>;

const reading = (t: Translate) => ({ t, describe: courseFieldName, blocks: ["description"] });

/** The draft to save, or what is wrong in it. */
export function checkCourse(t: Translate, form: CourseForm): { content: CourseDraft } | { problems: Problem[] } {
  const input = draftInput(form, ["description"]);
  // Only a bundle has courses in it.
  if (form.type !== "bundle") input.bundledCourses = [];
  const parsed = courseDraftSchema.safeParse(input);
  return parsed.success ? { content: parsed.data } : { problems: problemsOf(parsed.error, input, reading(t)) };
}

/** What a course still needs before it can be sent for approval. */
export function missingFromCourse(t: Translate, content: CourseDraft): Problem[] {
  const parsed = courseReadySchema.safeParse(content);
  const problems = parsed.success ? [] : problemsOf(parsed.error, content, reading(t));
  // The schema looks at these two only once everything else is right. The tutor should see all of it at once.
  const isBundle = content.type === "bundle";
  const name = isBundle ? "bundledCourses" : "modules";
  if (content[name].length < (isBundle ? 2 : 1) && !problems.some((problem) => problem.name === name)) {
    problems.push({ name, label: courseFieldName(t, [name]), message: t("form.required") });
  }
  return problems;
}

export const refusedCourse = (t: Translate, fields: readonly FieldError[]) => refusedProblems(fields, reading(t));

export const courseTabs = ["basics", "text", "outline", "questions"] as const;
export type CourseTab = (typeof courseTabs)[number];

/** Which part of the form has this field. */
export function tabOfField(name: string): CourseTab {
  const [field] = name.split(".");
  if (field === "summary" || field === "description" || field === "objectives") return "text";
  if (field === "modules") return "outline";
  return field === "faqs" ? "questions" : "basics";
}
