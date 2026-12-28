"use client";

import { useLocale } from "next-intl";
import type { ComponentProps } from "react";
import { usePublishedPages } from "../site/published-pages";
import { MenuDrawer } from "./menu-drawer";
import type { MenuGroup } from "./menu-entries";
import { MenuList } from "./menu-list";
import { hrefOfEntry, iconOfEntry, useSiteMenus, type LinkLabels } from "./site-menus";

/** Pages that staff write. They join the menu once they are published. */
const writtenPages: readonly string[] = ["about", "contact"];

/** The links that staff chose. While they are not known, or none is chosen, the usual menu shows. */
function useShownGroups(groups: readonly MenuGroup[], links: LinkLabels): MenuGroup[] {
  const published = usePublishedPages();
  const locale = useLocale();
  const chosen = useSiteMenus()?.header ?? [];
  if (chosen.length > 0) {
    return [{ entries: chosen.map((entry) => ({ key: iconOfEntry(entry), label: entry.kind === "article" ? entry.title[locale] : links[entry.key], href: hrefOfEntry(locale, entry) })) }];
  }
  return groups.map((group) => ({
    ...group,
    entries: group.entries.filter(({ key }) => !writtenPages.includes(key) || published.some((page) => page.key === key)),
  }));
}

export function PublicMenuList({ groups, links }: { groups: readonly MenuGroup[]; links: LinkLabels }) {
  return <MenuList groups={useShownGroups(groups, links)} layout="row" />;
}

export function PublicMenuDrawer({ groups, links, ...props }: ComponentProps<typeof MenuDrawer> & { links: LinkLabels }) {
  return <MenuDrawer groups={useShownGroups(groups, links)} {...props} />;
}
