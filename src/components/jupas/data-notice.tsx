"use client";

import { useLocale, useTranslations } from "next-intl";
import type { z } from "zod";
import type { dataReleaseSchema } from "../../contracts/jupas";
import { shownDay } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";

/** The official site of JUPAS. */
export const jupasSite = "https://www.jupas.edu.hk/";

/** Which data a page uses. It stands on every result, so that nobody takes an old rule for a new one. */
export function DataNotice({ data }: { data: z.infer<typeof dataReleaseSchema> }) {
  const t = useTranslations("jupas");
  const locale = useLocale();
  return (
    <p className={commerce.note}>
      {t("data", { year: String(data.year), number: data.number, day: shownDay(locale, data.publishedAt) })}{" "}
      <a href={jupasSite} rel="noopener">
        {t("official")}
      </a>
    </p>
  );
}
