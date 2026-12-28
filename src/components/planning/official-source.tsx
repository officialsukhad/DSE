"use client";

import { useLocale, useTranslations } from "next-intl";
import type { z } from "zod";
import type { officialSourceSchema } from "../../contracts/planner";
import { shownDay } from "../catalogue/format";
import { momentOf } from "../learning/time";

/** The Hong Kong Examinations and Assessment Authority, for a year that nobody has entered yet. */
export const officialSite = "https://www.hkeaa.edu.hk/";

/** Where the dates or rules on this page come from, and when a person last compared them. */
export function OfficialSource({ source }: { source: z.infer<typeof officialSourceSchema> }) {
  const t = useTranslations("examDates");
  const locale = useLocale();
  return (
    <p>
      {t("source")}{" "}
      <a href={source.url} rel="noopener">
        {source.name}
      </a>{" "}
      · {t("comparedOn", { day: shownDay(locale, momentOf(source.checkedOn)) })}
    </p>
  );
}
