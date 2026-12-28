import { locales, type Locale } from "../i18n/locales";

/** The first part of each workspace's address, after the language. Public pages have none. */
export const workspaceSegments = {
  public: "",
  student: "student",
  tutor: "tutor",
  admin: "admin",
  finance: "finance",
  marketing: "marketing",
  support: "support-desk",
  content: "content",
  teachingAssistant: "teaching-assistant",
} as const;

export type Workspace = keyof typeof workspaceSegments;
export type SignedInWorkspace = Exclude<Workspace, "public">;

const allWorkspaces = Object.keys(workspaceSegments) as Workspace[];

export const signedInWorkspaces = allWorkspaces.filter(
  (workspace): workspace is SignedInWorkspace => workspace !== "public",
);

/** The workspace whose address starts with this part, if there is one. */
export const workspaceWithSegment = (segment: string): SignedInWorkspace | undefined =>
  signedInWorkspaces.find((workspace) => workspaceSegments[workspace] === segment);

interface DestinationDefinition {
  /** Address inside the workspace. Empty means the workspace's first page. */
  readonly page: string;
  /** The menus that list it. */
  readonly workspaces: readonly Workspace[];
  /** Menus whose entry opens the page of another workspace. */
  readonly opensIn?: Readonly<Partial<Record<Workspace, Workspace>>>;
}

/**
 * Every menu destination. The key also names its icon and its wording, `nav.<key>`.
 * Listing a destination here does not mean its page exists: a menu shows only pages that do.
 */
export const destinations = {
  home: { page: "", workspaces: allWorkspaces },
  courses: { page: "courses", workspaces: ["public", "student", "admin"], opensIn: { student: "public" } },
  digitalNotes: { page: "notes", workspaces: ["public", "student", "tutor", "content"] },
  mockTests: { page: "mock-tests", workspaces: ["public", "student", "tutor"] },
  ourTutors: { page: "tutors", workspaces: ["public"] },
  insights: { page: "insights", workspaces: ["public", "content"] },
  about: { page: "about", workspaces: ["public"] },
  contact: { page: "contact", workspaces: ["public"] },
  cart: { page: "cart", workspaces: ["public"] },
  myCourses: { page: "my-courses", workspaces: ["student", "tutor", "teachingAssistant"] },
  liveClasses: { page: "live-classes", workspaces: ["student", "tutor"] },
  studyPlanner: { page: "planner", workspaces: ["student"] },
  practice: { page: "practice", workspaces: ["student"] },
  assignments: { page: "assignments", workspaces: ["student", "tutor", "teachingAssistant"] },
  notebook: { page: "notebook", workspaces: ["student"] },
  mistakeBook: { page: "mistakes", workspaces: ["student"] },
  doubtSolving: { page: "questions", workspaces: ["student", "tutor", "teachingAssistant"] },
  aiTutor: { page: "ai-tutor", workspaces: ["student"] },
  performance: { page: "performance", workspaces: ["student", "tutor", "teachingAssistant"] },
  examCalendar: { page: "exam-calendar", workspaces: ["student"] },
  jupasPlanner: { page: "jupas", workspaces: ["student"] },
  savedResources: { page: "saved", workspaces: ["student"] },
  community: { page: "community", workspaces: ["student"] },
  purchases: { page: "purchases", workspaces: ["student"] },
  notifications: { page: "notifications", workspaces: ["student", "admin"] },
  helpCentre: { page: "help", workspaces: ["student", "support"], opensIn: { student: "public" } },
  settings: { page: "settings", workspaces: ["student", "tutor"] },
  writingStudio: { page: "writing", workspaces: ["student"] },
  courseBuilder: { page: "course-builder", workspaces: ["tutor"] },
  videoLibrary: { page: "videos", workspaces: ["tutor"] },
  questionBank: { page: "question-bank", workspaces: ["tutor"] },
  essayMarking: { page: "essay-marking", workspaces: ["tutor", "teachingAssistant"] },
  students: { page: "students", workspaces: ["tutor", "admin", "support", "teachingAssistant"] },
  announcements: { page: "announcements", workspaces: ["tutor", "admin", "marketing"] },
  earnings: { page: "earnings", workspaces: ["tutor", "finance"] },
  tutors: { page: "tutors", workspaces: ["admin"] },
  staff: { page: "staff", workspaces: ["admin"] },
  categories: { page: "categories", workspaces: ["admin"] },
  contentLibrary: { page: "content-library", workspaces: ["admin"] },
  courseApprovals: { page: "course-approvals", workspaces: ["admin"] },
  orders: { page: "orders", workspaces: ["admin", "finance"] },
  payments: { page: "payments", workspaces: ["admin", "finance"] },
  refunds: { page: "refunds", workspaces: ["admin", "finance"] },
  subscriptions: { page: "subscriptions", workspaces: ["admin"] },
  enrolments: { page: "enrolments", workspaces: ["admin"] },
  coupons: { page: "coupons", workspaces: ["admin", "marketing"] },
  campaigns: { page: "campaigns", workspaces: ["admin", "marketing"] },
  banners: { page: "banners", workspaces: ["admin", "marketing", "content"] },
  supportTickets: { page: "tickets", workspaces: ["admin", "support"] },
  analytics: { page: "analytics", workspaces: ["admin", "marketing", "support"] },
  shopifyMigration: { page: "shopify-migration", workspaces: ["admin"] },
  videoManagement: { page: "video-management", workspaces: ["admin"] },
  website: { page: "website", workspaces: ["admin", "content"] },
  permissions: { page: "permissions", workspaces: ["admin"] },
  auditLogs: { page: "audit-logs", workspaces: ["admin"] },
  integrations: { page: "integrations", workspaces: ["admin"] },
  systemSettings: { page: "system-settings", workspaces: ["admin"] },
  attendance: { page: "attendance", workspaces: ["teachingAssistant"] },
  reports: { page: "reports", workspaces: ["finance"] },
  resources: { page: "resources", workspaces: ["teachingAssistant"] },
  calendar: { page: "calendar", workspaces: ["tutor"] },
  flashcards: { page: "flashcards", workspaces: ["student"] },
  certificates: { page: "certificates", workspaces: ["student"] },
  review: { page: "review", workspaces: ["content"] },
  aiTeachingAssistant: { page: "ai-assistant", workspaces: ["tutor"] },
  settlement: { page: "settlement", workspaces: ["finance"] },
  disputes: { page: "disputes", workspaces: ["finance"] },
  media: { page: "media", workspaces: ["content"] },
  faqs: { page: "faqs", workspaces: ["content"] },
  studentDashboard: { page: "", workspaces: ["public"], opensIn: { public: "student" } },
  upcomingBatches: { page: "upcoming-batches", workspaces: ["admin", "content"] },
  studentReviews: { page: "student-reviews", workspaces: ["admin", "content"] },
  /** From S08 to S13. The reference demo has no page for these. */
  dailyGame: { page: "daily-game", workspaces: ["student", "tutor", "admin", "content"] },
  moderation: { page: "moderation", workspaces: ["admin", "support"] },
  referenceData: { page: "reference-data", workspaces: ["admin", "content"] },
  dataRequests: { page: "data-requests", workspaces: ["admin"] },
  feedback: { page: "feedback", workspaces: ["tutor", "admin", "support", "content"] },
  escalations: { page: "escalations", workspaces: ["tutor", "admin", "finance"] },
  /** From S14 to S17. The reference demo has no page for these either. */
  siteHealth: { page: "site-health", workspaces: ["admin"] },
  launch: { page: "launch", workspaces: ["admin"] },
  groupOrders: { page: "group-orders", workspaces: ["admin", "finance"] },
} as const satisfies Record<string, DestinationDefinition>;

export type Destination = keyof typeof destinations;

const destinationKeys = Object.keys(destinations) as Destination[];

/** Who a page opened from a link is for. */
type Audience = "anyone" | "signedOut" | "signedIn" | SignedInWorkspace;

/** Pages opened from links rather than menus. Parts in brackets are filled in by `linkedPagePath`. */
export const linkedPages = {
  courseDetails: { path: "/courses/[courseSlug]", audience: "anyone" },
  compare: { path: "/compare", audience: "anyone" },
  search: { path: "/search", audience: "anyone" },
  article: { path: "/insights/[articleSlug]", audience: "anyone" },
  help: { path: "/help", audience: "anyone" },
  policies: { path: "/policies", audience: "anyone" },
  policy: { path: "/policies/[policy]", audience: "anyone" },
  systemStatus: { path: "/status", audience: "anyone" },
  signIn: { path: "/sign-in", audience: "signedOut" },
  register: { path: "/register", audience: "signedOut" },
  recover: { path: "/recover", audience: "signedOut" },
  completeProfile: { path: "/complete-profile", audience: "signedIn" },
  account: { path: "/account", audience: "signedIn" },
  accountSecurity: { path: "/account/security", audience: "signedIn" },
  checkout: { path: "/checkout", audience: "signedIn" },
  /** Where the payment company sends the student back. It shows the order's true state and proves nothing. */
  checkoutOrder: { path: "/checkout/[orderId]", audience: "student" },
  /** For the student it belongs to, and for Finance. */
  receipt: { path: "/receipts/[receiptId]", audience: "signedIn" },
  /** By identifier, because a course that was withdrawn has no public address, and its students keep it. */
  studentCourse: { path: "/student/my-courses/[courseId]", audience: "student" },
  lesson: { path: "/student/my-courses/[courseId]/lessons/[lessonId]", audience: "student" },
  reader: { path: "/student/notes/[documentId]", audience: "student" },
  exam: { path: "/student/attempts/[attemptId]", audience: "student" },
  examResults: { path: "/student/attempts/[attemptId]/results", audience: "student" },
  task: { path: "/student/assignments/[taskId]", audience: "student" },
  writingTask: { path: "/student/writing/[taskId]", audience: "student" },
  report: { path: "/student/reports/[reportId]", audience: "student" },
  doubt: { path: "/student/questions/[doubtId]", audience: "student" },
  studentClassroom: { path: "/student/live-classes/[classId]", audience: "student" },
  wishlist: { path: "/student/wishlist", audience: "student" },
  purchase: { path: "/student/purchases/[orderId]", audience: "student" },
  refundTerms: { path: "/student/purchases/[orderId]/refund-terms", audience: "student" },
  tickets: { path: "/student/tickets", audience: "student" },
  ticket: { path: "/student/tickets/[ticketId]", audience: "student" },
  courseEditor: { path: "/tutor/course-builder/[courseId]", audience: "tutor" },
  tutorVideo: { path: "/tutor/videos/[videoId]", audience: "tutor" },
  tutorDocument: { path: "/tutor/notes/[documentId]", audience: "tutor" },
  bankQuestion: { path: "/tutor/question-bank/[questionId]", audience: "tutor" },
  questionImports: { path: "/tutor/question-imports", audience: "tutor" },
  questionImport: { path: "/tutor/question-imports/[importId]", audience: "tutor" },
  tutorTest: { path: "/tutor/mock-tests/[testId]", audience: "tutor" },
  tutorTask: { path: "/tutor/assignments/[taskId]", audience: "tutor" },
  tutorDoubt: { path: "/tutor/questions/[doubtId]", audience: "tutor" },
  tutorMarking: { path: "/tutor/essay-marking/[markingId]", audience: "tutor" },
  tutorReport: { path: "/tutor/reports/[reportId]", audience: "tutor" },
  assistantDoubt: { path: "/teaching-assistant/questions/[doubtId]", audience: "teachingAssistant" },
  assistantMarking: { path: "/teaching-assistant/essay-marking/[markingId]", audience: "teachingAssistant" },
  courseReview: { path: "/admin/course-approvals/[courseId]", audience: "admin" },
  adminOrder: { path: "/admin/orders/[orderId]", audience: "admin" },
  adminRefund: { path: "/admin/refunds/[refundId]", audience: "admin" },
  adminTicket: { path: "/admin/tickets/[ticketId]", audience: "admin" },
  financeOrder: { path: "/finance/orders/[orderId]", audience: "finance" },
  financeRefund: { path: "/finance/refunds/[refundId]", audience: "finance" },
  supportTicket: { path: "/support-desk/tickets/[ticketId]", audience: "support" },
  /** From S08 to S13. */
  performancePeriod: { path: "/student/performance/[periodKey]", audience: "student" },
  jupasProgramme: { path: "/student/jupas/[programmeCode]", audience: "student" },
  certificate: { path: "/student/certificates/[certificateId]", audience: "student" },
  certificateCheck: { path: "/certificates/[code]", audience: "anyone" },
  thread: { path: "/student/community/[threadId]", audience: "student" },
  communityDecisions: { path: "/student/community-decisions", audience: "student" },
  game: { path: "/student/daily-game/[gameId]", audience: "student" },
  announcement: { path: "/account/announcements/[announcementId]", audience: "signedIn" },
  accountData: { path: "/account/data", audience: "signedIn" },
  accountFeedback: { path: "/account/feedback", audience: "signedIn" },
  accountNotifications: { path: "/account/notifications", audience: "signedIn" },
  tutorStudents: { path: "/tutor/students/[courseId]", audience: "tutor" },
  adminLearner: { path: "/admin/students/[learnerId]", audience: "admin" },
  supportLearner: { path: "/support-desk/students/[learnerId]", audience: "support" },
  adminModerationCase: { path: "/admin/moderation/[caseId]", audience: "admin" },
  supportModerationCase: { path: "/support-desk/moderation/[caseId]", audience: "support" },
  adminDataRequest: { path: "/admin/data-requests/[requestId]", audience: "admin" },
  examRelease: { path: "/content/reference-data/exam-dates/[releaseId]", audience: "content" },
  jupasRelease: { path: "/content/reference-data/jupas/[releaseId]", audience: "content" },
  adminExamRelease: { path: "/admin/reference-data/exam-dates/[releaseId]", audience: "admin" },
  adminJupasRelease: { path: "/admin/reference-data/jupas/[releaseId]", audience: "admin" },
  adminCampaign: { path: "/admin/campaigns/[campaignId]", audience: "admin" },
  marketingCampaign: { path: "/marketing/campaigns/[campaignId]", audience: "marketing" },
  settlementDetails: { path: "/finance/settlement/[settlementId]", audience: "finance" },
  dispute: { path: "/finance/disputes/[disputeId]", audience: "finance" },
  tutorClassroom: { path: "/tutor/live-classes/[classId]", audience: "tutor" },
  /** From S14 to S17. */
  migrationProducts: { path: "/admin/shopify-migration/products", audience: "admin" },
  migrationBatch: { path: "/admin/shopify-migration/[batchId]", audience: "admin" },
  releaseRecord: { path: "/admin/launch/[releaseId]", audience: "admin" },
  giveCourse: { path: "/student/purchases/for-others/[courseId]", audience: "student" },
  courseGroup: { path: "/student/purchases/groups/[groupId]", audience: "student" },
} as const satisfies Record<string, { path: `/${string}`; audience: Audience }>;

export type LinkedPage = keyof typeof linkedPages;

type ParamNames<Path extends string> = Path extends `${string}[${infer Name}]${infer Rest}`
  ? Name | ParamNames<Rest>
  : never;

type Params<Page extends LinkedPage> = Record<ParamNames<(typeof linkedPages)[Page]["path"]>, string>;

/** The destinations in a workspace's menu. */
export function destinationsIn(workspace: Workspace): Destination[] {
  return destinationKeys.filter((key) => isListed(destinations[key], workspace));
}

function isListed(destination: DestinationDefinition, workspace: Workspace): boolean {
  return destination.workspaces.includes(workspace);
}

/** The address a workspace's menu entry opens, such as `/en/finance/refunds`. */
export function destinationPath(locale: Locale, workspace: Workspace, key: Destination): string {
  const destination: DestinationDefinition = destinations[key];
  if (!isListed(destination, workspace)) throw new Error(`${key} is not in the ${workspace} menu`);
  const owner = destination.opensIn?.[workspace] ?? workspace;
  return ["", locale, workspaceSegments[owner], destination.page].filter((part, i) => i === 0 || part).join("/");
}

/** The address of a page opened from a link. A page with bracketed parts needs a value for each. */
export function linkedPagePath<Page extends LinkedPage>(
  locale: Locale,
  page: Page,
  ...[params]: [ParamNames<(typeof linkedPages)[Page]["path"]>] extends [never] ? [] : [Params<Page>]
): string {
  const values: Partial<Record<string, string>> = params ?? {};
  const path = linkedPages[page].path.replace(/\[(\w+)\]/g, (_, name: string) => {
    const value = values[name];
    // Browsers resolve "." and ".." parts, which would open a different page.
    if (!value || value === "." || value === "..") throw new Error(`${page} needs a valid ${name}`);
    return encodeURIComponent(value);
  });
  return `/${locale}${path}`;
}

/** The same address in another language, with its query and position. */
export function inLocale(path: string, locale: Locale): string {
  const [, first = ""] = /^\/([^/?#]*)/.exec(path) ?? [];
  if (!locales.some((known) => known === first)) throw new Error("The address has no language");
  return `/${locale}${path.slice(first.length + 1)}`;
}
