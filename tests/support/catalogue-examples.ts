import type { Batch, CatalogueOptions, CourseDetail, CourseSummary } from "../../src/contracts/catalogue";
import type { ContentDraft, CourseDraft } from "../../src/contracts/publishing";
import type { Article, Faq, PublicPage, Review, Tutor } from "../../src/contracts/site-content";
import type { Locale } from "../../src/i18n/locales";

/**
 * Made-up courses, people and words that both sides test with. None is from the demo or from a real person.
 * The drafts are what staff save. The rest is what a visitor must then get, in each language.
 * Tests must not change them.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const exampleIds = {
  algebra: uuid(101),
  cells: uuid(102),
  essay: uuid(103),
  tutor: uuid(201),
  batch: uuid(301),
  faq: uuid(401),
  review: uuid(501),
};

export const algebraDraft: CourseDraft = {
  slug: "example-algebra-s6",
  title: { en: "Example algebra for S6", "zh-HK": "中六代數示例課程" },
  summary: { en: "A made-up course about equations.", "zh-HK": "關於方程的虛構課程。" },
  description: {
    en: [
      { kind: "heading", text: "Who it is for" },
      { kind: "paragraph", text: "Made-up students who like equations." },
      { kind: "list", items: ["Short lessons", "Clear steps"] },
    ],
    "zh-HK": [
      { kind: "heading", text: "適合對象" },
      { kind: "paragraph", text: "喜歡方程的虛構學生。" },
      { kind: "list", items: ["短課堂", "清晰步驟"] },
    ],
  },
  type: "fullSyllabus",
  subject: "mathematics",
  forms: ["s6", "repeater"],
  examYear: 2027,
  teachingLanguage: "chinese",
  examLanguage: "english",
  tutors: [exampleIds.tutor],
  price: { amountCents: 63_000, currency: "HKD" },
  accessDays: 365,
  artwork: "mathematics",
  includes: ["videoLessons", "notes"],
  objectives: [{ en: "Solve a quadratic equation.", "zh-HK": "解二次方程。" }],
  modules: [
    {
      id: uuid(1),
      title: { en: "Quadratic equations", "zh-HK": "二次方程" },
      lessons: [
        { id: uuid(11), title: { en: "Factorising", "zh-HK": "因式分解" }, minutes: 45 },
        { id: uuid(12), title: { en: "The formula", "zh-HK": "求根公式" }, minutes: 50 },
      ],
    },
    {
      id: uuid(2),
      title: { en: "Inequalities", "zh-HK": "不等式" },
      lessons: [{ id: uuid(21), title: { en: "On a number line", "zh-HK": "數線表示法" }, minutes: 40 }],
    },
  ],
  faqs: [
    {
      question: { en: "Do I need a calculator?", "zh-HK": "需要計算機嗎？" },
      answer: { en: "Yes, for the second module.", "zh-HK": "第二單元需要。" },
    },
  ],
  bundledCourses: [],
};

/** Just created. It can be saved like this and cannot be submitted. */
export const emptyDraft: CourseDraft = {
  ...algebraDraft,
  slug: null,
  title: { en: "", "zh-HK": "未完成的課程" },
  summary: { en: "", "zh-HK": "" },
  description: { en: [], "zh-HK": [] },
  forms: [],
  examYear: null,
  tutors: [],
  price: null,
  accessDays: null,
  artwork: "general",
  includes: [],
  objectives: [],
  modules: [],
  faqs: [],
};

export const contentDrafts: { [Kind in "pages" | "articles" | "faqs" | "tutors" | "batches" | "reviews"]: ContentDraft<Kind> } = {
  pages: {
    key: "about",
    title: { en: "About this example", "zh-HK": "關於此示例" },
    summary: { en: "A made-up page.", "zh-HK": "虛構頁面。" },
    body: {
      en: [
        { kind: "paragraph", text: "It exists only in tests." },
        { kind: "link", text: "See the courses", href: "/en/courses" },
      ],
      "zh-HK": [
        { kind: "paragraph", text: "只供測試使用。" },
        { kind: "link", text: "查看課程", href: "/zh-HK/courses" },
      ],
    },
  },
  articles: {
    slug: "example-article",
    title: { en: "An example article", "zh-HK": "示例文章" },
    summary: { en: "A made-up summary.", "zh-HK": "虛構摘要。" },
    byline: { en: "Test Editor", "zh-HK": "測試編輯" },
    artwork: "general",
    body: { en: [{ kind: "paragraph", text: "Made-up words." }], "zh-HK": [{ kind: "paragraph", text: "虛構文字。" }] },
  },
  faqs: {
    topic: "courses",
    question: { en: "Is this course real?", "zh-HK": "這是真實課程嗎？" },
    answer: { en: [{ kind: "paragraph", text: "No." }], "zh-HK": [{ kind: "paragraph", text: "不是。" }] },
  },
  tutors: {
    slug: "example-tutor",
    name: { en: "Test Tutor", "zh-HK": "測試導師" },
    headline: { en: "Teaches made-up courses", "zh-HK": "教授虛構課程" },
    bio: { en: [{ kind: "paragraph", text: "Not a real person." }], "zh-HK": [{ kind: "paragraph", text: "並非真人。" }] },
    subjects: ["mathematics"],
  },
  batches: {
    courseId: exampleIds.algebra,
    title: { en: "Example spring batch", "zh-HK": "春季示例班" },
    timetable: { en: "Saturdays, 10:00 to 12:00", "zh-HK": "逢星期六上午十時至十二時" },
    startsAt: "2027-03-06T02:00:00Z",
    enrolmentClosesAt: "2027-03-05T15:59:00Z",
    places: 24,
  },
  reviews: {
    displayName: "測試學生",
    language: "zh-HK",
    quote: "這是虛構的評語。",
    stars: 4,
    courseId: exampleIds.algebra,
    permission: "Made up for tests, so nobody had to agree.",
  },
};

const subjects = {
  mathematics: { en: "Mathematics", "zh-HK": "數學" },
  biology: { en: "Biology", "zh-HK": "生物" },
  "chinese-language": { en: "Chinese Language", "zh-HK": "中國語文" },
};
const subject = (key: keyof typeof subjects, locale: Locale) => ({ key, name: subjects[key][locale] });
const tutorName = (locale: Locale) => ({ slug: "example-tutor", name: contentDrafts.tutors.name[locale] });

function algebraSummary(locale: Locale): CourseSummary {
  return {
    id: exampleIds.algebra,
    slug: "example-algebra-s6",
    title: algebraDraft.title[locale],
    summary: algebraDraft.summary[locale],
    type: "fullSyllabus",
    subject: subject("mathematics", locale),
    forms: ["s6", "repeater"],
    examYear: 2027,
    teachingLanguage: "chinese",
    examLanguage: "english",
    tutors: [tutorName(locale)],
    price: { amountCents: 63_000, currency: "HKD" },
    artwork: "mathematics",
    lessonCount: 3,
    enrolment: "notOpenYet",
  };
}

/** Three published courses, newest first. */
export function exampleCourses(locale: Locale): CourseSummary[] {
  const algebra = algebraSummary(locale);
  return [
    algebra,
    {
      ...algebra,
      id: exampleIds.cells,
      slug: "example-cells",
      title: { en: "Example cells crash course", "zh-HK": "細胞速成示例班" }[locale],
      summary: { en: "A made-up course about cells.", "zh-HK": "關於細胞的虛構課程。" }[locale],
      type: "crashCourse",
      subject: subject("biology", locale),
      forms: ["s5"],
      examYear: null,
      teachingLanguage: "english",
      tutors: [],
      price: { amountCents: 48_050, currency: "HKD" },
      artwork: "biology",
      lessonCount: 1,
    },
    {
      ...algebra,
      id: exampleIds.essay,
      slug: "example-essay-marking",
      title: { en: "Example essay marking", "zh-HK": "作文批改示例" }[locale],
      summary: { en: "A made-up marking package.", "zh-HK": "虛構的批改套裝。" }[locale],
      type: "essayMarking",
      subject: subject("chinese-language", locale),
      forms: ["s4", "s5", "s6", "privateCandidate"],
      examLanguage: "chinese",
      price: { amountCents: 120_000, currency: "HKD" },
      artwork: "chinese",
      lessonCount: 2,
      enrolment: "closed",
    },
  ];
}

export function exampleBatch(locale: Locale): Batch {
  const { title, timetable } = contentDrafts.batches;
  return {
    id: exampleIds.batch,
    title: title[locale],
    course: { slug: "example-algebra-s6", title: algebraDraft.title[locale] },
    startsAt: "2027-03-06T02:00:00Z",
    enrolmentClosesAt: "2027-03-05T15:59:00Z",
    timetable: timetable[locale],
    places: 24,
    enrolment: "notOpenYet",
  };
}

/** What publishing `algebraDraft` shows on its page. */
export function exampleCourseDetail(locale: Locale): CourseDetail {
  return {
    ...algebraSummary(locale),
    description: algebraDraft.description[locale],
    objectives: algebraDraft.objectives.map((objective) => objective[locale]),
    modules: algebraDraft.modules.map(({ id, title, lessons }) => ({
      id,
      title: title[locale],
      lessons: lessons.map((lesson) => ({ ...lesson, title: lesson.title[locale] })),
    })),
    totalMinutes: 135,
    accessDays: 365,
    includes: ["videoLessons", "notes"],
    faqs: algebraDraft.faqs.map(({ question, answer }) => ({ question: question[locale], answer: answer[locale] })),
    bundledCourses: [],
    batches: [exampleBatch(locale)],
  };
}

export function exampleOptions(locale: Locale): CatalogueOptions {
  return {
    subjects: [
      { ...subject("chinese-language", locale), resultLevels: null },
      { ...subject("mathematics", locale), resultLevels: ["5**", "5*", "5", "4", "3", "2", "1", "U"] },
      { ...subject("biology", locale), resultLevels: null },
    ],
    tutors: [tutorName(locale)],
    examYears: [2027],
  };
}

export function examplePage(locale: Locale): PublicPage {
  const { key, title, summary, body } = contentDrafts.pages;
  return { key, title: title[locale], summary: summary[locale], body: body[locale], version: 1, updatedAt: "2026-12-26T09:00:00Z" };
}

export function exampleArticle(locale: Locale): Article {
  const { title, summary, byline, artwork, body } = contentDrafts.articles;
  return {
    slug: "example-article",
    title: title[locale],
    summary: summary[locale],
    byline: byline[locale],
    artwork,
    body: body[locale],
    publishedAt: "2026-12-26T09:00:00Z",
    updatedAt: "2026-12-26T09:00:00Z",
  };
}

export function exampleFaq(locale: Locale): Faq {
  const { topic, question, answer } = contentDrafts.faqs;
  return { id: exampleIds.faq, topic, question: question[locale], answer: answer[locale] };
}

export function exampleTutor(locale: Locale): Tutor {
  const { name, headline, bio } = contentDrafts.tutors;
  return {
    slug: "example-tutor",
    name: name[locale],
    headline: headline[locale],
    bio: bio[locale],
    subjects: [subject("mathematics", locale)],
  };
}

export function exampleReview(locale: Locale): Review {
  const { displayName, language, quote, stars } = contentDrafts.reviews;
  return {
    id: exampleIds.review,
    displayName,
    language,
    quote,
    stars,
    course: { slug: "example-algebra-s6", title: algebraDraft.title[locale] },
  };
}
