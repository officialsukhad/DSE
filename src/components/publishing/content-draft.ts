import type { FieldError } from "../../contracts/api";
import type { Permission } from "../../contracts/permissions";
import {
  contentDraftSchemas,
  contentReadySchemas,
  orderedKinds,
  type ContentDraft,
  type ContentKind,
} from "../../contracts/publishing";
import type { Locale } from "../../i18n/locales";
import type { Translate } from "../identity/failure-wording";
import { draftInput, shownIn, type FormOf } from "./form-values";
import { contentFieldName, problemsOf, refusedProblems, type Problem } from "./problems";

export type ContentForm<Kind extends ContentKind = ContentKind> = FormOf<ContentDraft<Kind>>;

/** Who may write each kind, as in docs/contracts/s03-publishing.md. */
export const editPermission = {
  pages: "page.edit",
  articles: "article.edit",
  faqs: "faq.edit",
  tutors: "page.edit",
  batches: "batch.manage",
  reviews: "review.moderate",
} as const satisfies Record<ContentKind, Permission>;

/** Who may also change the order. */
const orderPermission: Readonly<Partial<Record<ContentKind, Permission>>> = {
  tutors: "page.publish",
  faqs: "faq.edit",
  reviews: "review.moderate",
};
export const canOrder = (kind: ContentKind, permissions: readonly Permission[]) =>
  orderedKinds.some((ordered) => ordered === kind) && permissions.includes(orderPermission[kind]!);

const nothing = { en: "", "zh-HK": "" };
const noBlocks = { en: [], "zh-HK": [] };

/** What a new item starts with. The fixed pages always exist. */
export const emptyContent: { [Kind in Exclude<ContentKind, "pages">]: ContentDraft<Kind> } = {
  articles: { slug: null, title: nothing, summary: nothing, byline: nothing, artwork: "general", body: noBlocks },
  faqs: { topic: "courses", question: nothing, answer: noBlocks },
  tutors: { slug: null, name: nothing, headline: nothing, bio: noBlocks, subjects: [] },
  batches: { courseId: null, title: nothing, timetable: nothing, startsAt: null, enrolmentClosesAt: null, places: null },
  reviews: { displayName: "", language: "zh-HK", quote: "", stars: 5, courseId: null, permission: "" },
};

const blockFields: Record<ContentKind, readonly string[]> = {
  pages: ["body"],
  articles: ["body"],
  faqs: ["answer"],
  tutors: ["bio"],
  batches: [],
  reviews: [],
};
const reading = (t: Translate, kind: ContentKind) => ({ t, describe: contentFieldName, blocks: blockFields[kind] });

export function checkContent(
  t: Translate,
  kind: ContentKind,
  form: object,
): { content: ContentDraft<ContentKind> } | { problems: Problem[] } {
  const input = draftInput(form, blockFields[kind]);
  const parsed = contentDraftSchemas[kind].safeParse(input);
  return parsed.success ? { content: parsed.data } : { problems: problemsOf(parsed.error, input, reading(t, kind)) };
}

/** What an item still needs before it can be published. The server checks the same. */
export function missingFromContent(t: Translate, kind: ContentKind, content: ContentDraft<ContentKind>): Problem[] {
  const parsed = contentReadySchemas[kind].safeParse(content);
  const problems = parsed.success ? [] : problemsOf(parsed.error, content, reading(t, kind));
  const add = (path: string[], message: string) => {
    const name = path.join(".");
    if (!problems.some((problem) => problem.name === name)) problems.push({ name, label: contentFieldName(t, path), message });
  };
  if ("key" in content && content.key !== "home" && content.key !== "announcement") {
    for (const language of ["en", "zh-HK"] as const) {
      if (content.body[language].length === 0) add(["body", language], t("form.required"));
    }
  }
  if ("startsAt" in content && content.startsAt && content.enrolmentClosesAt) {
    if (Date.parse(content.enrolmentClosesAt) > Date.parse(content.startsAt)) add(["enrolmentClosesAt"], t("content.closesLate"));
  }
  return problems;
}

export const refusedContent = (t: Translate, kind: ContentKind, fields: readonly FieldError[]) =>
  refusedProblems(fields, reading(t, kind));

/** What an item is called: its title, name or question. */
export function contentName(locale: Locale, content: ContentDraft<ContentKind>): string {
  if ("displayName" in content) return content.displayName;
  if ("question" in content) return shownIn(locale, content.question);
  return shownIn(locale, "name" in content ? content.name : content.title);
}
