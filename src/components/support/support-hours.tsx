"use client";

import { useLocale, useTranslations } from "next-intl";
import { supportOptionsSchema } from "../../contracts/support-desk";
import { shownMoment } from "../catalogue/format";
import { usePublicRead } from "../catalogue/public-read";

/** When a person will read a ticket. It promises nothing, and says nothing while that is not known. */
export function SupportHours() {
  const t = useTranslations("helpChat");
  const locale = useLocale();
  const { data } = usePublicRead("/support-options", supportOptionsSchema);
  if (!data) return null;
  const { isOpenNow, opensAt, hours } = data;
  return (
    <p>
      {isOpenNow ? t("openNow") : opensAt ? t("opensAt", { time: shownMoment(locale, opensAt) }) : t("closedNow")} {t("hours", hours)}
    </p>
  );
}
