import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { localeQuerySchema, subjectKeySchema } from "./catalogue";
import { daySchema } from "./learning";
import { dseLevels } from "./planner";

/** What a student sees of their own work, and what their tutor sees. How each figure is counted is in docs/contracts/s08-s13-operations.md. */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const count = z.int().nonnegative();

/**
 * A share of something. `of` is what it was worked out from, and is always shown.
 * Too little to say anything is `insufficient`, which is never drawn as zero.
 */
export const shareSchema = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("ready"), percent: z.number().min(0).max(100), of: z.int().positive() }),
  z.strictObject({ state: z.literal("insufficient"), of: count, needed: z.int().positive() }),
]);
export type Share = z.infer<typeof shareSchema>;
/** Parts that were answered and marked before a share is shown. */
export const enoughAnswers = 10;

const figuresShape = {
  /** Watched time from the player, and time from the study timer. They are never added up as if they were one. */
  watchedSeconds: count,
  timedSeconds: count,
  goalMinutes: z.int().positive().nullable(),
  accuracy: shareSchema,
  /** Seconds for each answered part. Null when there is too little. */
  secondsPerAnswer: z.number().positive().nullable(),
  activeDays: count,
  lessonsDone: count,
  testsDone: count,
  tasksSubmitted: count,
  mistakesAdded: count,
  mistakesResolved: count,
  plannedDone: count,
  plannedTotal: count,
};

export const performanceDays = [7, 30, 90, 365] as const;
/** `GET /performance?locale=&days=&subject=` */
export const performanceQuerySchema = localeQuerySchema.extend({
  days: z.coerce.number().pipe(z.literal(performanceDays)).default(30),
  subject: subjectKeySchema.optional(),
});
export const performanceSchema = z.strictObject({
  from: daySchema,
  to: daySchema,
  /** When the figures were worked out. */
  asOf: moment,
  days: z.int().positive(),
  ...figuresShape,
  topics: z.array(z.strictObject({ subject: subjectKeySchema, subjectName: text, topic: text, mastery: shareSchema })).max(200),
  courses: z.array(z.strictObject({ courseId: id, title: text, lessonsDone: count, lessons: count })).max(100),
  /** Final results only, oldest first, the last 50. */
  scores: z.array(z.strictObject({ attemptId: id, title: text, subject: subjectKeySchema.nullable(), at: moment, percent: z.number().min(0).max(100) })).max(50),
  targets: z.array(z.strictObject({ subject: subjectKeySchema, subjectName: text, target: z.enum(dseLevels), accuracy: shareSchema })).max(8),
  /** At most three things to do next, each from the figures above. The web app gives each its wording. */
  next: z
    .array(
      z.discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("practiseTopic"), subject: subjectKeySchema, topic: text }),
        z.strictObject({ kind: z.literal("openMistakes"), count: z.int().positive() }),
        z.strictObject({ kind: z.literal("catchUp"), count: z.int().positive() }),
      ]),
    )
    .max(3),
});
export type Performance = z.infer<typeof performanceSchema>;

/**
 * `GET /performance/periods?kind=`, newest first. Weeks start on Monday. A finished period is kept as it is
 * at the first read or job that comes three days or more after its end, so a report read again says the same.
 */
export const periodsQuerySchema = pageQuerySchema.extend({ kind: z.enum(["week", "month"]) });
export const periodSchema = z.strictObject({
  /** Such as `2027-W03` or `2027-01`. */
  key: z.string().regex(/^\d{4}-(W\d{2}|\d{2})$/),
  from: daySchema,
  to: daySchema,
  isFinal: z.boolean(),
  ...figuresShape,
});
export type Period = z.infer<typeof periodSchema>;
export const periodsResponseSchema = pageSchema(periodSchema);
/** `GET /performance/periods/{key}?locale=`. `before` is the period just before it, for comparing. */
export const periodDetailSchema = z.strictObject({ period: periodSchema, before: periodSchema.nullable(), topics: performanceSchema.shape.topics });

/** `GET /managed-courses/{id}/students?locale=`. For the course's tutor and its team, and only what belongs to this course. */
export const courseStudentsQuerySchema = pageQuerySchema.extend({ ...localeQuerySchema.shape, q: z.string().trim().min(2).max(100).optional(), sort: z.enum(["name", "lastActive", "progress"]).default("name") });
export const courseStudentSchema = z.strictObject({
  studentId: id,
  name: text,
  lessonsDone: count,
  lessons: count,
  accuracy: shareSchema,
  tasksSubmitted: count,
  tasks: count,
  lastActiveOn: daySchema.nullable(),
  accessEndsAt: moment,
});
export type CourseStudent = z.infer<typeof courseStudentSchema>;
export const courseStudentsResponseSchema = pageSchema(courseStudentSchema);
/** `GET /managed-courses/{id}/performance?locale=`. `topics` counts everyone, weakest first. Lessons are in their order. */
export const coursePerformanceSchema = z.strictObject({
  asOf: moment,
  students: count,
  activeLast7Days: count,
  accuracy: shareSchema,
  topics: z.array(z.strictObject({ topic: text, mastery: shareSchema })).max(100),
  lessons: z.array(z.strictObject({ lessonId: id, title: text, finished: count, started: count })).max(300),
  tests: z.array(z.strictObject({ testId: id, title: text, attempts: count, average: shareSchema })).max(100),
});
export type CoursePerformance = z.infer<typeof coursePerformanceSchema>;
