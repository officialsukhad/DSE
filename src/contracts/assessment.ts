import { z } from "zod";
import { pageQuerySchema, pageSchema } from "./api";
import { lineSchema, localeQuerySchema, subjectKeySchema } from "./catalogue";
import { messageSchema } from "./commerce";
import { daySchema } from "./learning";
import { courseItemShape, numberSchema, titleSchema, versionSchema } from "./materials";

/**
 * The question bank, tests, attempts, results, mistakes, revision tasks and flashcards.
 * The rules are in docs/contracts/s05-s07-learning.md.
 * A schema whose name starts with `paper` is what a student gets before the result. It has no field for an answer.
 */

const id = z.uuid();
const text = z.string().min(1);
const moment = z.iso.datetime();
const noRepeats = (list: readonly unknown[]) => new Set(list).size === list.length;

/** A number as text, so that nothing is lost in rounding. */
export const decimalSchema = z.string().regex(/^-?\d{1,12}(\.\d{1,8})?$/);
/** Marks of one part or one criterion. */
export const marksSchema = z.number().min(0).max(1000).multipleOf(0.5);
/** Marks added together. A long test can have more than 1,000. */
export const totalMarksSchema = z.number().min(0).multipleOf(0.5);
const partMarksSchema = z.int().min(1).max(100);

// ---- Text of a question ----

/** A formula is LaTeX between \( and \), inside the text. The page shows it with KaTeX, and never as HTML. */
export const questionBlockSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("text"), text: messageSchema(5000) }),
  /** A picture always has a description. */
  z.strictObject({ kind: z.literal("picture"), fileId: id, alt: lineSchema(500).min(1) }),
]);
export type QuestionBlock = z.infer<typeof questionBlockSchema>;
const blocksSchema = z.array(questionBlockSchema).max(20);
/**
 * A question may exist in one language only, such as one about Chinese literature. A language that is there is complete.
 * The student gets the page's language if it is there, and otherwise the other one, marked with its language.
 */
const inLanguages = <Content extends z.ZodType>(content: Content) =>
  z.strictObject({ en: content.nullable(), "zh-HK": content.nullable() });

// ---- The question bank ----

export const difficulties = ["easy", "medium", "hard"] as const;
/** Who holds the rights to a question. Nothing is finished without it. */
export const rightsKinds = ["ownWork", "licensed", "publicDomain"] as const;

const partShape = { id, marks: partMarksSchema, prompt: inLanguages(blocksSchema), explanation: inLanguages(blocksSchema) };
const optionSchema = z.strictObject({ id, content: inLanguages(blocksSchema) });
export const bankPartSchema = z.discriminatedUnion("kind", [
  /** One or more right options. All of them, and no other, gives the marks. */
  z.strictObject({ ...partShape, kind: z.literal("choice"), options: z.array(optionSchema).min(2).max(8).refine((options) => noRepeats(options.map((option) => option.id))), correctIds: z.array(id).min(1).refine(noRepeats) }),
  z.strictObject({ ...partShape, kind: z.literal("number"), answer: decimalSchema, tolerance: decimalSchema, unit: lineSchema(30) }),
  /** A person marks it. `guide` is the marking scheme. */
  z.strictObject({ ...partShape, kind: z.literal("written"), guide: inLanguages(blocksSchema), canAttach: z.boolean() }),
]);
export type BankPart = z.infer<typeof bankPartSchema>;

/** A draft may have empty texts. `finish` checks that one language is complete in every part. */
export const questionContentSchema = z.strictObject({
  subject: subjectKeySchema,
  topic: lineSchema(100).min(1),
  difficulty: z.enum(difficulties),
  /** Such as "Paper 1, Section A". */
  paper: lineSchema(100).nullable(),
  rights: z.strictObject({ kind: z.enum(rightsKinds), note: lineSchema(300) }),
  stem: inLanguages(blocksSchema),
  parts: z
    .array(bankPartSchema)
    .min(1)
    .max(10)
    .refine((parts) => noRepeats(parts.map((part) => part.id))),
});
export type QuestionContent = z.infer<typeof questionContentSchema>;

const bankShape = {
  id,
  version: versionSchema,
  latest: numberSchema.nullable(),
  hasChanges: z.boolean(),
  archived: z.boolean(),
  updatedAt: moment,
  /** Someone has answered the latest version. */
  isUsed: z.boolean(),
};
export const bankQuestionSummarySchema = z.strictObject({
  ...bankShape,
  subject: subjectKeySchema,
  topic: text,
  difficulty: z.enum(difficulties),
  kinds: z.array(z.enum(["choice", "number", "written"])),
  marks: z.int().positive(),
  /** The first words, for a list. */
  excerpt: inLanguages(text),
});
export type BankQuestionSummary = z.infer<typeof bankQuestionSummarySchema>;
/** `GET /bank-questions`. A tutor's own. */
export const bankQuestionsQuerySchema = pageQuerySchema.extend({
  subject: subjectKeySchema.optional(),
  topic: lineSchema(100).min(1).optional(),
  difficulty: z.enum(difficulties).optional(),
  kind: z.enum(["choice", "number", "written"]).optional(),
  q: lineSchema(100).min(1).optional(),
  archived: z.stringbool().default(false),
});
export const bankQuestionsResponseSchema = pageSchema(bankQuestionSummarySchema);
export const bankQuestionSchema = z.strictObject({ ...bankShape, content: questionContentSchema });
export type BankQuestion = z.infer<typeof bankQuestionSchema>;
/** `POST /bank-questions` */
export const createQuestionRequestSchema = z.strictObject({ content: questionContentSchema });
/** `PUT /bank-questions/{id}` */
export const saveQuestionRequestSchema = z.strictObject({ version: versionSchema, content: questionContentSchema });
/** `POST /bank-questions/{id}/actions` */
export const questionActionRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["finish", "archive", "unarchive"]), version: versionSchema }),
  /**
   * Finishes the draft as a correction of the latest version, and marks every submitted attempt that used it again.
   * Only the right answer and the explanation may differ.
   */
  z.strictObject({ action: z.literal("correct"), version: versionSchema, reason: messageSchema(1000) }),
]);

// ---- Importing questions ----

export const importColumns = [
  "external_id", "domain", "subject", "locale", "translation_group", "type", "prompt", "options_json",
  "answer_json", "explanation", "difficulty", "source_rights", "status",
] as const;
/** At the end of the file, and either may be missing. */
export const optionalImportColumns = ["media_id", "schedule_date"] as const;
export const maximumImportRows = 500;
export const importStates = ["checking", "checked", "committed", "reversed", "unreadable"] as const;
export const importProblems = [
  "missingValue", "badValue", "unknownSubject", "badJson", "badAnswer", "noRights", "repeatedInFile", "alreadyImported", "pairMismatch", "looksLikeFormula",
] as const;
/** `GET /question-imports/{id}`, and the reply to every request about it. */
export const questionImportSchema = z.strictObject({
  id,
  version: versionSchema,
  fileName: text,
  state: z.enum(importStates),
  createdAt: moment,
  counts: z.strictObject({ valid: z.int(), duplicate: z.int(), warning: z.int(), rejected: z.int() }),
  /** The first 500. `line` is the line in the file, from 2. */
  problems: z.array(z.strictObject({ line: z.int().min(2), column: z.enum([...importColumns, ...optionalImportColumns]).nullable(), problem: z.enum(importProblems), isWarning: z.boolean() })).max(500),
  /** What was checked. `commit` sends it back, so that nothing else can be saved. */
  hash: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  canCommit: z.boolean(),
  canReverse: z.boolean(),
});
export type QuestionImport = z.infer<typeof questionImportSchema>;
export const questionImportsResponseSchema = pageSchema(questionImportSchema.omit({ problems: true }));
/** `POST /question-imports` */
export const startImportRequestSchema = z.strictObject({ fileId: id });
/** `POST /question-imports/{id}/commit`. All valid rows or none. A file with a rejected row cannot be committed. */
export const commitImportRequestSchema = z.strictObject({ version: versionSchema, hash: questionImportSchema.shape.hash.unwrap() });
/** `POST /question-imports/{id}/reverse`. Archives what this import made, except questions that were used or changed since. */
export const reverseImportRequestSchema = z.strictObject({ version: versionSchema });

// ---- Tests ----

/** `mock` is a full paper. `practice` has no time limit and also feeds "Practice" by topic. */
export const testKinds = ["mock", "practice"] as const;
/** `staff` only works with `staffHelp`. With `self`, the student compares with the marking scheme. */
export const markedBy = ["self", "staff"] as const;
export const testContentSchema = z
  .strictObject({
    title: titleSchema,
    kind: z.enum(testKinds),
    instructions: inLanguages(messageSchema(3000)),
    minutes: z.int().min(5).max(300).nullable(),
    /** Null for no limit. */
    attempts: z.int().min(1).max(10).nullable(),
    shuffle: z.boolean(),
    writtenMarkedBy: z.enum(markedBy),
    questions: z
      .array(z.strictObject({ id, number: numberSchema }))
      .max(150)
      .refine((questions) => noRepeats(questions.map((question) => question.id))),
  })
  .refine(({ kind, minutes }) => kind === "mock" || minutes === null, { path: ["minutes"] });
export type TestContent = z.infer<typeof testContentSchema>;
export const managedTestSchema = z.strictObject({ ...courseItemShape, content: testContentSchema, marks: z.int().nonnegative() });
export type ManagedTest = z.infer<typeof managedTestSchema>;
/** `GET /managed-tests?courseId=` */
export const managedTestsResponseSchema = pageSchema(managedTestSchema.omit({ content: true }).extend({ kind: z.enum(testKinds), questions: z.int().nonnegative() }));
/** `POST /managed-tests` */
export const createTestRequestSchema = z.strictObject({ courseId: id, content: testContentSchema });
/** `PUT /managed-tests/{id}` */
export const saveTestRequestSchema = z.strictObject({ version: versionSchema, content: testContentSchema });

// ---- What a student can start ----

/** `GET /tests?locale=`. Tests in the student's active courses. */
export const testsQuerySchema = pageQuerySchema.extend({ ...localeQuerySchema.shape, kind: z.enum(testKinds).optional(), courseId: id.optional() });
export const studentTestSchema = z.strictObject({
  id,
  courseId: id,
  courseTitle: text,
  title: text,
  kind: z.enum(testKinds),
  minutes: z.int().positive().nullable(),
  questions: z.int().positive(),
  marks: z.int().positive(),
  /** Null for no limit. */
  attemptsLeft: z.int().nonnegative().nullable(),
  openAttemptId: id.nullable(),
  lastAttemptId: id.nullable(),
});
export type StudentTest = z.infer<typeof studentTestSchema>;
export const testsResponseSchema = pageSchema(studentTestSchema);
/** `GET /practice-topics?locale=`. How many questions the student's own courses have for practice. */
export const practiceTopicsResponseSchema = z.strictObject({
  items: z.array(z.strictObject({ subject: subjectKeySchema, subjectName: text, topic: text, questions: z.int().positive() })),
});

/** Extra time that a student gives themselves. The result says so. Nobody asks why. */
export const extraTimes = [0, 25, 50] as const;
/** `POST /attempts?locale=` */
export const startAttemptRequestSchema = z.discriminatedUnion("from", [
  z.strictObject({ from: z.literal("test"), testId: id, extraPercent: z.literal(extraTimes) }),
  z.strictObject({
    from: z.literal("practice"),
    subject: subjectKeySchema,
    topics: z.array(lineSchema(100).min(1)).max(20).refine(noRepeats),
    difficulty: z.enum(difficulties).nullable(),
    count: z.int().min(1).max(50),
  }),
  z.strictObject({ from: z.literal("mistakes"), mistakeIds: z.array(id).min(1).max(50).refine(noRepeats) }),
]);

// ---- An attempt ----

export const answerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("choice"), optionIds: z.array(id).max(8).refine(noRepeats) }),
  /** What was typed. The server reads "1,200" and "１２" as numbers. What it cannot read is `INVALID_FORMAT`. */
  z.strictObject({ kind: z.literal("number"), typed: lineSchema(40) }),
  z.strictObject({ kind: z.literal("written"), text: z.string().max(20_000), fileIds: z.array(id).max(5).refine(noRepeats) }),
]);
export type Answer = z.infer<typeof answerSchema>;

const paperPartShape = { id, marks: partMarksSchema, prompt: blocksSchema };
export const paperPartSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...paperPartShape, kind: z.literal("choice"), options: z.array(z.strictObject({ id, content: blocksSchema })), chooseMany: z.boolean() }),
  z.strictObject({ ...paperPartShape, kind: z.literal("number"), unit: z.string() }),
  z.strictObject({ ...paperPartShape, kind: z.literal("written"), canAttach: z.boolean() }),
]);
const answerStateShape = { answer: answerSchema.nullable(), isFlagged: z.boolean(), revision: z.int().nonnegative() };
export const paperQuestionSchema = z.strictObject({
  id,
  language: z.enum(["en", "zh-HK"]),
  stem: blocksSchema,
  parts: z.array(z.strictObject({ part: paperPartSchema, ...answerStateShape })).min(1),
});
export type PaperQuestion = z.infer<typeof paperQuestionSchema>;

export const attemptStates = ["open", "submitted"] as const;
/** `GET /attempts/{id}?locale=`. While it is open. `endsAt` is the server's, and `now` corrects the clock on the page. */
export const attemptSchema = z.strictObject({
  id,
  title: text,
  state: z.enum(attemptStates),
  startedAt: moment,
  now: moment,
  endsAt: moment.nullable(),
  extraPercent: z.literal(extraTimes),
  instructions: z.string().nullable(),
  questions: z.array(paperQuestionSchema).min(1),
});
export type Attempt = z.infer<typeof attemptSchema>;

/** `PUT /attempts/{id}/answers/{partId}`. `revision` is the last one read. An older one is a `CONFLICT`. */
export const saveAnswerRequestSchema = z.strictObject({
  revision: z.int().nonnegative(),
  answer: answerSchema.nullable(),
  isFlagged: z.boolean(),
  /** Time on this part since the last save. For the student's own information only. */
  seconds: z.int().min(0).max(3600),
});
export const savedAnswerSchema = z.strictObject({ partId: id, ...answerStateShape, savedAt: moment });
export type SavedAnswer = z.infer<typeof savedAnswerSchema>;

// ---- A result ----

/** `provisional` waits for a person to mark written answers. */
export const resultStates = ["provisional", "final"] as const;
const resultPartSchema = z.strictObject({
  id,
  part: paperPartSchema,
  answer: answerSchema.nullable(),
  outcome: z.enum(["right", "wrong", "unanswered", "waiting", "marked", "selfMarked", "notMarked"]),
  marks: marksSchema.nullable(),
  /** For `choice`, the right options. For `number`, the value. Null for a written answer. */
  right: z.strictObject({ optionIds: z.array(id), value: z.string().nullable() }).nullable(),
  explanation: blocksSchema,
  /** The marking scheme of a written answer. */
  guide: blocksSchema.nullable(),
  comment: z.string().nullable(),
  seconds: z.int().nonnegative(),
});
export const resultSchema = z.strictObject({
  attemptId: id,
  testId: id.nullable(),
  title: text,
  state: z.enum(resultStates),
  submittedAt: moment,
  /** True when the time ended before the student submitted. */
  endedByTime: z.boolean(),
  extraPercent: z.literal(extraTimes),
  /** Marks from the server and from staff. Self-marked parts are counted apart and never mixed in. */
  marks: totalMarksSchema,
  outOf: totalMarksSchema,
  selfMarks: totalMarksSchema,
  selfOutOf: totalMarksSchema,
  /** Set when a wrong answer key was corrected later. */
  correction: z.strictObject({ at: moment, marksBefore: totalMarksSchema }).nullable(),
  topics: z.array(z.strictObject({ topic: text, marks: totalMarksSchema, outOf: totalMarksSchema })),
  questions: z.array(z.strictObject({ id, language: z.enum(["en", "zh-HK"]), topic: text, stem: blocksSchema, lesson: z.strictObject({ courseId: id, lessonId: id, title: text }).nullable(), parts: z.array(resultPartSchema).min(1) })).min(1),
  canRetry: z.boolean(),
});
export type Result = z.infer<typeof resultSchema>;
/** `PUT /attempts/{id}/self-marks/{partId}`. The reply is the result. */
export const selfMarkRequestSchema = z.strictObject({ marks: marksSchema });
/** `GET /attempts?locale=`, newest first. */
export const attemptsQuerySchema = pageQuerySchema.extend(localeQuerySchema.shape);
export const attemptSummarySchema = z.strictObject({
  id,
  title: text,
  state: z.enum(["open", "provisional", "final"]),
  startedAt: moment,
  marks: totalMarksSchema.nullable(),
  outOf: totalMarksSchema,
  /** False when the student can no longer open the course of every question in it. Then only this line is left. */
  canOpen: z.boolean(),
});
export type AttemptSummary = z.infer<typeof attemptSummarySchema>;
export const attemptsResponseSchema = pageSchema(attemptSummarySchema);

// ---- Mistake Book ----

export const mistakeReasons = ["concept", "calculation", "careless", "misread", "missingEvidence", "timing", "incompleteReasoning"] as const;
/** One for each student and question part, however often it goes wrong. */
export const mistakeSchema = z.strictObject({
  id,
  version: versionSchema,
  subject: subjectKeySchema,
  topic: text,
  question: z.strictObject({ language: z.enum(["en", "zh-HK"]), stem: blocksSchema, part: resultPartSchema }),
  reason: z.enum(mistakeReasons).nullable(),
  note: messageSchema(2000).nullable(),
  isResolved: z.boolean(),
  /** Each try, newest first, the last 20. */
  tries: z.array(z.strictObject({ attemptId: id, at: moment, isRight: z.boolean() })).min(1).max(20),
  timesWrong: z.int().positive(),
});
export type Mistake = z.infer<typeof mistakeSchema>;
/** `GET /mistakes?locale=`. Only of courses the student can open now. */
export const mistakesQuerySchema = pageQuerySchema.extend({
  ...localeQuerySchema.shape,
  subject: subjectKeySchema.optional(),
  topic: lineSchema(100).min(1).optional(),
  reason: z.enum(mistakeReasons).optional(),
  resolved: z.stringbool().default(false),
});
export const mistakesResponseSchema = pageSchema(mistakeSchema);
/** `PUT /mistakes/{id}?locale=` */
export const saveMistakeRequestSchema = z.strictObject({
  version: versionSchema,
  reason: z.enum(mistakeReasons).nullable(),
  note: messageSchema(2000).nullable(),
  isResolved: z.boolean(),
});

// ---- Revision tasks ----

/** A short list that S08 turns into the study planner. */
export const revisionTaskSchema = z.strictObject({
  id,
  version: versionSchema,
  title: lineSchema(200).min(1),
  dueOn: daySchema.nullable(),
  isDone: z.boolean(),
  about: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("mistake"), mistakeId: id }),
    z.strictObject({ kind: z.literal("attempt"), attemptId: id }),
    z.strictObject({ kind: z.literal("lesson"), courseId: id, lessonId: id }),
    z.strictObject({ kind: z.literal("none") }),
  ]),
});
export type RevisionTask = z.infer<typeof revisionTaskSchema>;
/** `GET /revision-tasks`. Open ones by date, then done ones. */
export const revisionTasksQuerySchema = pageQuerySchema.extend({ done: z.stringbool().optional() });
export const revisionTasksResponseSchema = pageSchema(revisionTaskSchema);
/** `POST /revision-tasks`. The page makes the identifier. One open task for each mistake: a second one is that task. */
export const createRevisionTaskRequestSchema = revisionTaskSchema.omit({ version: true, isDone: true });
/** `PUT /revision-tasks/{id}` */
export const saveRevisionTaskRequestSchema = revisionTaskSchema.omit({ id: true, about: true });

// ---- Flashcards ----

export const cardRatings = ["again", "hard", "good", "easy"] as const;
export type CardRating = (typeof cardRatings)[number];
/** Days until a card returns, by its box. The rules for moving are in the contract. */
export const cardBoxDays = [0, 1, 3, 7, 14, 30, 60, 120] as const;
const cardFace = messageSchema(2000);
export const flashcardSchema = z.strictObject({
  id,
  version: versionSchema,
  front: cardFace,
  back: cardFace,
  subject: subjectKeySchema.nullable(),
  topic: lineSchema(100).nullable(),
  /** The note it was made from, if any. */
  noteId: id.nullable(),
  box: z.int().min(0).max(cardBoxDays.length - 1),
  dueOn: daySchema,
  lastRating: z.enum(cardRatings).nullable(),
});
export type Flashcard = z.infer<typeof flashcardSchema>;
/** `GET /flashcards`. With `due=true`, those due today in Hong Kong, the oldest first. */
export const flashcardsQuerySchema = pageQuerySchema.extend({ due: z.stringbool().default(false), subject: subjectKeySchema.optional(), q: lineSchema(100).min(1).optional() });
export const flashcardsResponseSchema = pageSchema(flashcardSchema).extend({ dueCount: z.int().nonnegative() });
/** `POST /flashcards`. The page makes the identifier. */
export const createFlashcardRequestSchema = flashcardSchema.pick({ id: true, front: true, back: true, subject: true, topic: true, noteId: true });
/** `PUT /flashcards/{id}`. A change of the text does not move the card. */
export const saveFlashcardRequestSchema = flashcardSchema.pick({ version: true, front: true, back: true, subject: true, topic: true });
/** `POST /flashcards/{id}/ratings`. A card that was rated somewhere else since is a `CONFLICT`. */
export const rateFlashcardRequestSchema = z.strictObject({ version: versionSchema, rating: z.enum(cardRatings) });
