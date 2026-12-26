import type { Destination, Workspace } from "../../contracts/routes";

/**
 * Menu entries whose pages exist. Add an entry in the pull request that adds its page.
 * Menus leave out everything else, so there are no dead links.
 */
export const builtDestinations: Readonly<Partial<Record<Workspace, readonly Destination[]>>> = {
  public: ["home", "courses", "digitalNotes", "mockTests", "ourTutors", "insights", "about", "contact"],
  student: ["home", "courses", "helpCentre"],
  tutor: ["home", "courseBuilder"],
  admin: [
    "home",
    "staff",
    "courses",
    "categories",
    "courseApprovals",
    "tutors",
    "upcomingBatches",
    "studentReviews",
    "website",
  ],
  finance: ["home"],
  marketing: ["home"],
  support: ["home"],
  content: ["home", "website", "insights", "faqs", "upcomingBatches", "studentReviews"],
  teachingAssistant: ["home"],
};
