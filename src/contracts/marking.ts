import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { localeQuerySchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { answerSchema, markedBy, marksSchema, paperPartSchema, questionBlockSchema, totalMarksSchema } from "./assessment";
import { courseItemShape, fileSchema, numberSchema, titleSchema, versionSchema } from "./materials";

/**
 * Assignments, the Writing Studio, marking and reports. The rules are in docs/contracts/s05-s07-learning.md.
 * Everything under "Staff help" is off until the client decides that staff mark work.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;
const bilingualBlocks = z.strictObject({
  en: z.array(questionBlockSchema).max(20).nullable(),
  "zh-HK": z.array(questionBlockSchema).max(20).nullable(),
});

// ---- A task that a tutor writes ----

/** An `essay` opens in the Writing Studio, and an `assignment` on its own page. They follow the same rules. */
export const taskKinds = ["assignment", "essay"] as const;
export const lateRules = ["accept", "acceptAndMarkLate", "refuse"] as const;
export const criterionSchema = z.strictObject({ id, name: titleSchema, maximum: z.int().min(1).max(100), description: bilingualBlocks });
export type Criterion = z.infer<typeof criterionSchema>;

export const taskContentSchema = z.strictObject({
  title: titleSchema,
  kind: z.enum(taskKinds),
  prompt: bilingualBlocks,
  /** Files that come with the prompt. */
  fileIds: z.array(id).max(5).refine(noRepeats),
  /** Counted as words in English and characters in Chinese. A guide only: nothing is refused for its length. */
  length: z.strictObject({ from: z.int().positive(), to: z.int().positive() }).refine(({ from, to }) => to >= from).nullable(),
  /** A timer on the page, for practice. The server does not enforce it. */
  minutes: z.int().min(5).max(300).nullable(),
  /** Days after the student's access starts, because students start at different times. */
  dueAfterDays: z.int().min(1).max(1825).nullable(),
  late: z.enum(lateRules),
  canAttach: z.boolean(),
  markedBy: z.enum(markedBy),
  criteria: z
    .array(criterionSchema)
    .min(1)
    .max(12)
    .refine((criteria) => noRepeats(criteria.map((criterion) => criterion.id))),
  /** Shown only after the student has submitted. */
  guide: bilingualBlocks,
  exampleAnswer: bilingualBlocks,
});
export type TaskContent = z.infer<typeof taskContentSchema>;
export const managedTaskSchema = z.strictObject({ ...courseItemShape, content: taskContentSchema });
export type ManagedTask = z.infer<typeof managedTaskSchema>;
/** `GET /managed-tasks?courseId=` */
export const managedTasksResponseSchema = pageSchema(managedTaskSchema.omit({ content: true }).extend({ kind: z.enum(taskKinds) }));
/** `POST /managed-tasks` */
export const createTaskRequestSchema = z.strictObject({ courseId: id, content: taskContentSchema });
/** `PUT /managed-tasks/{id}` */
export const saveTaskRequestSchema = z.strictObject({ version: versionSchema, content: taskContentSchema });

// ---- What a student writes ----

/** The page keeps a paragraph's identifier while it is edited, so that two versions can be compared. */
export const paragraphSchema = z.strictObject({ id, text: messageSchema(10_000) });
const paragraphsSchema = z
  .array(paragraphSchema)
  .max(200)
  .refine((paragraphs) => noRepeats(paragraphs.map((paragraph) => paragraph.id)))
  .refine((paragraphs) => paragraphs.reduce((total, paragraph) => total + paragraph.text.length, 0) <= 40_000);

export const workStates = ["notStarted", "draft", "submitted", "beingMarked", "marked", "rewriteAsked"] as const;
export type WorkState = (typeof workStates)[number];

const criterionForStudent = z.strictObject({ id, name: text, maximum: z.int().positive(), description: z.array(questionBlockSchema) });
export const maximumWorkVersions = 20;
/** One submitted version. It never changes. */
export const workVersionSchema = z.strictObject({
  number: numberSchema,
  /** The version of the task it answers. */
  taskNumber: numberSchema,
  submittedAt: moment,
  isLate: z.boolean(),
  paragraphs: z.array(paragraphSchema),
  files: z.array(fileSchema).max(5),
  /** What the student gave themselves. Null until they do. */
  selfCheck: z.strictObject({ marks: z.array(z.strictObject({ criterionId: id, marks: marksSchema })), note: z.string().nullable() }).nullable(),
  /** The newest report on this version that is out. */
  reportId: id.nullable(),
});
export type WorkVersion = z.infer<typeof workVersionSchema>;

/** `GET /tasks/{id}?locale=`, and the reply to every request about it. */
export const studentTaskSchema = z.strictObject({
  id,
  courseId: id,
  courseTitle: text,
  number: numberSchema,
  title: text,
  kind: z.enum(taskKinds),
  prompt: z.array(questionBlockSchema),
  files: z.array(fileSchema),
  length: taskContentSchema.shape.length,
  minutes: z.int().positive().nullable(),
  dueAt: moment.nullable(),
  late: z.enum(lateRules),
  canAttach: z.boolean(),
  markedBy: z.enum(markedBy),
  criteria: z.array(criterionForStudent),
  state: z.enum(workStates),
  draft: z.strictObject({ revision: z.int().nonnegative(), plan: z.string(), paragraphs: z.array(paragraphSchema), files: z.array(fileSchema), savedAt: moment.nullable() }),
  /** Newest first. */
  versions: z.array(workVersionSchema),
  /** Null until something was submitted. */
  guide: z.array(questionBlockSchema).nullable(),
  exampleAnswer: z.array(questionBlockSchema).nullable(),
  /**
   * False when the draft is empty or the same as the newest version, when it is late and the task refuses late work,
   * while the work is being marked, and after `maximumWorkVersions`.
   */
  canSubmit: z.boolean(),
});
export type StudentTask = z.infer<typeof studentTaskSchema>;
/** `GET /tasks?locale=` */
export const tasksQuerySchema = pageQuerySchema.extend({ ...localeQuerySchema.shape, kind: z.enum(taskKinds).optional(), courseId: id.optional() });
export const studentTaskSummarySchema = studentTaskSchema.pick({ id: true, courseId: true, courseTitle: true, title: true, kind: true, dueAt: true, state: true });
export type StudentTaskSummary = z.infer<typeof studentTaskSummarySchema>;
export const tasksResponseSchema = pageSchema(studentTaskSummarySchema);

const planSchema = z.string().normalize("NFC").max(10_000).regex(/^(?:[^\p{Cc}\p{Cs}]|\n)*$/u);
/** `PUT /tasks/{id}/draft?locale=`. `revision` is the last one read. An older one is a `CONFLICT`. */
export const saveWorkRequestSchema = z.strictObject({
  revision: z.int().nonnegative(),
  plan: planSchema,
  paragraphs: paragraphsSchema,
  fileIds: z.array(id).max(5).refine(noRepeats),
});
/** `canSubmit` follows the rule in `studentTaskSchema`, for the draft that was just saved. */
export const savedWorkSchema = z.strictObject({ revision: z.int().positive(), savedAt: moment, canSubmit: z.boolean() });
/** `POST /tasks/{id}/submit?locale=`. Submits the draft with exactly this revision. */
export const submitWorkRequestSchema = z.strictObject({ revision: z.int().positive() });
/** `PUT /tasks/{id}/versions/{number}/self-check?locale=` */
export const selfCheckRequestSchema = z.strictObject({
  marks: z.array(z.strictObject({ criterionId: id, marks: marksSchema })).max(12),
  note: messageSchema(2000).nullable(),
});

// ---- The student's own writing, after the task closed to them ----

const writtenWorkShape = { taskId: id, kind: z.enum(taskKinds), title: text, savedAt: moment.nullable(), submittedAt: moment.nullable() };
/** `savedAt` is the last save of the draft, and `submittedAt` the newest version. */
export const writtenWorkSummarySchema = z.strictObject(writtenWorkShape);
export type WrittenWorkSummary = z.infer<typeof writtenWorkSummarySchema>;
/** `GET /written-work?locale=`, last changed first. Only work whose task the student can no longer open. The rest is in `GET /tasks`. */
export const writtenWorksQuerySchema = pageQuerySchema.extend(localeQuerySchema.shape);
export const writtenWorksResponseSchema = pageSchema(writtenWorkSummarySchema);
/** `GET /written-work/{taskId}?locale=`. The student's own words, with no prompt, marking scheme or file. */
export const writtenWorkSchema = z.strictObject({
  ...writtenWorkShape,
  draft: z.strictObject({ plan: z.string(), paragraphs: z.array(paragraphSchema) }),
  /** Newest first. */
  versions: z.array(z.strictObject({ number: numberSchema, submittedAt: moment, isLate: z.boolean(), paragraphs: z.array(paragraphSchema) })),
});
export type WrittenWork = z.infer<typeof writtenWorkSchema>;

// ---- Staff help: marking ----

/** `ready` was prepared by an assistant and waits for the tutor. `released` is what the student sees. */
export const markingStates = ["waiting", "inProgress", "ready", "released"] as const;
export const markingActions = ["take", "giveBack", "sendToTutor", "release", "askRewrite", "correct"] as const;
export type MarkingAction = (typeof markingActions)[number];

const commentSchema = z.strictObject({
  id,
  /** Null for a comment on the whole work. */
  paragraphId: id.nullable(),
  about: z.enum(["content", "structure", "grammar", "vocabulary", "other"]),
  text: messageSchema(2000),
});
export const markingDraftSchema = z.strictObject({
  criteria: z.array(z.strictObject({ criterionId: id, marks: marksSchema.nullable() })).max(12),
  comments: z.array(commentSchema).max(200),
  overall: messageSchema(5000).nullable(),
  nextSteps: messageSchema(3000).nullable(),
});
export type MarkingDraft = z.infer<typeof markingDraftSchema>;

const markingShape = {
  id,
  version: versionSchema,
  source: z.enum(["task", "test"]),
  title: titleSchema,
  courseId: id,
  studentName: text,
  submittedAt: moment,
  isLate: z.boolean(),
  state: z.enum(markingStates),
  assigneeName: text.nullable(),
  /** The student has asked for another look at a released mark. */
  isDisputed: z.boolean(),
};
export const markingSummarySchema = z.strictObject(markingShape);
export type MarkingSummary = z.infer<typeof markingSummarySchema>;
/** `GET /marking`. Only of courses that this person teaches or helps with. The longest wait comes first. */
export const markingQuerySchema = pageQuerySchema.extend({
  state: z.enum(markingStates).optional(),
  source: z.enum(["task", "test"]).optional(),
  courseId: id.optional(),
  disputed: z.stringbool().optional(),
});
export const markingResponseSchema = pageSchema(markingSummarySchema);

/** `GET /marking/{id}`, and the reply to every request about it. */
export const markingSchema = z.strictObject({
  ...markingShape,
  work: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("task"),
      number: numberSchema,
      prompt: bilingualBlocks,
      guide: bilingualBlocks,
      criteria: z.array(criterionSchema),
      paragraphs: z.array(paragraphSchema),
      files: z.array(fileSchema),
      /** Other submitted versions of the same work, newest first. */
      others: z.array(z.strictObject({ number: numberSchema, markingId: id, submittedAt: moment })),
    }),
    /** Written answers of one attempt. A criterion's identifier is the part's. */
    z.strictObject({
      kind: z.literal("test"),
      parts: z.array(z.strictObject({ part: paperPartSchema, stem: z.array(questionBlockSchema), guide: z.array(questionBlockSchema), answer: answerSchema.nullable(), files: z.array(fileSchema) })),
    }),
  ]),
  draft: markingDraftSchema,
  disputeMessage: z.string().nullable(),
  reports: z.array(z.strictObject({ id, number: numberSchema, releasedAt: moment, isCurrent: z.boolean() })),
  canEdit: z.boolean(),
  actions: z.array(z.enum(markingActions)),
});
export type Marking = z.infer<typeof markingSchema>;
/** `PUT /marking/{id}/draft` */
export const saveMarkingRequestSchema = z.strictObject({ version: versionSchema, draft: markingDraftSchema });
/** `POST /marking/{id}/actions` */
export const markingActionRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["take", "giveBack", "sendToTutor", "release", "askRewrite"]), version: versionSchema }),
  /** Starts a new draft from a released report. The old report stays until the new one is released. */
  z.strictObject({ action: z.literal("correct"), version: versionSchema, reason: messageSchema(1000) }),
]);
/** `POST /tasks/{id}/versions/{number}/dispute?locale=`. One for each released report. */
export const disputeRequestSchema = z.strictObject({ message: messageSchema(2000) });

// ---- Staff help: reports ----

/** What was released, as it was then. Nothing in it changes. */
export const reportSchema = z.strictObject({
  id,
  number: numberSchema,
  taskId: id,
  workNumber: numberSchema,
  title: titleSchema,
  studentName: text,
  reviewerName: text,
  releasedAt: moment,
  /** False when a corrected report has replaced it. The student is sent to `replacedBy`. */
  isCurrent: z.boolean(),
  replacedBy: id.nullable(),
  marks: totalMarksSchema,
  outOf: totalMarksSchema,
  criteria: z.array(z.strictObject({ id, name: titleSchema, marks: marksSchema, maximum: z.int().positive() })),
  paragraphs: z.array(paragraphSchema),
  comments: z.array(commentSchema),
  overall: z.string().nullable(),
  nextSteps: z.string().nullable(),
  asksRewrite: z.boolean(),
  canDispute: z.boolean(),
});
/** `GET /reports/{id}`. For its student. Staff of the course use `GET /managed-reports/{id}`. */
export type Report = z.infer<typeof reportSchema>;

export const deliveryStates = ["queued", "sent", "delivered", "failed", "revoked"] as const;
/** `GET /managed-reports/{id}`, and the reply to its actions. */
export const managedReportSchema = z.strictObject({
  report: reportSchema,
  version: versionSchema,
  /** When the student first opened it. */
  openedAt: moment.nullable(),
  deliveries: z.array(z.strictObject({ id, channel: z.enum(["site", "email"]), state: z.enum(deliveryStates), at: moment, isResend: z.boolean() })),
  canSend: z.boolean(),
});
export type ManagedReport = z.infer<typeof managedReportSchema>;
/** `POST /managed-reports/{id}/send`. "Send report". The student is the only one it can go to, so no address is sent. */
export const sendReportRequestSchema = z.strictObject({ version: versionSchema, byEmail: z.boolean(), isResend: z.boolean() });
