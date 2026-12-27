import type { Destination, Workspace } from "../../contracts/routes";

/**
 * Menu entries whose pages exist. Add an entry in the pull request that adds its page.
 * Menus leave out everything else, so there are no dead links.
 * `upcomingBatches` is hidden on purpose, because there are no live classes (record 0015).
 */
export const builtDestinations: Readonly<Partial<Record<Workspace, readonly Destination[]>>> = {
  public: ["home", "courses", "digitalNotes", "mockTests", "ourTutors", "insights", "about", "contact", "cart"],
  student: ["home", "courses", "myCourses", "digitalNotes", "notebook", "savedResources", "mockTests", "practice", "assignments", "writingStudio", "mistakeBook", "flashcards", "purchases", "notifications", "helpCentre"],
  tutor: ["home", "courseBuilder", "videoLibrary", "digitalNotes", "questionBank", "mockTests", "assignments"],
  admin: [
    "home",
    "staff",
    "courses",
    "categories",
    "courseApprovals",
    "tutors",
    "studentReviews",
    "website",
    "orders",
    "payments",
    "refunds",
    "coupons",
    "supportTickets",
  ],
  finance: ["home", "orders", "payments", "refunds"],
  marketing: ["home", "coupons"],
  support: ["home", "supportTickets"],
  content: ["home", "website", "insights", "faqs", "studentReviews"],
  teachingAssistant: ["home"],
};
