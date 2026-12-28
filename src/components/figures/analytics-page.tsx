"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { analyticsSchema, type Analytics, type analyticsAreas } from "../../contracts/operations";
import { useOwn } from "../account/use-own";
import { shownDay, shownLength } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { PageFrame, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import { Select } from "../controls/select";
import { Tabs } from "../controls/tabs";
import { FormProblem } from "../identity/form-problem";
import table from "../learning/table.module.css";
import { momentOf } from "../learning/time";
import { ExportForm } from "../operations/export-form";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { SupportReport } from "../support/support-report";
import { Chart } from "./chart";
import { Figure, Figures } from "./figure";
import { Period, usePeriodWords } from "./period";

type Area = (typeof analyticsAreas)[number];
type Key = Analytics["figures"][number]["key"];
const cents: readonly Key[] = ["revenueCents", "refundedCents"];
const shares: readonly Key[] = ["paymentSuccess", "refundRate", "returningStudents", "lessonCompletion"];

/** How a value of this figure is written. Null is never written as zero. */
function useFigureWords() {
  const c = useTranslations("course");
  const locale = useLocale();
  return (key: Key, value: number | null) => {
    if (value === null) return null;
    if (cents.includes(key)) return shownCents(locale, value);
    if (shares.includes(key)) return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value / 100);
    if (key === "watchedSeconds") return shownLength(c, Math.round(value / 60));
    if (key === "firstAnswerMinutes") return shownLength(c, Math.round(value));
    return new Intl.NumberFormat(locale).format(value);
  };
}

/** P28b. The figures of a Super admin by area, and of Marketing only its own. The server decides who gets which. */
export function AnalyticsPage({ workspace }: { workspace: "admin" | "marketing" }) {
  const t = useTranslations("analytics");
  const areas: Area[] = ["overview", "sales", "learning", "marketing"];
  return (
    <NeedsPermission anyOf={["analytics.view"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        {workspace === "marketing" ? (
          <AreaPeriod area="marketing" />
        ) : (
          <Tabs
            label={t("areas")}
            items={[
              ...areas.map((area) => ({ id: area, label: t(`area.${area}`), content: <AreaPeriod area={area} /> })),
              {
                id: "support",
                label: t("area.support"),
                content: (
                  <Section title={t("area.support")}>
                    <SupportReport />
                  </Section>
                ),
              },
            ]}
          />
        )}
        <Section title={t("files")}>
          <ExportForm kinds={workspace === "admin" ? ["analytics", "supportReport"] : ["analytics"]} />
        </Section>
      </PageFrame>
    </NeedsPermission>
  );
}

function AreaPeriod({ area }: { area: Area }) {
  const t = useTranslations("analytics");
  return (
    <Section title={t(`area.${area}`)}>
      <Period>{(from, to) => <AreaFigures key={`${from} ${to}`} area={area} from={from} to={to} hasDays />}</Period>
    </Section>
  );
}

type AreaFiguresProps = { area: Area; from: string; to: string; hasDays?: boolean };

/** One area for these days. The first page of a workspace shows it without the days and the courses. */
export function AreaFigures({ area, from, to, hasDays = false }: AreaFiguresProps) {
  const t = useTranslations("analytics");
  const all = useTranslations();
  const { data, failure, reload } = useOwn(withQuery("/analytics", { area, from, to }), analyticsSchema);
  const words = usePeriodWords(data ?? { from, to, asOf: "" });
  const shown = useFigureWords();
  if (!data) {
    if (!failure) return <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
    return (
      <>
        <FormProblem failure={failure} waitSeconds={0} />
        <div>
          <Button variant="outline" onPress={() => void reload()}>
            {all("action.tryAgain")}
          </Button>
        </div>
      </>
    );
  }
  const { figures, courses } = data;
  return (
    <>
      <p className={commerce.note}>{words.asOf}</p>
      {figures.length === 0 ? (
        <p>{t("none")}</p>
      ) : (
        <Figures>
          {figures.map(({ key, value, before, of }) => (
            <Figure
              key={key}
              label={t(`figure.${key}`)}
              value={shown(key, value)}
              notEnough={all("shared.notEnough")}
              source={
                <>
                  {t(`meaning.${key}`)}
                  {shares.includes(key) && of !== null && ` ${t("outOf", { count: of })}`}
                  {before !== null && ` ${t("before", { value: shown(key, before)! })}`}
                </>
              }
            />
          ))}
        </Figures>
      )}
      {hasDays && <Days figures={figures} />}
      {hasDays && courses.length > 0 && <Courses courses={courses} />}
    </>
  );
}

/** One figure at a time, because each has its own scale. */
function Days({ figures }: { figures: Analytics["figures"] }) {
  const t = useTranslations("analytics");
  const all = useTranslations();
  const locale = useLocale();
  const shown = useFigureWords();
  const byDay = figures.filter(({ days }) => days.length > 0);
  const [chosen, setChosen] = useState<Key | null>(null);
  const figure = byDay.find(({ key }) => key === chosen) ?? byDay[0];
  if (!figure) return null;
  const { key, days } = figure;
  return (
    <Section title={t("byDay")}>
      <div className={commerce.fields}>
        <Select label={t("choose")} placeholder={t("choose")} options={byDay.map(({ key: id }) => ({ id, label: t(`figure.${id}`) }))} value={key} onChange={(next) => setChosen(next as Key)} />
      </div>
      <Chart
        kind="bar"
        title={t("byDayOf", { figure: t(`figure.${key}`) })}
        columns={[t("day"), t(`figure.${key}`)]}
        points={days.map(({ day, value }) => ({ id: day, label: shownDay(locale, momentOf(day)), value, shown: shown(key, value) ?? all("shared.notEnough") }))}
        {...(shares.includes(key) && { highest: 100 })}
      />
    </Section>
  );
}

function Courses({ courses }: { courses: Analytics["courses"] }) {
  const t = useTranslations("analytics");
  const locale = useLocale();
  const shown = useFigureWords();
  return (
    <Section title={t("byCourse")}>
      <p className={commerce.note}>{t("fewStudents")}</p>
      <div className={table.scroll} role="group" aria-label={t("byCourse")} tabIndex={0}>
        <table className={`${table.table} ${table.numbers}`}>
          <thead>
            <tr>
              {(["course", "sold", "revenue", "completion"] as const).map((key) => (
                <th key={key} scope="col">
                  {t(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {courses.map(({ courseId, title, sold, revenueCents, completion }) => (
              <tr key={courseId}>
                <th scope="row">{shownIn(locale, title)}</th>
                <td>{sold ?? t("fewBuyers")}</td>
                <td>{revenueCents === null ? t("notShown") : shownCents(locale, revenueCents)}</td>
                <td>{shown("lessonCompletion", completion) ?? t("notShown")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
