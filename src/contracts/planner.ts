import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { forms, lineSchema, localeQuerySchema, subjectKeySchema } from "./catalogue";
import { daySchema } from "./learning";
import { versionSchema } from "./materials";

/** The study planner, exam dates and study time of S08. The rules are in docs/contracts/s08-s13-operations.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;
/** A time on the clock in Hong Kong, such as `18:30`. */
export const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const minutesSchema = z.int().min(5).max(480);

export const dseLevels = ["U", "1", "2", "3", "4", "5", "5*", "5**"] as const;
export type DseLevel = (typeof dseLevels)[number];
export const examYearSchema = z.int().min(2027).max(2040);

// ---- What the plan is made from ----

export const planSettingsSchema = z.strictObject({
  examYear: examYearSchema,
  form: z.enum(forms),
  subjects: z
    .array(
      z.strictObject({
        subject: subjectKeySchema,
        target: z.enum(dseLevels).nullable(),
        /** Topics the student finds hard, in their own words. They are planned first. */
        weakTopics: z.array(lineSchema(100).min(1)).max(10).refine(noRepeats),
      }),
    )
    .min(1)
    .max(8)
    .refine((list) => noRepeats(list.map(({ subject }) => subject))),
  /** Minutes the student has on each weekday, Monday first. Zero is a rest day. */
  weekdayMinutes: z.array(z.int().min(0).max(720)).length(7),
  sessionMinutes: z.int().min(15).max(120),
  breakMinutes: z.int().min(0).max(60),
  weeklyGoalMinutes: z.int().min(0).max(5040).nullable(),
});
export type PlanSettings = z.infer<typeof planSettingsSchema>;

/** `GET /study-plan`. The reply is the same for a student who has none yet, with `version` 0. */
export const studyPlanSchema = z.strictObject({
  version: z.int().nonnegative(),
  settings: planSettingsSchema.nullable(),
  /** Today in Hong Kong. The page never uses the computer's own day. */
  today: daySchema,
  /** True when the settings, an exam date, or a deadline changed after the plan was last worked out. */
  isOutdated: z.boolean(),
  reminders: z.strictObject({ dailyAt: clockSchema.nullable(), weekly: z.boolean() }),
});
export type StudyPlan = z.infer<typeof studyPlanSchema>;
/** `PUT /study-plan` */
export const savePlanRequestSchema = z.strictObject({
  version: z.int().nonnegative(),
  settings: planSettingsSchema,
  reminders: studyPlanSchema.shape.reminders,
});

// ---- What is planned ----

export const entryKinds = ["study", "revision", "mockExam", "exam", "other"] as const;
/** What an entry opens. `none` also stands for something the student can no longer open. */
export const entryLinkSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("lesson"), courseId: id, lessonId: id }),
  z.strictObject({ kind: z.literal("document"), documentId: id }),
  z.strictObject({ kind: z.literal("test"), testId: id }),
  z.strictObject({ kind: z.literal("task"), taskId: id }),
  z.strictObject({ kind: z.literal("revisionTask"), revisionTaskId: id }),
  z.strictObject({ kind: z.literal("none") }),
]);
/** Why the plan put it there. The web app gives each its wording. Null for the student's own entries. */
export const entryReasons = ["weakTopic", "recentMistakes", "deadline", "examSoon", "nextLesson", "balance"] as const;

const entryContentShape = {
  kind: z.enum(entryKinds),
  title: lineSchema(200).min(1),
  subject: subjectKeySchema.nullable(),
  day: daySchema,
  startsAt: clockSchema.nullable(),
  minutes: minutesSchema,
};
export const planEntrySchema = z.strictObject({
  id,
  version: versionSchema,
  ...entryContentShape,
  isDone: z.boolean(),
  /** Judged at this read: the day has passed and it is not done. */
  isMissed: z.boolean(),
  source: z.enum(["plan", "own"]),
  /** The student wrote, moved or changed it. Working out the plan again never moves or removes it. */
  isKept: z.boolean(),
  reason: z.enum(entryReasons).nullable(),
  link: entryLinkSchema,
});
export type PlanEntry = z.infer<typeof planEntrySchema>;

/** Dates that come from somewhere else. They cannot be moved here. */
export const fixedDateSchema = z.strictObject({
  kind: z.enum(["taskDue", "exam"]),
  title: text,
  subject: subjectKeySchema.nullable(),
  day: daySchema,
  startsAt: clockSchema.nullable(),
  taskId: id.nullable(),
});
export type FixedDate = z.infer<typeof fixedDateSchema>;

/** `GET /study-plan/entries?locale=&from=&to=`. At most 42 days, which is one month as a grid. Not in pages. */
export const planEntriesQuerySchema = localeQuerySchema.extend({ from: daySchema, to: daySchema });
export const maximumEntriesInADay = 30;
export const planEntriesResponseSchema = z.strictObject({
  entries: z.array(planEntrySchema),
  fixed: z.array(fixedDateSchema),
  /** Every day that was asked for. A day is overloaded when `plannedMinutes` is more than `availableMinutes`. */
  days: z.array(z.strictObject({ day: daySchema, plannedMinutes: z.int().nonnegative(), availableMinutes: z.int().nonnegative() })).max(42),
  /** Entries that were missed before `from`. */
  missedBefore: z.int().nonnegative(),
});
export type PlanEntries = z.infer<typeof planEntriesResponseSchema>;

/** `POST /study-plan/entries`. The page makes the identifier. */
export const createEntryRequestSchema = z.strictObject({ id, ...entryContentShape, link: entryLinkSchema });
/** `PUT /study-plan/entries/{id}`. Moving, changing and finishing are all this request. */
export const saveEntryRequestSchema = z.strictObject({ version: versionSchema, ...entryContentShape, isDone: z.boolean() });
/** `DELETE /study-plan/entries/{id}?version=`. The plan does not bring a removed entry back. */
export const removeEntryQuerySchema = z.object({ version: z.coerce.number().int().positive() });

// ---- Working out the plan ----

/** `POST /study-plan/proposals`. `catchUp` only finds new days for what was missed. Nothing is saved until it is accepted. */
export const planProposalRequestSchema = z.strictObject({ kind: z.enum(["plan", "catchUp"]), version: versionSchema });
export const planProposalSchema = z.strictObject({
  id,
  kind: z.enum(["plan", "catchUp"]),
  /** After this it is `NOT_FOUND`, and the page asks for a new one. */
  expiresAt: moment,
  /** The plan reaches from today to this day, four weeks at most. */
  to: daySchema,
  added: z.array(z.strictObject({ ...entryContentShape, reason: z.enum(entryReasons) })).max(500),
  moved: z.array(z.strictObject({ entryId: id, title: text, from: daySchema, to: daySchema })).max(500),
  removed: z.array(z.strictObject({ entryId: id, title: text, day: daySchema })).max(500),
  kept: z.int().nonnegative(),
  /** What the time does not hold. The page shows both lists before it can be accepted. */
  overloadedDays: z.array(z.strictObject({ day: daySchema, plannedMinutes: z.int().positive(), availableMinutes: z.int().nonnegative() })).max(42),
  notPlaced: z.array(z.strictObject({ title: text, minutes: minutesSchema, dueOn: daySchema.nullable() })).max(500),
});
export type PlanProposal = z.infer<typeof planProposalSchema>;
/** `POST /study-plan/proposals/{id}/accept`, with the plan's version. An entry changed since then makes it a `CONFLICT`. */
export const acceptProposalRequestSchema = z.strictObject({ version: versionSchema });

// ---- Study time ----

/** `POST /study-sessions`. The page makes the identifier, so the same session is only ever counted once. */
export const studySessionRequestSchema = z.strictObject({
  id,
  entryId: id.nullable(),
  subject: subjectKeySchema.nullable(),
  endedAt: moment,
  /** Time that the timer ran, without breaks. */
  seconds: z.int().min(60).max(4 * 3600),
});

// ---- Exam dates ----

/** Where a date or a rule about admission comes from. Nothing is shown to a student without it. */
export const officialSourceSchema = z.strictObject({
  name: lineSchema(200).min(1),
  url: z.url({ protocol: /^https$/ }).max(500),
  /** The day a member of staff compared it with the source. */
  checkedOn: daySchema,
});
/** `GET /exam-dates?locale=&year=`. `source` is null, and the list empty, while no reviewed dates exist for that year. */
export const examDatesQuerySchema = localeQuerySchema.extend({ year: z.coerce.number().pipe(examYearSchema) });
export const examDatesResponseSchema = z.strictObject({
  year: examYearSchema,
  source: officialSourceSchema.nullable(),
  items: z
    .array(z.strictObject({ id, subject: subjectKeySchema.nullable(), title: text, day: daySchema, startsAt: clockSchema.nullable() }))
    .max(200),
});
export type ExamDates = z.infer<typeof examDatesResponseSchema>;

// ---- Reviewed data that staff enter: exam dates, and in jupas.ts programmes ----

export const releaseStates = ["draft", "inReview", "published", "withdrawn"] as const;
export const releaseActions = ["submit", "return", "publish", "withdraw"] as const;
export const releaseShape = {
  id,
  version: versionSchema,
  year: examYearSchema,
  /** Counted up for each year. Saved results name it. */
  number: z.int().positive(),
  state: z.enum(releaseStates),
  source: officialSourceSchema.nullable(),
  note: z.string().max(1000).nullable(),
  updatedAt: moment,
  canEdit: z.boolean(),
  actions: z.array(z.enum(releaseActions)),
};
/** `POST /managed-exam-dates/{id}/actions` and `POST /managed-jupas/{id}/actions`. Nobody publishes what they entered. */
export const releaseActionRequestSchema = z.strictObject({ action: z.enum(releaseActions), version: versionSchema, note: lineSchema(1000).min(1).nullable() });
/** `POST /managed-exam-dates` and `POST /managed-jupas`. A new draft starts from the last published one. */
export const createReleaseRequestSchema = z.strictObject({ year: examYearSchema });

const managedExamDateSchema = z.strictObject({
  id,
  subject: subjectKeySchema.nullable(),
  title: z.strictObject({ en: lineSchema(200), "zh-HK": lineSchema(200) }),
  day: daySchema,
  startsAt: clockSchema.nullable(),
});
/** `GET /managed-exam-dates` lists them without `items`, and `GET /managed-exam-dates/{id}` gives one. */
export const examReleaseSchema = z.strictObject({ ...releaseShape, items: z.array(managedExamDateSchema).max(200) });
export type ExamRelease = z.infer<typeof examReleaseSchema>;
export const examReleasesResponseSchema = pageSchema(examReleaseSchema.omit({ items: true }));
export const releasesQuerySchema = pageQuerySchema.extend({ year: z.coerce.number().pipe(examYearSchema).optional() });
/** `PUT /managed-exam-dates/{id}` */
export const saveExamReleaseRequestSchema = examReleaseSchema.pick({ version: true, items: true }).extend({ source: officialSourceSchema.nullable() });
