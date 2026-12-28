import type { Attempt, AttemptSummary, BankQuestion, Flashcard, ManagedTest, Mistake, QuestionImport, Result, RevisionTask, StudentTest } from "../../src/contracts/assessment";
import type { Doubt, ManagedDoubt, Note, Playback, RefundUsage, StudentCourse, StudentDocument, StudentHome, StudentLesson } from "../../src/contracts/learning";
import type { ManagedReport, ManagedTask, Marking, Report, StudentTask, WrittenWork } from "../../src/contracts/marking";
import type { FileRecord, ManagedDocument, ManagedVideo, VideoPreview } from "../../src/contracts/materials";
import type { Locale } from "../../src/i18n/locales";
import { algebraDraft, exampleIds } from "./catalogue-examples";

/**
 * Made-up lessons, tests and work that both sides test with. They continue the algebra course in catalogue-examples.ts,
 * which the student of commerce-examples.ts bought. Tests must not change them.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const learningIds = {
  file: uuid(801),
  picture: uuid(802),
  video: uuid(811),
  document: uuid(821),
  test: uuid(831),
  essay: uuid(841),
  playback: uuid(851),
  note: uuid(861),
  folder: uuid(862),
  doubt: uuid(871),
  message: uuid(872),
  question: uuid(901),
  choicePart: uuid(902),
  rightOption: uuid(903),
  wrongOption: uuid(904),
  numberPart: uuid(905),
  writtenPart: uuid(906),
  import: uuid(911),
  attempt: uuid(921),
  mistake: uuid(931),
  revisionTask: uuid(941),
  card: uuid(951),
  paragraph: uuid(961),
  criterion: uuid(962),
  comment: uuid(963),
  marking: uuid(971),
  report: uuid(981),
  delivery: uuid(982),
};
const course = algebraDraft.modules[0]!;
const [lesson, nextLesson] = [course.lessons[0]!, course.lessons[1]!];
const at = "2027-01-05T02:00:00.000Z";
const later = "2027-01-05T03:00:00.000Z";
const courseId = exampleIds.algebra;
const studentName = "Test Student";
const title = { en: "Example practice", "zh-HK": "示例練習" };
const both = (en: string, zh: string) => ({ en: [{ kind: "text" as const, text: en }], "zh-HK": [{ kind: "text" as const, text: zh }] });
const words = (en: string) => [{ kind: "text" as const, text: en }];
const item = { courseId, version: 2, latest: 1, hasChanges: false, archived: false, updatedAt: at };

export const exampleFile: FileRecord = {
  id: learningIds.file,
  purpose: "document",
  name: "example-notes.pdf",
  type: "application/pdf",
  bytes: 120_000,
  state: "ready",
  refusedBecause: null,
};
export const exampleDocument: ManagedDocument = {
  ...item,
  id: learningIds.document,
  title: { en: "Example notes", "zh-HK": "示例筆記" },
  language: "en",
  file: exampleFile,
  pages: 3,
  versions: [{ number: 1, fileId: learningIds.file, pages: 3, finishedAt: at, change: "" }],
};
export const exampleVideo: ManagedVideo = {
  id: learningIds.video,
  courseId,
  version: 2,
  title: { en: "Example video", "zh-HK": "示例影片" },
  state: "ready",
  durationSeconds: 600,
  chapters: [{ atSeconds: 0, title: { en: "Start", "zh-HK": "開始" } }],
  captions: ["en", "zh-HK"],
  archived: false,
  updatedAt: at,
};

export const exampleStudentCourse = (locale: Locale): StudentCourse => ({
  courseId,
  title: algebraDraft.title[locale],
  number: 1,
  state: "active",
  startsAt: "2027-01-04T02:03:00.000Z",
  endsAt: "2028-01-04T02:03:00.000Z",
  progress: { lessonsDone: 0, lessons: 3, watchedPercent: 20 },
  continueWith: { id: lesson.id, title: lesson.title[locale] },
  modules: algebraDraft.modules.map((part) => ({
    id: part.id,
    title: part.title[locale],
    lessons: part.lessons.map(({ id, title: name, minutes }) => ({
      id,
      title: name[locale],
      minutes,
      state: id === lesson.id ? "started" : "notStarted",
      holds: id === lesson.id ? ["video", "document", "test", "task"] : [],
    })),
  })),
});
export const exampleLesson = (locale: Locale): StudentLesson => ({
  courseId,
  courseTitle: algebraDraft.title[locale],
  number: 1,
  moduleTitle: course.title[locale],
  id: lesson.id,
  title: lesson.title[locale],
  state: "started",
  video: {
    id: learningIds.video,
    title: exampleVideo.title[locale],
    durationSeconds: 600,
    chapters: [{ atSeconds: 0, title: exampleVideo.chapters[0]!.title[locale] }],
    captions: ["en", "zh-HK"],
    resumeAt: 120,
    watchedPercent: 20,
  },
  documents: [{ id: learningIds.document, number: 1, title: exampleDocument.title[locale], pages: 3, language: "en" }],
  tests: [{ id: learningIds.test, title: title[locale], minutes: null, lastAttemptId: null }],
  tasks: [{ id: learningIds.essay, title: "Example essay", kind: "essay", dueAt: null, isSubmitted: false }],
  previous: null,
  next: { id: nextLesson.id, title: nextLesson.title[locale] },
});
export const examplePlayback: Playback = {
  playbackId: learningIds.playback,
  player: { kind: "simulated", src: "/api/v1/simulated-videos/example" },
  asksAgainAt: later,
  resumeAt: 120,
  transcripts: [{ language: "en", cues: [{ from: 0, to: 4.5, text: "A made-up line." }] }],
};
export const exampleVideoPreview: VideoPreview = {
  player: examplePlayback.player,
  asksAgainAt: later,
  transcripts: examplePlayback.transcripts,
};
export const exampleStudentDocument = (locale: Locale): StudentDocument => ({
  id: learningIds.document,
  courseId,
  courseTitle: algebraDraft.title[locale],
  title: exampleDocument.title[locale],
  number: 1,
  pages: 3,
  language: "en",
  update: null,
  fileId: learningIds.file,
  canDownload: false,
  lastPage: 1,
  latest: 1,
  lessons: [{ id: lesson.id, title: lesson.title[locale] }],
});
export const exampleNote: Note = {
  id: learningIds.note,
  version: 1,
  kind: "note",
  text: "Check the sign.",
  colour: "yellow",
  folderId: null,
  place: { kind: "lesson", courseId, lessonId: lesson.id, videoId: learningIds.video, atSeconds: 125 },
  placeTitle: lesson.title.en,
  canOpenPlace: true,
  createdAt: at,
  updatedAt: at,
};
export const exampleHome: StudentHome = {
  firstName: "Test",
  continueWith: [
    { courseId, courseTitle: algebraDraft.title.en, lesson: { id: lesson.id, title: lesson.title.en }, resumeAt: 120, lessonsDone: 0, lessons: 3 },
  ],
  dueTasks: [],
  openAttempts: [],
  recentResults: [{ attemptId: learningIds.attempt, title: title.en, marks: 2, outOf: 4 }],
  revisionTasks: [],
  cardsDue: 1,
  mistakesOpen: 1,
  unread: 0,
};
export const exampleUsage: RefundUsage = {
  placesTaken: null,
  deletedAccounts: null,
  courses: [
    {
      courseId,
      title: algebraDraft.title,
      watchedPercent: 20,
      lessonsOpened: 1,
      lessons: 3,
      documentsOpened: 1,
      testsStarted: 1,
      worksSubmitted: 0,
      lastUsedAt: at,
    },
  ],
};

const doubt = {
  id: learningIds.doubt,
  subject: "Why does the sign change?",
  courseId,
  courseTitle: algebraDraft.title.en,
  createdAt: at,
  updatedAt: later,
  place: { kind: "lesson" as const, lessonId: lesson.id, videoId: learningIds.video, atSeconds: 125 },
  number: 1,
  placeTitle: lesson.title.en,
  canOpenPlace: true,
};
export const exampleDoubt: Doubt = {
  ...doubt,
  state: "open",
  messages: [{ id: learningIds.message, at, from: "student", byName: null, text: "I am lost at this step.", pictures: [] }],
};
export const exampleManagedDoubt: ManagedDoubt = {
  ...doubt,
  state: "open",
  version: 1,
  studentName,
  isEscalated: false,
  messages: [{ id: learningIds.message, at, from: "student", byName: studentName, text: "I am lost at this step.", pictures: [] }],
  canReply: true,
  actions: ["close"],
};

/** One question with one part of each kind. The right answers are x = 3 and 12. */
export const exampleQuestion: BankQuestion = {
  id: learningIds.question,
  version: 2,
  latest: 1,
  hasChanges: false,
  archived: false,
  updatedAt: at,
  isUsed: true,
  content: {
    subject: algebraDraft.subject,
    topic: "Quadratic equations",
    difficulty: "easy",
    paper: null,
    rights: { kind: "ownWork", note: "" },
    stem: both("Let \\(x^2 = 9\\) and \\(x > 0\\).", "設 \\(x^2 = 9\\)，且 \\(x > 0\\)。"),
    parts: [
      {
        id: learningIds.choicePart,
        kind: "choice",
        marks: 1,
        prompt: both("Find \\(x\\).", "求 \\(x\\)。"),
        explanation: both("3 times 3 is 9.", "3 乘 3 等於 9。"),
        options: [
          { id: learningIds.wrongOption, content: both("9", "9") },
          { id: learningIds.rightOption, content: both("3", "3") },
        ],
        correctIds: [learningIds.rightOption],
      },
      {
        id: learningIds.numberPart,
        kind: "number",
        marks: 1,
        prompt: both("Find \\(4x\\).", "求 \\(4x\\)。"),
        explanation: both("4 times 3 is 12.", "4 乘 3 等於 12。"),
        answer: "12",
        tolerance: "0",
        unit: "",
      },
      {
        id: learningIds.writtenPart,
        kind: "written",
        marks: 2,
        prompt: both("Explain your steps.", "解釋你的步驟。"),
        explanation: both("Take the square root.", "取平方根。"),
        guide: both("One mark for each step.", "每個步驟一分。"),
        canAttach: false,
      },
    ],
  },
};
export const exampleTest: ManagedTest = {
  ...item,
  id: learningIds.test,
  title,
  marks: 4,
  content: {
    title,
    kind: "practice",
    instructions: { en: null, "zh-HK": null },
    minutes: null,
    attempts: null,
    shuffle: false,
    writtenMarkedBy: "self",
    questions: [{ id: learningIds.question, number: 1 }],
  },
};
export const exampleStudentTest: StudentTest = {
  id: learningIds.test,
  courseId,
  courseTitle: algebraDraft.title.en,
  title: title.en,
  kind: "practice",
  minutes: null,
  questions: 1,
  marks: 4,
  attemptsLeft: null,
  openAttemptId: null,
  lastAttemptId: learningIds.attempt,
};
export const exampleImport: QuestionImport = {
  id: learningIds.import,
  version: 1,
  fileName: "example.csv",
  state: "checked",
  createdAt: at,
  counts: { valid: 1, duplicate: 0, warning: 0, rejected: 1 },
  problems: [{ line: 3, column: "answer_json", problem: "badAnswer", isWarning: false }],
  hash: "a".repeat(64),
  canCommit: false,
  canReverse: false,
};

const choicePart = {
  id: learningIds.choicePart,
  kind: "choice" as const,
  marks: 1,
  prompt: words("Find \\(x\\)."),
  options: [
    { id: learningIds.wrongOption, content: words("9") },
    { id: learningIds.rightOption, content: words("3") },
  ],
  chooseMany: false,
};
const numberPart = { id: learningIds.numberPart, kind: "number" as const, marks: 1, prompt: words("Find \\(4x\\)."), unit: "" };
const writtenPart = { id: learningIds.writtenPart, kind: "written" as const, marks: 2, prompt: words("Explain your steps."), canAttach: false };
const stem = words("Let \\(x^2 = 9\\) and \\(x > 0\\).");
const unanswered = { answer: null, isFlagged: false, revision: 0 };
export const exampleAttempt: Attempt = {
  id: learningIds.attempt,
  title: title.en,
  state: "open",
  startedAt: at,
  now: at,
  endsAt: null,
  extraPercent: 0,
  instructions: null,
  questions: [
    {
      id: learningIds.question,
      language: "en",
      stem,
      parts: [
        { part: choicePart, ...unanswered },
        { part: numberPart, ...unanswered },
        { part: writtenPart, ...unanswered },
      ],
    },
  ],
};
const wrongChoice = {
  id: learningIds.choicePart,
  part: choicePart,
  answer: { kind: "choice" as const, optionIds: [learningIds.wrongOption] },
  outcome: "wrong" as const,
  marks: 0,
  right: { optionIds: [learningIds.rightOption], value: null },
  explanation: words("3 times 3 is 9."),
  guide: null,
  comment: null,
  seconds: 20,
};
/** One wrong, one right, and one that the student marked. */
export const exampleResult: Result = {
  attemptId: learningIds.attempt,
  testId: learningIds.test,
  title: title.en,
  state: "final",
  submittedAt: later,
  endedByTime: false,
  extraPercent: 0,
  marks: 1,
  outOf: 2,
  selfMarks: 1,
  selfOutOf: 2,
  correction: null,
  topics: [{ topic: "Quadratic equations", marks: 1, outOf: 2 }],
  questions: [
    {
      id: learningIds.question,
      language: "en",
      topic: "Quadratic equations",
      stem,
      lesson: { courseId, lessonId: lesson.id, title: lesson.title.en },
      parts: [
        wrongChoice,
        {
          id: learningIds.numberPart,
          part: numberPart,
          answer: { kind: "number", typed: "12" },
          outcome: "right",
          marks: 1,
          right: { optionIds: [], value: "12" },
          explanation: words("4 times 3 is 12."),
          guide: null,
          comment: null,
          seconds: 15,
        },
        {
          id: learningIds.writtenPart,
          part: writtenPart,
          answer: { kind: "written", text: "I took the square root.", fileIds: [] },
          outcome: "selfMarked",
          marks: 1,
          right: null,
          explanation: words("Take the square root."),
          guide: words("One mark for each step."),
          comment: null,
          seconds: 60,
        },
      ],
    },
  ],
  canRetry: true,
};
export const exampleAttemptSummary: AttemptSummary = {
  id: learningIds.attempt,
  title: title.en,
  state: "final",
  startedAt: at,
  marks: 1,
  outOf: 2,
  canOpen: true,
};
export const exampleMistake: Mistake = {
  id: learningIds.mistake,
  version: 1,
  subject: algebraDraft.subject,
  topic: "Quadratic equations",
  question: { language: "en", stem, part: wrongChoice },
  reason: "careless",
  note: null,
  isResolved: false,
  tries: [{ attemptId: learningIds.attempt, at: later, isRight: false }],
  timesWrong: 1,
};
export const exampleRevisionTask: RevisionTask = {
  id: learningIds.revisionTask,
  version: 1,
  title: "Try square roots again",
  dueOn: "2027-01-08",
  isDone: false,
  about: { kind: "mistake", mistakeId: learningIds.mistake },
};
export const exampleFlashcard: Flashcard = {
  id: learningIds.card,
  version: 1,
  front: "The square root of 9",
  back: "3",
  subject: algebraDraft.subject,
  topic: null,
  noteId: null,
  box: 0,
  dueOn: "2027-01-05",
  lastRating: null,
};

const essayTitle = { en: "Example essay", "zh-HK": "示例作文" };
const criterionName = { en: "Content", "zh-HK": "內容" };
export const exampleTask: ManagedTask = {
  ...item,
  id: learningIds.essay,
  title: essayTitle,
  content: {
    title: essayTitle,
    kind: "essay",
    prompt: both("Write about a made-up trip.", "寫一次虛構的旅行。"),
    fileIds: [],
    length: { from: 200, to: 400 },
    minutes: 60,
    dueAfterDays: null,
    late: "accept",
    canAttach: true,
    markedBy: "self",
    criteria: [{ id: learningIds.criterion, name: criterionName, maximum: 10, description: both("Clear ideas.", "意念清晰。") }],
    guide: both("Look for three ideas.", "找出三個意念。"),
    exampleAnswer: { en: null, "zh-HK": null },
  },
};
const paragraphs = [{ id: learningIds.paragraph, text: "I went to a made-up island." }];
export const exampleStudentTask: StudentTask = {
  id: learningIds.essay,
  courseId,
  courseTitle: algebraDraft.title.en,
  number: 1,
  title: essayTitle.en,
  kind: "essay",
  prompt: words("Write about a made-up trip."),
  files: [],
  length: { from: 200, to: 400 },
  minutes: 60,
  dueAt: null,
  late: "accept",
  canAttach: true,
  markedBy: "self",
  criteria: [{ id: learningIds.criterion, name: criterionName.en, maximum: 10, description: words("Clear ideas.") }],
  state: "submitted",
  draft: { revision: 3, plan: "Island, storm, home", paragraphs, files: [], savedAt: at },
  versions: [
    { number: 1, taskNumber: 1, submittedAt: later, isLate: false, paragraphs, files: [], selfCheck: null, reportId: null },
  ],
  guide: words("Look for three ideas."),
  exampleAnswer: null,
  canSubmit: false,
};

/** The same essay after the access to its course ended. */
export const exampleWrittenWork: WrittenWork = {
  taskId: learningIds.essay,
  kind: "essay",
  title: essayTitle.en,
  savedAt: at,
  submittedAt: later,
  draft: { plan: "Island, storm, home", paragraphs },
  versions: [{ number: 1, submittedAt: later, isLate: false, paragraphs }],
};

const comment = { id: learningIds.comment, paragraphId: learningIds.paragraph, about: "content" as const, text: "Say what you saw." };
export const exampleMarking: Marking = {
  id: learningIds.marking,
  version: 1,
  source: "task",
  title: essayTitle,
  courseId,
  studentName,
  submittedAt: later,
  isLate: false,
  state: "waiting",
  assigneeName: null,
  isDisputed: false,
  work: {
    kind: "task",
    number: 1,
    prompt: exampleTask.content.prompt,
    guide: exampleTask.content.guide,
    criteria: exampleTask.content.criteria,
    paragraphs,
    files: [],
    others: [],
  },
  draft: { criteria: [{ criterionId: learningIds.criterion, marks: null }], comments: [], overall: null, nextSteps: null },
  disputeMessage: null,
  reports: [],
  canEdit: false,
  actions: ["take"],
};
export const exampleReport: Report = {
  id: learningIds.report,
  number: 1,
  taskId: learningIds.essay,
  workNumber: 1,
  title: essayTitle,
  studentName,
  reviewerName: "Test Tutor",
  releasedAt: "2027-01-06T02:00:00.000Z",
  isCurrent: true,
  replacedBy: null,
  marks: 7.5,
  outOf: 10,
  criteria: [{ id: learningIds.criterion, name: criterionName, marks: 7.5, maximum: 10 }],
  paragraphs,
  comments: [comment],
  overall: "A good start.",
  nextSteps: "Add one more idea.",
  asksRewrite: true,
  canDispute: true,
};
export const exampleManagedReport: ManagedReport = {
  report: exampleReport,
  version: 1,
  openedAt: null,
  deliveries: [{ id: learningIds.delivery, channel: "site", state: "sent", at: "2027-01-06T02:00:00.000Z", isResend: false }],
  canSend: true,
};
