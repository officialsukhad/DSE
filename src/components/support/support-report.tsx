"use client";

import { useLocale, useTranslations } from "next-intl";
import { supportReportSchema } from "../../contracts/support-desk";
import { useOwn } from "../account/use-own";
import { shownLength } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import styles from "../commerce/commerce.module.css";
import { PageFrame, Section } from "../commerce/parts";
import { Figure, Figures } from "../figures/figure";
import { Period, usePeriodWords } from "../figures/period";
import tables from "../learning/table.module.css";
import { NeedsPermission } from "../publishing/staff-frame";
import { FormProblem } from "../identity/form-problem";

/** P30b. How long answers take, and what students thought. It names no student and no member of staff. */
export function SupportReportPage() {
  const t = useTranslations("supportReport");
  return (
    <NeedsPermission anyOf={["analytics.view"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        <SupportReport />
      </PageFrame>
    </NeedsPermission>
  );
}

export function SupportReport() {
  return <Period>{(from, to) => <OneReport key={`${from} ${to}`} from={from} to={to} />}</Period>;
}

function OneReport({ from, to }: { from: string; to: string }) {
  const t = useTranslations("supportReport");
  const desk = useTranslations("supportDesk");
  const all = useTranslations();
  const c = useTranslations("course");
  const locale = useLocale();
  const { data, failure } = useOwn(withQuery("/support-report", { from, to }), supportReportSchema);
  const words = usePeriodWords(data ?? { from, to, asOf: "" });
  if (!data) return failure ? <FormProblem failure={failure} waitSeconds={0} /> : <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
  const { range } = words;
  const { answeredInTime: inTime, stars } = data;
  const none = all("shared.notEnough");
  const length = (minutes: number | null) => (minutes === null ? null : shownLength(c, minutes));
  return (
    <>
      <p className={styles.note}>{words.asOf}</p>
      <Figures>
        {(["opened", "closed", "reopened"] as const).map((key) => (
          <Figure key={key} label={t(key)} value={String(data[key])} notEnough={none} source={range} />
        ))}
        {(["waiting", "late"] as const).map((key) => (
          <Figure key={key} label={t(key)} value={String(data[key])} notEnough={none} source={t("now")} />
        ))}
        <Figure label={t("firstAnswer")} value={length(data.firstAnswerMinutes)} notEnough={none} source={t("middle")} />
        <Figure label={t("closing")} value={length(data.closingMinutes)} notEnough={none} source={t("middle")} />
        <Figure
          label={t("inTime")}
          value={inTime.state === "ready" ? new Intl.NumberFormat(locale, { style: "percent" }).format(inTime.percent / 100) : null}
          notEnough={none}
          source={inTime.state === "ready" ? t("fromTickets", { count: inTime.of }) : t("needsTickets", { count: inTime.of, needed: inTime.needed })}
        />
        <Figure label={t("stars")} value={stars.average === null ? null : t("starsValue", { average: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(stars.average) })} notEnough={none} source={t("fromStudents", { count: stars.count })} />
      </Figures>
      <Section title={t("byQueue")}>
        {data.queues.length === 0 ? (
          <p>{t("noTickets")}</p>
        ) : (
          <div className={tables.scroll} role="region" aria-label={desk("queue")} tabIndex={0}>
            <table className={tables.table}>
              <thead>
                <tr>
                  <th scope="col">{desk("queue")}</th>
                  <th scope="col">{t("opened")}</th>
                  <th scope="col">{t("waiting")}</th>
                </tr>
              </thead>
              <tbody>
                {data.queues.map(({ queue, opened, waiting }) => (
                  <tr key={queue}>
                    <th scope="row">{desk(`queues.${queue}`)}</th>
                    <td>{opened}</td>
                    <td>{waiting}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}
