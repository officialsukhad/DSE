import type { AiDraft, AssistantOptions, Conversation, ManagedAi } from "../../src/contracts/assistant";
import type { Banner, Campaign, ManagedAnnouncement, ManagedBanner } from "../../src/contracts/campaigns";
import type { Achievements, Certificate, CertificateCheck, ManagedCertificate } from "../../src/contracts/certificates";
import type { Board, CommunityProfile, Decision, ManagedBoard, ModerationCase, Post, Thread, ThreadSummary } from "../../src/contracts/community";
import type { DailyGame, GameAttempt, GameQuestion, GameResult, GameSet } from "../../src/contracts/daily-game";
import type { CompensationRule, Dispute, Earning, FinanceReport, Referral, Settlement, SettlementProblem, Subscription, SubscriptionPlan } from "../../src/contracts/finance";
import type { Comparison, JupasPlan, JupasRelease, ManagedProgramme } from "../../src/contracts/jupas";
import type { AccessPreview, Analytics, AuditEntry, Enrolment, Integration, Learner, LibraryItem, SiteMedia, SiteMenus, SiteSettings, Status, VideoUsage } from "../../src/contracts/operations";
import type { CoursePerformance, CourseStudent, Performance, Period } from "../../src/contracts/performance";
import type { ExamDates, ExamRelease, PlanEntries, PlanProposal, StudyPlan } from "../../src/contracts/planner";
import type { DataRequest, Feedback, ManagedDataRequest, ManagedFeedback, NotificationPreferences, Preferences, RetentionItem } from "../../src/contracts/requests";
import type { Escalation, ReplyTemplate, SupportOptions, SupportReport, TicketCase } from "../../src/contracts/support-desk";
import { algebraDraft, exampleIds } from "./catalogue-examples";
import { exampleAttempt, exampleQuestion, exampleResult, learningIds } from "./learning-examples";

/**
 * Made-up plans, posts, games and records that both sides test with, for S08 to S13. They continue the same student and
 * course as learning-examples.ts. The institution, the programme and its rule are invented. Tests must not change them.
 */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const operationsIds = {
  entry: uuid(1001),
  proposal: uuid(1002),
  examDate: uuid(1003),
  release: uuid(1004),
  scenario: uuid(1011),
  certificate: uuid(1021),
  board: uuid(1031),
  thread: uuid(1032),
  firstPost: uuid(1033),
  reply: uuid(1034),
  decision: uuid(1035),
  moderationCase: uuid(1036),
  ticket: uuid(1041),
  escalation: uuid(1042),
  template: uuid(1043),
  staff: uuid(1044),
  game: uuid(1051),
  gameQuestion: uuid(1052),
  conversation: uuid(1061),
  studentMessage: uuid(1062),
  aiMessage: uuid(1063),
  aiDraft: uuid(1064),
  learner: uuid(1071),
  access: uuid(1072),
  preview: uuid(1073),
  media: uuid(1074),
  campaign: uuid(1081),
  banner: uuid(1082),
  show: uuid(1083),
  announcement: uuid(1084),
  settlement: uuid(1091),
  problem: uuid(1092),
  dispute: uuid(1093),
  rule: uuid(1094),
  earning: uuid(1095),
  plan: uuid(1096),
  subscription: uuid(1097),
  tutor: uuid(1098),
  order: uuid(1099),
  dataRequest: uuid(1101),
  feedback: uuid(1102),
};
const ids = operationsIds;
const at = "2027-01-05T02:00:00.000Z";
const later = "2027-01-05T03:00:00.000Z";
const midnight = "2027-01-05T16:00:00.000Z";
const day = "2027-01-05";
const nextDay = "2027-01-06";
const courseId = exampleIds.algebra;
const lessonId = algebraDraft.modules[0]!.lessons[0]!.id;
const title = { en: "Example title", "zh-HK": "示例標題" };
const subject = "mathematics";
const studentName = "Test Student";
const enough = { state: "ready", percent: 75, of: 20 } as const;
const tooLittle = { state: "insufficient", of: 3, needed: 10 } as const;
const order = { id: ids.order, number: "TEST-0001" };
const course = { id: courseId, title };

// ---- S08 ----

export const examplePlan: StudyPlan = {
  version: 1,
  settings: {
    examYear: 2028,
    form: "s5",
    subjects: [{ subject, target: "5", weakTopics: ["Quadratic equations"] }],
    weekdayMinutes: [60, 60, 0, 60, 60, 120, 0],
    sessionMinutes: 30,
    breakMinutes: 5,
    weeklyGoalMinutes: 300,
  },
  today: day,
  isOutdated: false,
  reminders: { dailyAt: "18:30", weekly: true },
};
const entryContent = { kind: "study", title: "Quadratic equations", subject, day, startsAt: "19:00", minutes: 30 } as const;
export const exampleEntries: PlanEntries = {
  entries: [
    { ...entryContent, id: ids.entry, version: 1, isDone: false, isMissed: false, source: "plan", isKept: false, reason: "weakTopic", link: { kind: "lesson", courseId, lessonId } },
  ],
  fixed: [{ kind: "taskDue", title: "Example essay", subject, day: nextDay, startsAt: null, taskId: learningIds.essay }],
  days: [{ day, plannedMinutes: 30, availableMinutes: 60 }],
  missedBefore: 0,
};
export const exampleProposal: PlanProposal = {
  id: ids.proposal,
  kind: "plan",
  expiresAt: later,
  to: "2027-02-01",
  added: [{ ...entryContent, day: nextDay, reason: "nextLesson" }],
  moved: [{ entryId: ids.entry, title: "Quadratic equations", from: day, to: nextDay }],
  removed: [],
  kept: 1,
  overloadedDays: [{ day: nextDay, plannedMinutes: 90, availableMinutes: 60 }],
  notPlaced: [{ title: "Mock paper", minutes: 120, dueOn: nextDay }],
};
const source = { name: "Example Examinations Office", url: "https://example.test/dates", checkedOn: day };
export const exampleExamDates: ExamDates = { year: 2028, source, items: [{ id: ids.examDate, subject, title: "Mathematics Paper 1", day: "2028-04-12", startsAt: "08:30" }] };
const release = { id: ids.release, version: 1, year: 2028, number: 1, state: "draft", source, note: null, updatedAt: at, canEdit: true, actions: ["submit"] } as const;
export const exampleExamRelease: ExamRelease = { ...release, actions: ["submit"], items: [{ id: ids.examDate, subject, title: { en: "Mathematics Paper 1", "zh-HK": "數學 卷一" }, day: "2028-04-12", startsAt: "08:30" }] };

const figures = {
  watchedSeconds: 3600,
  timedSeconds: 1800,
  goalMinutes: 300,
  accuracy: enough,
  secondsPerAnswer: 45.5,
  activeDays: 3,
  lessonsDone: 2,
  testsDone: 1,
  tasksSubmitted: 0,
  mistakesAdded: 2,
  mistakesResolved: 1,
  plannedDone: 3,
  plannedTotal: 5,
};
export const examplePerformance: Performance = {
  ...figures,
  from: "2026-12-07",
  to: day,
  asOf: at,
  days: 30,
  topics: [
    { subject, subjectName: "Mathematics", topic: "Algebra", mastery: enough },
    { subject, subjectName: "Mathematics", topic: "Geometry", mastery: tooLittle },
  ],
  courses: [{ courseId, title: "Example course", lessonsDone: 2, lessons: 4 }],
  scores: [{ attemptId: learningIds.attempt, title: "Example practice", subject, at, percent: 66.7 }],
  targets: [{ subject, subjectName: "Mathematics", target: "5", accuracy: enough }],
  next: [{ kind: "openMistakes", count: 2 }],
};
export const examplePeriod: Period = { ...figures, key: "2026-W53", from: "2026-12-28", to: "2027-01-03", isFinal: false };
export const exampleCourseStudent: CourseStudent = { studentId: ids.learner, name: studentName, lessonsDone: 2, lessons: 4, accuracy: enough, tasksSubmitted: 0, tasks: 1, lastActiveOn: day, accessEndsAt: "2028-01-05T16:00:00.000Z" };
export const exampleCoursePerformance: CoursePerformance = {
  asOf: at,
  students: 1,
  activeLast7Days: 1,
  accuracy: enough,
  topics: [{ topic: "Algebra", mastery: enough }],
  lessons: [{ lessonId, title: "Example lesson", finished: 1, started: 1 }],
  tests: [{ testId: learningIds.test, title: "Example practice", attempts: 1, average: tooLittle }],
};

/** 1.5 x English + best 3 + 0.2 x next best, with Biology counted at 1.3. An invented programme. */
export const exampleProgramme: ManagedProgramme = {
  revision: 1,
  code: "JS0001",
  title: { en: "Example Studies", "zh-HK": "示例課程" },
  institution: { en: "Example University", "zh-HK": "示例大學" },
  area: "science",
  requirements: [
    { kind: "level", subject: "chinese", atLeast: "3" },
    { kind: "attained" },
    { kind: "oneOf", count: 1, subjects: ["biology", "chemistry"], atLeast: "3" },
  ],
  scoreRule: {
    points: { "1": 100, "2": 200, "3": 300, "4": 400, "5": 550, "5*": 700, "5**": 850 },
    steps: [
      { count: 1, subjects: ["english"], weight: 150 },
      { count: 3, subjects: [], weight: 100 },
      { count: 1, subjects: [], weight: 20 },
    ],
    weights: { biology: 130 },
    excluded: ["citizenship"],
  },
  earlierScores: [{ year: 2026, kind: "median", score: 2350 }],
  source,
};
export const exampleJupasPlan: JupasPlan = {
  version: 1,
  scenarios: [
    {
      id: ids.scenario,
      name: "What I hope for",
      grades: [
        { subject: "chinese", level: "4", name: null },
        { subject: "english", level: "5", name: null },
        { subject: "mathematics", level: "4", name: null },
        { subject: "citizenship", level: "1", name: null },
        { subject: "biology", level: "4", name: null },
        { subject: "economics", level: "3", name: null },
      ],
    },
  ],
  choices: ["JS0001"],
  checklist: ["account"],
};
/**
 * What the rule above gives for these grades, in hundredths. English 5.5 x 1.5 = 8.25. Then Biology 4 x 1.3 = 5.2,
 * Chinese 4 and Mathematics 4 = 13.2. Then Economics 3 x 0.2 = 0.6. Together 22.05.
 * The highest is 8.5 x (1.5 + 1.3 + 1 + 1 + 0.2) = 42.5. Both sides test the engine and the page with it.
 */
export const exampleComparison: Comparison = {
  data: { year: 2028, number: 1, publishedAt: at },
  items: [
    {
      code: "JS0001",
      title: "Example Studies",
      institution: "Example University",
      requirements: exampleProgramme.requirements.map((requirement) => ({ requirement, isMet: true })),
      score: {
        total: 2205,
        highest: 4250,
        counted: [
          { subject: "english", points: 550, weight: 150 },
          { subject: "biology", points: 400, weight: 130 },
          { subject: "chinese", points: 400, weight: 100 },
          { subject: "mathematics", points: 400, weight: 100 },
          { subject: "economics", points: 300, weight: 20 },
        ],
      },
      earlierScores: exampleProgramme.earlierScores,
      source,
    },
  ],
  notFound: [],
};
export const exampleJupasRelease: JupasRelease = { ...release, actions: ["submit"], programmes: 1 };

export const exampleCertificate: Certificate = { id: ids.certificate, code: "ABCD-EFGH-2345", holderName: studentName, courseTitle: title, tutorName: "Test Tutor", completedOn: day, issuedOn: day, state: "valid" };
export const exampleCertificateCheck: CertificateCheck = { state: "valid", holderName: studentName, courseTitle: title, completedOn: day, issuedOn: day };
export const exampleManagedCertificate: ManagedCertificate = { ...exampleCertificate, version: 1, learnerId: ids.learner, revokedReason: null, canRevoke: true };
export const exampleAchievements: Achievements = { items: [{ kind: "firstLesson", reachedAt: at, done: 1, needed: 1 }, { kind: "tenMistakesResolved", reachedAt: null, done: 1, needed: 10 }] };

// ---- S09 ----

export const exampleProfile: CommunityProfile = { pseudonym: "QuietPanda", canRenameFrom: null, guidelinesVersion: 1, acceptedVersion: 1, state: "active", until: null };
export const exampleBoard: Board = { id: ids.board, kind: "global", title, description: null, subject: null, courseId: null, isMember: true, canPost: true, slowModeSeconds: 0 };
const author = { id: "reader-specific-1", name: "QuietPanda", role: "student", isMe: false } as const;
const threadShape = {
  id: ids.thread,
  title: "How do you plan a week?",
  tags: ["planning"],
  author,
  createdAt: at,
  lastPostAt: later,
  replies: 1,
  helpful: 1,
  isPinned: false,
  isLocked: false,
  isAnswered: false,
  state: "visible",
  mine: { isSaved: false, isFollowed: true, isMuted: false },
} as const;
export const exampleThreadSummary: ThreadSummary = { ...threadShape, tags: ["planning"], boardId: ids.board, excerpt: "I lose track by Wednesday." };
export const examplePost: Post = {
  id: ids.firstPost,
  threadId: ids.thread,
  parentId: null,
  body: "I lose track by Wednesday. What works for you?",
  author,
  createdAt: at,
  editedAt: null,
  revision: 1,
  state: "visible",
  helpful: 1,
  isHelpfulToMe: false,
  isAnswer: false,
  actions: ["reply", "react", "report"],
};
export const exampleThread: Thread = { ...threadShape, tags: ["planning"], boardId: ids.board, version: 1, board: exampleBoard, first: examplePost };
/** What is left of a reply that a moderator removed: a gap, with nothing of what it said or who wrote it. */
export const exampleRemovedReply: Post = { ...examplePost, id: ids.reply, parentId: ids.firstPost, body: null, author: null, state: "removed", helpful: 0, actions: [] };
export const exampleDecision: Decision = { id: ids.decision, kind: "hide", reason: "personalDetails", at, until: null, body: "Call me on …", appeal: "none", canAppealUntil: "2027-01-19T02:00:00.000Z" };
export const exampleModerationCase: ModerationCase = {
  id: ids.moderationCase,
  version: 1,
  kind: "report",
  state: "open",
  createdAt: at,
  boardTitle: title,
  threadTitle: "How do you plan a week?",
  excerpt: "Call me on …",
  reasons: ["personalDetails"],
  reports: 1,
  post: { id: ids.reply, threadId: ids.thread, body: "Call me on …", at, state: "visible", before: [{ body: examplePost.body!, authorName: "QuietPanda" }] },
  author: { name: "LoudTiger", state: "active", earlierDecisions: 0 },
  notes: [{ at, reason: "personalDetails", note: null }],
  appeal: null,
  history: [],
  actions: ["dismiss", "hide", "remove", "limit"],
};
export const exampleManagedBoard: ManagedBoard = { id: ids.board, version: 1, kind: "global", title, description: null, subject: null, slowModeSeconds: 0, isHeldFirst: false, isOpen: true, members: 0 };

export const exampleSupportOptions: SupportOptions = { isOpenNow: true, opensAt: null, hours: { from: "10:00", to: "18:00" } };
export const exampleCase: TicketCase = {
  ticketId: ids.ticket,
  version: 1,
  queue: "payments",
  priority: "normal",
  answerBy: later,
  assignee: { personId: ids.staff, name: "Test Support" },
  escalation: { id: ids.escalation, to: "finance", state: "waiting", question: "Was this paid twice?", answer: null, askedAt: at, answeredAt: null },
  feedback: null,
  canAssign: true,
  canEscalate: false,
};
export const exampleEscalation: Escalation = { id: ids.escalation, version: 1, to: "finance", state: "waiting", question: "Was this paid twice?", answer: null, askedAt: at, order, course: null };
export const exampleTemplate: ReplyTemplate = { id: ids.template, version: 1, name: "Payment received", queue: "payments", text: { en: "We have received your payment.", "zh-HK": "我們已收到你的付款。" }, archived: false };
export const exampleSupportReport: SupportReport = {
  from: "2026-12-07",
  to: day,
  asOf: at,
  opened: 4,
  closed: 2,
  reopened: 1,
  waiting: 2,
  late: 0,
  firstAnswerMinutes: 45,
  closingMinutes: null,
  answeredInTime: tooLittle,
  stars: { average: null, count: 0 },
  queues: [{ queue: "payments", opened: 4, waiting: 2 }],
};

// ---- S10 ----

export const exampleDailyGame: DailyGame = {
  day,
  now: at,
  closesAt: midnight,
  items: [{ subject, subjectName: "Mathematics", state: "ready", questions: 5, attemptId: null, streakDays: 2, bestStreakDays: 4 }],
};
const paper = exampleAttempt.questions[0]!;
export const exampleGame: GameAttempt = {
  id: ids.game,
  subject,
  subjectName: "Mathematics",
  day,
  now: at,
  closesAt: midnight,
  questions: ["Algebra", "Algebra", "Geometry", "Geometry", "Geometry"].map((topic, i) => ({ question: { ...paper, id: uuid(1500 + i) }, topic, hasHint: i === 0, hint: null })),
};
export const exampleGameResult: GameResult = {
  attemptId: ids.game,
  subject,
  subjectName: "Mathematics",
  day,
  finishedAt: later,
  endedByMidnight: false,
  marks: 4,
  outOf: 5,
  questions: exampleResult.questions,
  hintsUsed: 1,
  streakDays: 3,
};
export const exampleGameQuestion: GameQuestion = {
  id: ids.gameQuestion,
  version: 1,
  question: { id: exampleQuestion.id, subject, topic: "Algebra", difficulty: "easy", kinds: ["choice"], marks: 1, excerpt: { en: "What is …", "zh-HK": "甚麼是……" } },
  number: 1,
  authorName: "Test Tutor",
  state: "waiting",
  hint: { en: "Try a small number first.", "zh-HK": "先試一個細小的數。" },
  isBilingual: true,
  isInTest: false,
  usedOn: null,
  canDecide: true,
};
export const exampleGameSet: GameSet = { subject, day: nextDay, version: 0, state: "short", size: 5, questions: [{ id: ids.gameQuestion, topic: "Algebra", excerpt: "What is …", isReserve: false }], players: 0 };

// ---- S12 ----

export const exampleAssistantOptions: AssistantOptions = {
  tutor: { state: "off", messagesLeft: 0, resetsAt: null },
  drafts: { state: "off", draftsLeft: 0, resetsAt: null },
  isPausedForTest: false,
  isSimulated: false,
};
const citation = { kind: "lesson", courseId, lessonId, title: "Example lesson", atSeconds: 90, canOpen: true } as const;
export const exampleConversation: Conversation = {
  id: ids.conversation,
  title: "Quadratic equations",
  place: { kind: "lesson", courseId, lessonId, atSeconds: 90 },
  updatedAt: later,
  messages: [
    { from: "student", id: ids.studentMessage, at, text: "Why are there two answers?" },
    { from: "ai", id: ids.aiMessage, at, text: "A made-up answer from the stand-in.", outcome: "answered", sources: [citation], rating: null },
  ],
};
export const exampleAiDraft: AiDraft = { id: ids.aiDraft, courseId, kind: "questions", state: "ready", createdAt: at, questions: [exampleQuestion.content], text: null, sources: [citation], keptQuestionIds: [] };
export const exampleManagedAi: ManagedAi = {
  version: 1,
  tutorOn: false,
  draftsOn: false,
  messagesPerDay: 30,
  draftsPerDay: 10,
  monthlyLimitCents: 0,
  keepDays: 90,
  provider: "none",
  canTurnOn: false,
  spentCents: null,
  spentAsOf: null,
  isPausedByFailures: false,
  answered: 0,
  failed: 0,
  ratedWrong: 0,
};

// ---- S13 ----

const learnerSummary = { id: ids.learner, name: studentName, email: "student@example.test", state: "active", joinedOn: day, courses: 1 } as const;
const access = { id: ids.access, version: 1, course, state: "active", startsAt: at, endsAt: "2028-01-05T16:00:00.000Z", source: "order", order, canChange: true } as const;
export const exampleLearner: Learner = { ...learnerSummary, version: 1, access: [access], notes: [], devices: 1, openTickets: 0, mayBeSameAs: [], actions: ["changeAccess", "resetDevices", "block", "addNote"] };
export const exampleEnrolment: Enrolment = { ...access, learner: { id: ids.learner, name: studentName, email: "student@example.test" } };
export const exampleAccessPreview: AccessPreview = {
  id: ids.preview,
  expiresAt: later,
  change: { change: "extend", courseId, endsOn: "2028-02-05" },
  courseTitle: title,
  willChange: [{ learnerId: ids.learner, name: studentName, endsAtNow: access.endsAt, endsAtThen: "2028-02-05T16:00:00.000Z" }],
  skipped: [{ learnerId: ids.staff, name: null, why: "hasNone" }],
};
export const exampleLibraryItem: LibraryItem = { id: learningIds.video, kind: "video", title: "Example video", course: { id: courseId, title: "Example course" }, ownerName: "Test Tutor", state: "ready", isInPublishedCourse: true, updatedAt: at };
export const exampleVideoUsage: VideoUsage = { month: "2027-01", asOf: null, storedBytes: null, sentBytes: null, costUsCents: null, videos: 1, failedVideos: 0, withoutCaptions: 1, playingNow: 0, watchedSeconds: 3600, mostWatched: [] };
export const exampleSiteMedia: SiteMedia = { id: ids.media, version: 1, fileId: learningIds.picture, url: "/api/v1/public-files/example.png", width: 1200, height: 600, description: { en: "A desk with books", "zh-HK": "放了書本的書桌" }, credit: "", usedIn: 0, archived: false };
export const exampleMenus: SiteMenus = { header: [{ kind: "page", key: "courses" }], footer: [{ kind: "article", slug: "example-article", title }] };
export const exampleAuditEntry: AuditEntry = { id: "1", at, actor: { id: ids.staff, name: "Test Admin" }, action: "access.extend", about: { kind: "learner", id: ids.learner, label: studentName }, reason: "Agreed in TEST-0001", requestId: "req_example1", changes: [{ field: "endsAt", before: "2028-01-05", after: "2028-02-05" }] };
export const exampleSettings: SiteSettings = {
  version: 1,
  supportFrom: "10:00",
  supportTo: "18:00",
  holidays: [],
  communityOpen: true,
  gameOpen: true,
  maintenance: { state: "off", startsAt: null, endsAt: null, message: { en: "", "zh-HK": "" } },
};
export const exampleIntegration: Integration = { key: "video", state: "simulated", checkedAt: at, lastWorkedAt: at, waiting: 0, failed: 0 };
export const exampleStatus: Status = { checkedAt: at, items: [{ key: "website", state: "working" }, { key: "email", state: "unknown" }], maintenance: exampleSettings.maintenance };
export const exampleAnalytics: Analytics = {
  area: "sales",
  from: "2026-12-07",
  to: day,
  asOf: at,
  figures: [{ key: "revenueCents", value: 128000, before: null, of: 1, days: [{ day, value: 128000 }] }],
  courses: [{ courseId, title, sold: 1, revenueCents: 128000, completion: null }],
};

export const exampleCampaign: Campaign = {
  id: ids.campaign,
  version: 1,
  name: "January",
  state: "draft",
  startsAt: null,
  endsAt: null,
  audience: { who: "students", forms: ["s5"], subjects: [], hasCourseIds: [], lacksCourseIds: [courseId] },
  showsPerDay: 3,
  couponId: null,
  banners: 1,
  shown: 0,
  pressed: 0,
  orders: null,
  revenueCents: null,
  actions: ["schedule"],
};
const target = { kind: "course", slug: "example-course" } as const;
export const exampleManagedBanner: ManagedBanner = { id: ids.banner, version: 1, campaignId: ids.campaign, place: "studentHome", priority: 50, title, words: title, button: { en: "See the course", "zh-HK": "查看課程" }, mediaId: null, phoneMediaId: null, target, archived: false, shown: 0, pressed: 0 };
export const exampleBanner: Banner = { id: ids.banner, showId: ids.show, title: "Example title", words: "Example words", button: "See the course", picture: null, phonePicture: null, target };
export const exampleAnnouncement: ManagedAnnouncement = {
  id: ids.announcement,
  version: 1,
  title,
  words: { en: "A new lesson is ready.", "zh-HK": "新一課已準備好。" },
  audience: { kind: "course", courseId },
  target: { kind: "none" },
  isMarketing: false,
  alsoEmail: false,
  state: "draft",
  sendAt: null,
  sentAt: null,
  reaches: 1,
  read: 0,
  byName: "Test Tutor",
  actions: ["send", "schedule"],
};

export const exampleSettlement: Settlement = {
  id: ids.settlement,
  version: 1,
  reference: "TEST-JAN",
  from: "2027-01-01",
  to: day,
  currency: "HKD",
  state: "differs",
  lines: 2,
  paidCents: 128000,
  refundedCents: 0,
  feeCents: 4480,
  payoutCents: 123520,
  ledgerCents: 118000,
  differenceCents: 10000,
  receivedAt: at,
  acceptedBy: null,
  canAccept: false,
};
export const exampleProblem: SettlementProblem = { id: ids.problem, why: "notInLedger", payment: "test_payment_2", order: null, statementCents: 10000, ledgerCents: null, explanation: null };
export const exampleDispute: Dispute = { id: ids.dispute, version: 1, order, method: "visa", amountCents: 128000, state: "open", reason: "Not recognised", openedAt: at, answerBy: later, facts: [{ kind: "paidAt", value: at }], notes: [], canSendEvidence: true };
export const exampleRule: CompensationRule = { id: ids.rule, tutorId: ids.tutor, tutorName: "Test Tutor", course: null, shareBasisPoints: 5000, feesTakenOffFirst: true, startsOn: day, addedByName: "Test Finance" };
/** (128000 - 0 - 4480) x 50% = 61760. */
export const exampleEarning: Earning = {
  id: ids.earning,
  version: 1,
  tutor: { id: ids.tutor, name: "Test Tutor" },
  month: "2027-01",
  state: "working",
  currency: "HKD",
  salesCents: 128000,
  refundsCents: 0,
  feesCents: 4480,
  feesKnown: true,
  earnedCents: 61760,
  lines: [{ course, sold: 1, refunded: 0, salesCents: 128000, refundsCents: 0, shareBasisPoints: 5000, earnedCents: 61760 }],
  approvedAt: null,
  paidOn: null,
  actions: [],
};
const money = { orders: 1, salesCents: 128000, discountCents: 0, refundedCents: 0, disputedCents: 0, otherCents: 0, feesCents: 4480, netCents: 123520 };
export const exampleFinanceReport: FinanceReport = { from: "2027-01-01", to: day, asOf: at, currency: "HKD", total: money, unsettledCents: 123520, days: [{ day, ...money }], courses: [{ courseId, title, ...money }], methods: [{ method: "visa", ...money }] };
export const exampleSubscriptionPlan: SubscriptionPlan = { id: ids.plan, version: 1, title, description: title, priceCents: 19900, every: "month", courseIds: [courseId], isOpen: false };
export const exampleSubscription: Subscription = { id: ids.subscription, version: 1, plan: { id: ids.plan, title }, priceCents: 19900, every: "month", state: "active", startedAt: at, paidUntil: "2099-02-05T02:00:00.000Z", renewsAt: "2099-02-04T02:00:00.000Z", canCancel: true };
export const exampleReferral: Referral = { code: "EXAMPLE1", used: 1, waiting: 0, coupons: [] };

export const examplePreferences: Preferences = { version: 0, avatar: "none", academic: { examYear: 2028, form: "s5", subjects: [subject] }, display: { motion: "system", text: "normal", contrast: "system" } };
export const exampleNotificationPreferences: NotificationPreferences = { version: 0, groups: [{ group: "community", onSite: true, byEmail: false, canEmail: true }], quiet: { from: "22:00", to: "08:00" } };
export const exampleDataRequest: DataRequest = { id: ids.dataRequest, number: "DATA-0001", kind: "copy", state: "open", message: "Please send me my data.", createdAt: at, answerBy: "2027-02-14", answer: null, copy: null, canWithdraw: true };
export const exampleManagedDataRequest: ManagedDataRequest = {
  id: ids.dataRequest,
  number: "DATA-0002",
  kind: "deletion",
  state: "inWork",
  message: "Please delete my account.",
  createdAt: at,
  answerBy: "2027-02-14",
  answer: null,
  copy: null,
  version: 1,
  person: { id: ids.learner, name: studentName, email: "student@example.test" },
  assignee: "Test Admin",
  groups: [
    { group: "notes", records: 2, outcome: "delete", keptUntil: null },
    { group: "orders", records: 1, outcome: "keep", keptUntil: "2034-01-05" },
  ],
  actions: ["delete", "refuse"],
};
export const exampleRetention: RetentionItem = { id: ids.learner, kind: "account", label: studentName, lastUsedOn: "2025-12-01", records: 12 };
export const exampleFeedback: Feedback = { id: ids.feedback, kind: "contentMistake", at, message: "The second line has a wrong sign.", stars: null, state: "open", answer: null };
export const exampleManagedFeedback: ManagedFeedback = { ...exampleFeedback, version: 1, about: { kind: "lesson", courseId, lessonId }, title: "Example lesson", studentName: null };
