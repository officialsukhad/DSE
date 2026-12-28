import type { Destination, Workspace } from "../../contracts/routes";
import type { Messages } from "../../i18n/messages";

type MenuSection = {
  /** Wording key in `navGroup`. The public menu has no headings. */
  readonly group?: keyof Messages["navGroup"];
  readonly items: readonly Destination[];
};

/** The order and headings of each workspace's menu. Which menu lists what is in `src/contracts/routes.ts`. */
export const menus: Readonly<Record<Workspace, readonly MenuSection[]>> = {
  public: [
    {
      items: [
        "home",
        "courses",
        "digitalNotes",
        "mockTests",
        "ourTutors",
        "insights",
        "about",
        "contact",
        "studentDashboard",
        "cart",
      ],
    },
  ],
  student: [
    { group: "workspace", items: ["home", "myCourses", "courses", "liveClasses", "studyPlanner"] },
    {
      group: "learningTools",
      items: [
        "practice",
        "dailyGame",
        "mockTests",
        "assignments",
        "writingStudio",
        "digitalNotes",
        "notebook",
        "flashcards",
        "mistakeBook",
      ],
    },
    {
      group: "resources",
      items: [
        "doubtSolving",
        "aiTutor",
        "performance",
        "examCalendar",
        "jupasPlanner",
        "savedResources",
        "community",
      ],
    },
    { group: "account", items: ["purchases", "notifications", "helpCentre", "settings", "certificates"] },
  ],
  tutor: [
    {
      group: "teaching",
      items: [
        "home",
        "myCourses",
        "courseBuilder",
        "videoLibrary",
        "digitalNotes",
        "questionBank",
        "dailyGame",
        "mockTests",
      ],
    },
    {
      group: "students",
      items: [
        "assignments",
        "essayMarking",
        "doubtSolving",
        "liveClasses",
        "students",
        "performance",
        "calendar",
        "announcements",
        "feedback",
        "escalations",
      ],
    },
    { group: "account", items: ["aiTeachingAssistant", "earnings", "settings"] },
  ],
  admin: [
    {
      group: "administration",
      items: [
        "home",
        "students",
        "tutors",
        "staff",
        "courses",
        "categories",
        "contentLibrary",
        "courseApprovals",
        "dailyGame",
        "referenceData",
      ],
    },
    { group: "commerce", items: ["orders", "payments", "refunds", "subscriptions", "groupOrders", "enrolments", "coupons"] },
    {
      group: "communications",
      items: [
        "campaigns",
        "banners",
        "announcements",
        "notifications",
        "supportTickets",
        "escalations",
        "moderation",
        "feedback",
        "analytics",
        "upcomingBatches",
        "studentReviews",
      ],
    },
    {
      group: "system",
      items: [
        "shopifyMigration",
        "videoManagement",
        "website",
        "permissions",
        "auditLogs",
        "dataRequests",
        "integrations",
        "siteHealth",
        "launch",
        "systemSettings",
      ],
    },
  ],
  finance: [
    {
      group: "finance",
      items: [
        "home",
        "payments",
        "orders",
        "refunds",
        "settlement",
        "earnings",
        "reports",
        "disputes",
        "groupOrders",
        "escalations",
      ],
    },
  ],
  marketing: [
    { group: "marketing", items: ["home", "campaigns", "banners", "coupons", "announcements", "analytics"] },
  ],
  support: [
    { group: "support", items: ["home", "supportTickets", "moderation", "feedback", "students", "helpCentre", "analytics"] },
  ],
  content: [
    {
      group: "publishing",
      items: [
        "home",
        "website",
        "insights",
        "faqs",
        "digitalNotes",
        "media",
        "review",
        "dailyGame",
        "referenceData",
        "feedback",
        "banners",
        "upcomingBatches",
        "studentReviews",
      ],
    },
  ],
  teachingAssistant: [
    {
      group: "teaching",
      items: [
        "home",
        "myCourses",
        "students",
        "doubtSolving",
        "assignments",
        "essayMarking",
        "attendance",
        "resources",
        "performance",
      ],
    },
  ],
};
