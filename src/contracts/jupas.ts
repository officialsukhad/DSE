import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema, localeQuerySchema } from "./catalogue";
import { versionSchema } from "./materials";
import { dseLevels, examYearSchema, officialSourceSchema, releaseShape } from "./planner";

/** Programmes, their rules and a student's own choices. Nothing here promises a place. The rules are in docs/contracts/s08-s13-operations.md. */

const id = z.uuid();
const text = z.string().min(1);
const bothLanguages = (max: number) => z.strictObject({ en: lineSchema(max), "zh-HK": lineSchema(max) });
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;
export const programmeCodeSchema = z.string().regex(/^JS\d{4}$/);

/**
 * The subjects of the examination, which are not the subjects we teach. `m1m2` is the extended part of Mathematics.
 * Applied Learning and other languages keep the name the student types.
 */
export const dseSubjects = [
  "chinese", "english", "mathematics", "m1m2", "citizenship", "biology", "chemistry", "physics", "economics", "geography", "history",
  "chineseHistory", "chineseLiterature", "englishLiterature", "ethics", "bafs", "ict", "designTechnology", "healthSocialCare",
  "technologyLiving", "tourism", "visualArts", "music", "physicalEducation", "appliedLearning", "otherLanguage",
] as const;
export type DseSubject = (typeof dseSubjects)[number];
/** Whole hundredths, so 1.5 times is 150 and a 5** worth 8.5 is 850. No rounding is hidden in a fraction. */
const hundredthsSchema = z.int().min(0).max(10_000);

/** One line of what a programme asks for. All must be met. */
export const requirementSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("level"), subject: z.enum(dseSubjects), atLeast: z.enum(dseLevels) }),
  /** Citizenship and Social Development. */
  z.strictObject({ kind: z.literal("attained") }),
  /** Such as two electives at 3, or one of Biology and Chemistry at 4. An empty list is any elective. */
  z.strictObject({ kind: z.literal("oneOf"), count: z.int().min(1).max(4), subjects: z.array(z.enum(dseSubjects)).max(20).refine(noRepeats), atLeast: z.enum(dseLevels) }),
]);
export type Requirement = z.infer<typeof requirementSchema>;

/**
 * How a score is counted. Each step takes the best subjects that no earlier step took, so
 * "1.5 x English + best 4 + 0.2 x next best" is three steps. An empty list is any subject.
 */
export const scoreRuleSchema = z.strictObject({
  points: z.partialRecord(z.enum(dseLevels), hundredthsSchema),
  steps: z.array(z.strictObject({ count: z.int().min(1).max(8), subjects: z.array(z.enum(dseSubjects)).max(26).refine(noRepeats), weight: hundredthsSchema })).min(1).max(12),
  /** Multiplies a subject wherever it counts. */
  weights: z.partialRecord(z.enum(dseSubjects), hundredthsSchema),
  /** Subjects that never count, such as Citizenship. */
  excluded: z.array(z.enum(dseSubjects)).refine(noRepeats),
});
export type ScoreRule = z.infer<typeof scoreRuleSchema>;

const programmeShape = {
  code: programmeCodeSchema,
  title: bothLanguages(300),
  institution: bothLanguages(200),
  /** A broad area, for filtering. */
  area: z.enum(["arts", "business", "design", "education", "engineering", "health", "law", "science", "socialSciences", "other"]),
  requirements: z.array(requirementSchema).max(15),
  /** Null when it is unclear or cannot be written this way. The page then says to read the source. */
  scoreRule: scoreRuleSchema.nullable(),
  /** What the institution published about an earlier year, in its own scale. Never worked out by us. */
  earlierScores: z.array(z.strictObject({ year: z.int().min(2020).max(2040), kind: z.enum(["median", "lowerQuartile", "average", "expected"]), score: hundredthsSchema })).max(12),
  source: officialSourceSchema,
};

// ---- The student ----

const inOneLanguage = { title: text, institution: text };
/** `GET /jupas/programmes?locale=`. Empty with `data` null while no reviewed data is published. */
export const programmesQuerySchema = pageQuerySchema.extend({
  ...localeQuerySchema.shape,
  q: lineSchema(100).min(2).optional(),
  institution: lineSchema(200).min(1).optional(),
  area: programmeShape.area.optional(),
  saved: z.stringbool().default(false),
});
export const dataReleaseSchema = z.strictObject({ year: examYearSchema, number: z.int().positive(), publishedAt: z.iso.datetime() });
export const programmeSummarySchema = z.strictObject({ ...inOneLanguage, code: programmeCodeSchema, area: programmeShape.area, isSaved: z.boolean() });
export type ProgrammeSummary = z.infer<typeof programmeSummarySchema>;
export const programmesResponseSchema = pageSchema(programmeSummarySchema).extend({
  data: dataReleaseSchema.nullable(),
  institutions: z.array(text).max(30),
});
/** `GET /jupas/programmes/{code}?locale=` */
export const programmeSchema = z.strictObject({ ...programmeShape, ...inOneLanguage, isSaved: z.boolean(), data: dataReleaseSchema });
export type Programme = z.infer<typeof programmeSchema>;

/** They have scales of their own, which each institution counts in its own way. They are listed by name and never counted. */
const uncounted: readonly DseSubject[] = ["appliedLearning", "otherLanguage"];
export const gradeSchema = z
  .strictObject({
    subject: z.enum(dseSubjects),
    /** For Citizenship, `1` means attained. Null for the two that are not counted. */
    level: z.enum(dseLevels).nullable(),
    /** Which Applied Learning course or language. Null for every other subject. */
    name: lineSchema(100).min(1).nullable(),
  })
  .refine(({ subject, level }) => uncounted.includes(subject) === (level === null), { path: ["level"] })
  .refine(({ subject, name }) => uncounted.includes(subject) === (name !== null), { path: ["name"] });
export const maximumChoices = 20;
export const checklistItems = ["account", "choices", "otherExperiences", "schoolReport", "fee", "documents", "interviews", "resultsDay"] as const;
/** `GET /jupas/plan`. The student's own, with `version` 0 while there is none. Only they can read it. */
export const jupasPlanSchema = z.strictObject({
  version: z.int().nonnegative(),
  scenarios: z
    .array(z.strictObject({ id, name: lineSchema(60).min(1), grades: z.array(gradeSchema).max(12) }))
    .max(5)
    .refine((list) => noRepeats(list.map(({ id: scenario }) => scenario))),
  /** In the student's own order. Code only: a programme that left the data is shown as such, and is not dropped. */
  choices: z.array(programmeCodeSchema).max(maximumChoices).refine(noRepeats),
  checklist: z.array(z.enum(checklistItems)).refine(noRepeats),
});
export type JupasPlan = z.infer<typeof jupasPlanSchema>;
/** `PUT /jupas/plan` */
export const saveJupasPlanRequestSchema = jupasPlanSchema;

/** `POST /jupas/comparisons?locale=`. Saves nothing. One scenario against up to 20 programmes. */
export const comparisonRequestSchema = z.strictObject({
  grades: z.array(gradeSchema).max(12),
  codes: z.array(programmeCodeSchema).min(1).max(maximumChoices).refine(noRepeats),
});
export const comparisonSchema = z.strictObject({
  data: dataReleaseSchema,
  items: z.array(
    z.strictObject({
      code: programmeCodeSchema,
      ...inOneLanguage,
      requirements: z.array(z.strictObject({ requirement: requirementSchema, isMet: z.boolean() })),
      /** Null when the programme has no rule we can count with, or grades are missing. */
      score: z
        .strictObject({
          total: z.int().nonnegative(),
          highest: z.int().positive(),
          counted: z.array(z.strictObject({ subject: z.enum(dseSubjects), points: z.int().nonnegative(), weight: hundredthsSchema })).max(12),
        })
        .nullable(),
      earlierScores: programmeShape.earlierScores,
      source: officialSourceSchema,
    }),
  ),
  notFound: z.array(programmeCodeSchema),
});
export type Comparison = z.infer<typeof comparisonSchema>;

// ---- Staff ----

/** `GET /managed-jupas`, and `GET /managed-jupas/{id}`. Its actions are in planner.ts. */
export const jupasReleaseSchema = z.strictObject({ ...releaseShape, programmes: z.int().nonnegative() });
export type JupasRelease = z.infer<typeof jupasReleaseSchema>;
export const jupasReleasesResponseSchema = pageSchema(jupasReleaseSchema);
/** `GET /managed-jupas/{id}/programmes?q=` and `PUT /managed-jupas/{id}/programmes/{code}`. `revision` 0 adds one. */
export const managedProgrammeSchema = z.strictObject({ ...programmeShape, revision: z.int().nonnegative() });
export type ManagedProgramme = z.infer<typeof managedProgrammeSchema>;
export const managedProgrammesResponseSchema = pageSchema(managedProgrammeSchema);
/** `POST /managed-jupas/{id}/check?locale=`. Tries a programme before it is published, with grades that staff type in. */
export const checkProgrammeRequestSchema = z.strictObject({ code: programmeCodeSchema, grades: z.array(gradeSchema).max(12) });
/** The reply. A draft has no date of publication, so it is not a whole comparison. */
export const checkProgrammeResponseSchema = comparisonSchema.shape.items.element;
/** `PUT /managed-jupas/{id}`. The source of the whole release, such as the official list of programmes. */
export const saveJupasReleaseRequestSchema = z.strictObject({ version: versionSchema, source: officialSourceSchema.nullable() });
