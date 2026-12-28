import type { CampaignTarget } from "../../contracts/campaigns";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import { withQuery } from "../catalogue/public-read";

/** The page a banner or a message leads to. Null for none. */
export function targetPath(locale: Locale, target: CampaignTarget): string | null {
  switch (target.kind) {
    case "course":
      return linkedPagePath(locale, "courseDetails", { courseSlug: target.slug });
    case "article":
      return linkedPagePath(locale, "article", { articleSlug: target.slug });
    case "catalogue":
      return withQuery(destinationPath(locale, "public", "courses") as `/${string}`, { subject: target.subject ?? undefined });
    case "dailyGame":
      return destinationPath(locale, "student", "dailyGame");
    case "none":
      return null;
  }
}
