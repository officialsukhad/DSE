"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { clearPageDrafts } from "../identity/drafts";
import { languageSwitchId } from "./language-switch";

/** Kept outside the component, because changing language mounts a new copy of the shell. */
let lastPage: string | undefined;

/** After a link opens a page, keyboard and screen reader users start at its content, not at the old link. */
export function FocusOnNavigation({ mainId }: { mainId: string }) {
  const pathname = usePathname();
  useEffect(() => {
    const page = pathname.replace(/^\/[^/]+/, "");
    const previous = lastPage;
    lastPage = page;
    if (previous === undefined) return;
    if (previous !== page) {
      clearPageDrafts();
      if (!location.hash) document.getElementById(mainId)?.focus({ preventScroll: true });
    } else if (document.activeElement === document.body) {
      document.getElementById(languageSwitchId)?.focus({ preventScroll: true });
    }
  }, [pathname, mainId]);
  return null;
}
