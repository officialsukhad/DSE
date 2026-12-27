"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { planEntriesResponseSchema, studyPlanSchema } from "../../contracts/planner";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Section } from "../commerce/parts";
import learning from "../learning/learning.module.css";
import { entryPath } from "./entry-card";

/** Today's part of the plan, on the student's home page. If it cannot be read, the rest of the page still works. */
export function TodaysPlan() {
  const t = useTranslations("planner");
  const locale = useLocale();
  const { data: plan, failure } = useOwn("/study-plan", studyPlanSchema);
  if (!plan) return failure && failure.code !== "FEATURE_UNAVAILABLE" ? <Section title={t("todayTitle")}><p>{t("todayFailed")}</p></Section> : null;
  return (
    <Section title={t("todayTitle")}>
      {plan.settings ? <Entries today={plan.today} /> : <p>{t("noPlan")}</p>}
      <p>
        <Link href={destinationPath(locale, "student", "studyPlanner")}>{t(plan.settings ? "openPlanner" : "makePlan")}</Link>
      </p>
    </Section>
  );
}

function Entries({ today }: { today: string }) {
  const t = useTranslations("planner");
  const locale = useLocale();
  const { data, failure } = useOwn(withQuery("/study-plan/entries", { locale, from: today, to: today }), planEntriesResponseSchema);
  if (!data) return failure ? <p>{t("todayFailed")}</p> : null;
  const { entries, missedBefore } = data;
  return (
    <>
      {missedBefore > 0 && <p>{t("missed", { count: missedBefore })}</p>}
      {entries.length === 0 ? (
        <p>{t("emptyDay")}</p>
      ) : (
        <ul className={learning.lines}>
          {entries.map(({ id, title, startsAt, minutes, isDone, link }) => {
            const href = entryPath(locale, link);
            return (
              <li key={id}>
                {href ? <Link href={href}>{title}</Link> : <span>{title}</span>}
                <span className={commerce.note}>{[startsAt, t("minutes", { count: minutes }), isDone && t("isDone")].filter(Boolean).join(" · ")}</span>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
