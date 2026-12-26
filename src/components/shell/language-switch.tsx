"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import { inLocale } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import { localeCookie } from "../../i18n/routing";

type LanguageSwitchProps = {
  /** The other language, and its name written in that language. */
  to: Locale;
  name: string;
  className?: string;
};

export const languageSwitchId = "language-switch";

/** Opens the same page in the other language, with its query and scroll position. */
export function LanguageSwitch({ to, name, className }: LanguageSwitchProps) {
  const router = useRouter();
  const href = inLocale(usePathname(), to);

  // The server does not know the query or position, so they are added when the link is used.
  const keepPlace = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // The proxy saves the choice only for full page loads.
    document.cookie = `${localeCookie.name}=${to}; path=/; max-age=${localeCookie.maxAge}; samesite=lax`;
    router.push(href + location.search + location.hash, { scroll: false });
  };

  return (
    <Link
      id={languageSwitchId}
      href={href}
      hrefLang={to}
      lang={to}
      className={className}
      prefetch={false}
      onClick={keepPlace}
    >
      {name}
    </Link>
  );
}
