"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { examDatesResponseSchema, studyPlanSchema, type ExamDates, type StudyPlan } from "../../contracts/planner";
import { useOwn } from "../account/use-own";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { Select } from "../controls/select";
import { failureWording } from "../identity/failure-wording";
import { atSignOut } from "../identity/drafts";
import { createStore, useStore } from "../identity/store";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { daysBetween, fullDay, monthName, monthOf } from "./days";
import { OfficialSource, officialSite } from "./official-source";
import { saveCalendar } from "./save-calendar";
import { useSubjects } from "./use-subjects";

const chosenYear = createStore<number | null>(null);
atSignOut(chosenYear.reset);

/** P19. Only dates that staff compared with the official site. Without them the page has none, and says where they are. */
export function ExamCalendarPage() {
  return useWorkspaceViewer() ? <ExamCalendar /> : null;
}

function ExamCalendar() {
  const t = useTranslations("examDates");
  const { data: plan, failure, reload } = useOwn("/study-plan", studyPlanSchema);
  const chosen = useStore(chosenYear);
  if (!plan) return <PageFrame title={t("title")} isLoading={!failure} failure={failure} onRetry={() => void reload()} />;
  const thisYear = Number(plan.today.slice(0, 4));
  const own = plan.settings?.examYear;
  const years = [...new Set([own ?? thisYear, ...Array.from({ length: 4 }, (_, index) => thisYear + index)])].filter((year) => year >= 2027 && year <= 2040).sort();
  const year = chosen && years.includes(chosen) ? chosen : (own ?? years[0]!);
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      <div className={commerce.filters}>
        <Select label={t("year")} placeholder={t("year")} options={years.map((id) => ({ id: String(id), label: String(id) }))} value={String(year)} onChange={(id) => chosenYear.set(Number(id))} />
      </div>
      <Dates key={year} year={year} plan={plan} />
    </PageFrame>
  );
}

function Dates({ year, plan }: { year: number; plan: StudyPlan }) {
  const t = useTranslations("examDates");
  const all = useTranslations();
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery("/exam-dates", { locale, year: String(year) }), examDatesResponseSchema);
  const mine = plan.settings?.subjects.map(({ subject }) => subject) ?? [];
  const [isMineOnly, setIsMineOnly] = useState(mine.length > 0);
  if (!data) {
    if (!failure) return <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
    return (
      <StateMessage
        kind="error"
        {...failureWording(all, failure)}
        actions={
          <Button variant="outline" onPress={() => void reload()}>
            {all("action.tryAgain")}
          </Button>
        }
      />
    );
  }
  if (!data.source) {
    return (
      <StateMessage
        kind="empty"
        title={t("none", { year: String(year) })}
        message={t("noneHelp")}
        actions={
          <a href={officialSite} rel="noopener">
            {t("official")}
          </a>
        }
      />
    );
  }
  const items = data.items.filter(({ subject }) => !isMineOnly || subject === null || mine.includes(subject)).sort((a, b) => a.day.localeCompare(b.day) || (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  const months = [...new Set(items.map(({ day }) => monthOf(day)))];
  const file = () =>
    saveCalendar(
      `exams-${year}`,
      t("title"),
      items.map(({ id, title, day, startsAt }) => ({ id, title, day, startsAt, minutes: null, note: data.source!.url })),
    );
  return (
    <>
      <OfficialSource source={data.source} />
      <p className={commerce.note}>{t("check")}</p>
      {mine.length > 0 && <Checkbox label={t("mineOnly")} isSelected={isMineOnly} onChange={setIsMineOnly} />}
      {items.length === 0 ? (
        <p>{t("noneOfMine")}</p>
      ) : (
        <>
          {months.map((month) => (
            <Section key={month} title={monthName(locale, `${month}-01`)}>
              <ExamList items={items.filter(({ day }) => monthOf(day) === month)} today={plan.today} />
            </Section>
          ))}
          <div>
            <Button variant="outline" onPress={file}>
              {t("file")}
            </Button>
          </div>
        </>
      )}
    </>
  );
}

function ExamList({ items, today }: { items: ExamDates["items"]; today: string }) {
  const t = useTranslations("examDates");
  const locale = useLocale();
  const { nameOf } = useSubjects();
  return (
    <ul className={commerce.list}>
      {items.map(({ id, subject, title, day, startsAt }) => {
        const days = daysBetween(today, day);
        return (
          <li key={id} className={commerce.item}>
            <strong>{title}</strong>
            <p>
              <time dateTime={startsAt ? `${day}T${startsAt}+08:00` : day}>{fullDay(locale, day)}</time>
              {startsAt ? `, ${startsAt}` : ` · ${t("noTime")}`}
            </p>
            <p className={commerce.note}>{[subject && nameOf(subject), days < 0 ? t("over") : days === 0 ? t("today") : t("inDays", { count: days })].filter(Boolean).join(" · ")}</p>
          </li>
        );
      })}
    </ul>
  );
}

