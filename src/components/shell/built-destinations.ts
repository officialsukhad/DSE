import type { Destination, Workspace } from "../../contracts/routes";

/**
 * Menu entries whose pages exist. Add an entry in the pull request that adds its page.
 * Menus leave out everything else, so there are no dead links.
 */
export const builtDestinations: Readonly<Partial<Record<Workspace, readonly Destination[]>>> = {
  public: ["home"],
  student: ["home"],
  tutor: ["home"],
  admin: ["home", "staff"],
  finance: ["home"],
  marketing: ["home"],
  support: ["home"],
  content: ["home"],
  teachingAssistant: ["home"],
};
