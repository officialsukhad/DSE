"use client";

import type { ComponentProps } from "react";
import { usePublishedPages } from "../site/published-pages";
import { MenuDrawer } from "./menu-drawer";
import type { MenuGroup } from "./menu-entries";
import { MenuList } from "./menu-list";

/** Pages that staff write. They join the menu once they are published. */
const writtenPages: readonly string[] = ["about", "contact"];

function useShownGroups(groups: readonly MenuGroup[]): MenuGroup[] {
  const published = usePublishedPages();
  return groups.map((group) => ({
    ...group,
    entries: group.entries.filter(({ key }) => !writtenPages.includes(key) || published.some((page) => page.key === key)),
  }));
}

export function PublicMenuList({ groups }: { groups: readonly MenuGroup[] }) {
  return <MenuList groups={useShownGroups(groups)} layout="row" />;
}

export function PublicMenuDrawer({ groups, ...props }: ComponentProps<typeof MenuDrawer>) {
  return <MenuDrawer groups={useShownGroups(groups)} {...props} />;
}
