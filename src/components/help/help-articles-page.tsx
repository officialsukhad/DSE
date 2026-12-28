"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { linkedPagePath } from "../../contracts/routes";
import { NeedsPermission, StaffFrame } from "../publishing/staff-frame";
import { Articles } from "./articles";

/** The Help Centre in Support's own menu. */
export function HelpArticlesPage() {
  const t = useTranslations("helpArticles");
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["ticket.view"]}>
      <StaffFrame title={t("title")} intro={t("intro")}>
        <Articles hasSearch />
        <p>
          <Link href={linkedPagePath(locale, "help")}>{t("onSite")}</Link>
        </p>
      </StaffFrame>
    </NeedsPermission>
  );
}
