import type { Destination, Workspace } from "../../contracts/routes";

/**
 * Menu entries whose pages exist. Add an entry in the pull request that adds its page.
 * Menus leave out everything else, so there are no dead links.
 * `upcomingBatches` is hidden on purpose, because there are no live classes (record 0015).
 */
export const builtDestinations: Readonly<Partial<Record<Workspace, readonly Destination[]>>> = {
  public: ["home", "courses", "digitalNotes", "mockTests", "ourTutors", "insights", "about", "contact", "cart"],
  student: ["home", "courses", "myCourses", "studyPlanner", "examCalendar", "jupasPlanner", "digitalNotes", "notebook", "savedResources", "community", "mockTests", "practice", "dailyGame", "assignments", "writingStudio", "mistakeBook", "flashcards", "aiTutor", "performance", "purchases", "notifications", "helpCentre", "settings", "certificates"],
  tutor: ["home", "myCourses", "courseBuilder", "videoLibrary", "digitalNotes", "questionBank", "mockTests", "dailyGame", "assignments", "performance", "students", "announcements", "feedback", "escalations", "aiTeachingAssistant", "earnings", "settings"],
  admin: [
    "home",
    "students",
    "staff",
    "courses",
    "categories",
    "courseApprovals",
    "contentLibrary",
    "videoManagement",
    "dailyGame",
    "tutors",
    "studentReviews",
    "website",
    "orders",
    "payments",
    "refunds",
    "subscriptions",
    "enrolments",
    "coupons",
    "campaigns",
    "banners",
    "announcements",
    "notifications",
    "supportTickets",
    "escalations",
    "moderation",
    "feedback",
    "referenceData",
    "permissions",
    "analytics",
    "auditLogs",
    "dataRequests",
    "integrations",
    "systemSettings",
  ],
  finance: ["home", "orders", "payments", "refunds", "settlement", "earnings", "reports", "disputes", "escalations"],
  marketing: ["home", "campaigns", "banners", "coupons", "announcements", "analytics"],
  support: ["home", "supportTickets", "moderation", "feedback", "students", "helpCentre", "analytics"],
  content: ["home", "digitalNotes", "review", "dailyGame", "website", "insights", "faqs", "studentReviews", "banners", "media", "referenceData", "feedback"],
  teachingAssistant: ["home"],
};
