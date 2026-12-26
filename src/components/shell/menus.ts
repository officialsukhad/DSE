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
      ],
    },
    { group: "commerce", items: ["orders", "payments", "refunds", "subscriptions", "enrolments", "coupons"] },
    {
      group: "communications",
      items: [
        "campaigns",
        "banners",
        "announcements",
        "notifications",
        "supportTickets",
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
        "integrations",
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
      ],
    },
  ],
  marketing: [
    { group: "marketing", items: ["home", "campaigns", "banners", "coupons", "announcements", "analytics"] },
  ],
  support: [
    { group: "support", items: ["home", "supportTickets", "students", "helpCentre", "analytics"] },
  ],
  parent: [
    {
      group: "family",
      items: [
        "home",
        "myCourses",
        "attendance",
        "performance",
        "assignments",
        "examCalendar",
        "feedback",
        "purchases",
        "courses",
        "sharing",
      ],
    },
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
