import { destinationPath, type Destination, type Workspace } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import type { Messages } from "../../i18n/messages";
import { menus } from "./menus";

export type MenuEntry = {
  /** Which small picture stands beside it. */
  key: Destination;
  label: string;
  href: string;
};
export type MenuGroup = { heading?: string; entries: MenuEntry[] };

function labelFor(nav: Messages["nav"], workspace: Workspace, key: Destination): string {
  if (key === "home" && workspace !== "public" && workspace !== "student") return nav.overview;
  if (key === "courses" && workspace === "student") return nav.exploreCourses;
  return nav[key];
}

/** A workspace's menu, ready to show. Sections with no page yet are left out. */
export function menuEntries(
  locale: Locale,
  { nav, navGroup }: Pick<Messages, "nav" | "navGroup">,
  workspace: Workspace,
  available: readonly Destination[],
): MenuGroup[] {
  return menus[workspace]
    .map(({ group, items }) => ({
      ...(group && { heading: navGroup[group] }),
      entries: items
        .filter((key) => available.includes(key))
        .map((key) => ({
          key,
          label: labelFor(nav, workspace, key),
          href: destinationPath(locale, workspace, key),
        })),
    }))
    .filter(({ entries }) => entries.length > 0);
}

/** The menu without some entries, such as those of a part that is switched off. */
export const withoutEntries = (groups: readonly MenuGroup[], left: readonly Destination[]): MenuGroup[] =>
  groups.map((group) => ({ ...group, entries: group.entries.filter(({ key }) => !left.includes(key)) })).filter(({ entries }) => entries.length > 0);
