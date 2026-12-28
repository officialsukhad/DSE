"use client";

import { useLocale, useTranslations } from "next-intl";
import { financeReportSchema, type FinanceReport } from "../../contracts/finance";
import { useOwn } from "../account/use-own";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { PageFrame, Section } from "../commerce/parts";
import { Chart } from "../figures/chart";
import { Period, usePeriodWords } from "../figures/period";
import { FormProblem } from "../identity/form-problem";
import table from "../learning/table.module.css";
import { momentOf } from "../learning/time";
import { Facts } from "../library/video-usage-page";
import { ExportForm } from "../operations/export-form";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";

/** P26e. Totals by day, course and method. Every number comes from the server, which adds up the ledger. */
export function ReportsPage() {
  const t = useTranslations("financeReport");
  return (
    <NeedsPermission anyOf={["financeReport.view"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        <Period>{(from, to) => <Report key={`${from} ${to}`} from={from} to={to} />}</Period>
        <Section title={t("files")}>
          <p>{t("filesHelp")}</p>
          <ExportForm kinds={["ledger", "orders"]} />
        </Section>
      </PageFrame>
    </NeedsPermission>
  );
}

const sums = ["salesCents", "discountCents", "refundedCents", "disputedCents", "otherCents", "feesCents", "netCents"] as const;
type Money = FinanceReport["total"];

function Report({ from, to }: { from: string; to: string }) {
  const all = useTranslations();
  const { data, failure } = useOwn(withQuery("/finance-report", { from, to }), financeReportSchema);
  if (!data) return failure ? <FormProblem failure={failure} waitSeconds={0} /> : <p role="status" data-loading="">{all("a11y.loadingContent")}</p>;
  return <Shown report={data} />;
}

function Shown({ report }: { report: FinanceReport }) {
  const t = useTranslations("financeReport");
  const all = useTranslations();
  const locale = useLocale();
  const words = usePeriodWords(report);
  const { total, unsettledCents, days, courses, methods } = report;
  const amount = (money: Money, key: (typeof sums)[number]) => {
    const cents = money[key];
    return cents === null ? t("feesUnknown") : shownCents(locale, cents);
  };
  const dayName = (day: string) => shownDay(locale, momentOf(day));
  return (
    <>
      <p className={commerce.note}>{words.asOf}</p>
      <Section title={t("total")}>
        <Facts facts={[[t("orders"), String(total.orders)], ...sums.map((key) => [t(`sums.${key}`), amount(total, key)] as const), [t("unsettled"), shownCents(locale, unsettledCents)]]} />
        <p className={commerce.note}>{t("totalHelp")}</p>
      </Section>
      {total.orders === 0 && days.length === 0 ? (
        <p>{t("none")}</p>
      ) : (
        <>
          {days.length > 0 && (
            <Chart kind="bar" title={t("salesByDay")} columns={[t("day"), t("sums.salesCents")]} points={days.map(({ day, salesCents }) => ({ id: day, label: dayName(day), value: salesCents, shown: shownCents(locale, salesCents) }))} />
          )}
          <MoneyTable title={t("byDay")} first={t("day")} rows={days.map(({ day, ...money }) => ({ id: day, name: dayName(day), money }))} amount={amount} />
          <MoneyTable title={t("byCourse")} first={t("course")} help={t("courseHelp")} rows={courses.map(({ courseId, title, ...money }) => ({ id: courseId, name: shownIn(locale, title), money }))} amount={amount} />
          <MoneyTable title={t("byMethod")} first={t("method")} rows={methods.map(({ method, ...money }) => ({ id: method, name: all(`buying.method.${method}`), money }))} amount={amount} />
        </>
      )}
    </>
  );
}

type MoneyTableProps = { title: string; first: string; help?: string; rows: { id: string; name: string; money: Money }[]; amount: (money: Money, key: (typeof sums)[number]) => string };

function MoneyTable({ title, first, help, rows, amount }: MoneyTableProps) {
  const t = useTranslations("financeReport");
  if (rows.length === 0) return null;
  return (
    <Section title={title}>
      {help && <p className={commerce.note}>{help}</p>}
      <div className={table.scroll} role="group" aria-label={title} tabIndex={0}>
        <table className={`${table.table} ${table.numbers}`}>
          <thead>
            <tr>
              <th scope="col">{first}</th>
              <th scope="col">{t("orders")}</th>
              {sums.map((key) => (
                <th key={key} scope="col">
                  {t(`sums.${key}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, name, money }) => (
              <tr key={id}>
                <th scope="row">{name}</th>
                <td>{money.orders}</td>
                {sums.map((key) => (
                  <td key={key}>{amount(money, key)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
