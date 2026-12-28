"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import type { z } from "zod";
import { coursesResponseSchema } from "../../contracts/catalogue";
import {
  addCompensationRuleRequestSchema,
  compensationRuleSchema,
  compensationRulesResponseSchema,
  earningActionRequestSchema,
  earningSchema,
  earningsResponseSchema,
  earningStates,
  type CompensationRule,
  type Earning,
} from "../../contracts/finance";
import { managedTutorsResponseSchema } from "../../contracts/operations";
import type { Locale } from "../../i18n/locales";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Button } from "../controls/button";
import { Tabs } from "../controls/tabs";
import { FormProblem } from "../identity/form-problem";
import table from "../learning/table.module.css";
import { hongKongToday, momentOf } from "../learning/time";
import { Facts } from "../library/video-usage-page";
import { Action } from "../operations/action";
import { ExportForm } from "../operations/export-form";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { useAll } from "../publishing/use-all";
import { useWorkspaceViewer } from "../shell/workspace-frame";

type Reply = z.infer<typeof earningsResponseSchema>;
const looks = { working: "wait", approved: "good", paid: "good" } as const;
/** 1250 is 12.5%. */
const percentWords = (locale: Locale, basisPoints: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(basisPoints / 10_000);
const monthWords = (locale: Locale, month: string) => new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "Asia/Hong_Kong" }).format(new Date(`${month}-15T00:00:00+08:00`));

/** Typed percent with up to two decimals, as hundredths of a percent. */
export const basisPointsOf = (text: string) => (/^\s*\d{1,3}(\.\d{1,2})?\s*%?\s*$/.test(text) ? Math.round(Number.parseFloat(text) * 100) : null);

/** P26f. What tutors earn, for Finance: the rules that were agreed, and each month worked out from them. */
export function EarningsPage() {
  const t = useTranslations("earnings");
  return (
    <NeedsPermission anyOf={["earning.approve"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        <Tabs
          label={t("title")}
          items={[
            { id: "months", label: t("months"), content: <Months /> },
            { id: "rules", label: t("rules"), content: <Rules /> },
          ]}
        />
      </PageFrame>
    </NeedsPermission>
  );
}

/** This month and the 23 before it, newest first. */
function lastMonths() {
  const [year = 0, month = 1] = hongKongToday().split("-").map(Number);
  return Array.from({ length: 24 }, (_, back) => new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 7));
}

function Months() {
  const t = useTranslations("earnings");
  const all = useTranslations();
  const locale = useLocale();
  const { first, failure, reload } = useOwnPages<Earning, Reply>("/earnings", earningsResponseSchema);
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  const again = () => setRound((count) => count + 1);
  return (
    <Section title={t("months")}>
      <Said>{said}</Said>
      {!first ? (
        failure ? (
          <>
            <FormProblem failure={failure} waitSeconds={0} />
            <div>
              <Button variant="outline" onPress={() => void reload()}>
                {all("action.tryAgain")}
              </Button>
            </div>
          </>
        ) : (
          <p role="status" data-loading="">{all("a11y.loadingContent")}</p>
        )
      ) : !first.hasRules ? (
        <p>{t("nothingAgreed")}</p>
      ) : (
        <>
          <p className={commerce.note}>{t("monthsHelp")}</p>
          <StaffList
            key={round}
            path="/earnings"
            reply={earningsResponseSchema}
            label={t("months")}
            empty={t("noMonths")}
            choices={[
              { key: "month", label: t("month"), options: lastMonths().map((id) => ({ id, label: monthWords(locale, id) })) },
              { key: "state", label: t("state"), options: earningStates.map((id) => ({ id, label: t(`states.${id}`) })) },
            ]}
          >
            {(earning) => (
              <OneMonth key={earning.id} earning={earning} name={`${earning.tutor.name}, ${monthWords(locale, earning.month)}`}>
                <MonthActions
                  earning={earning}
                  onOutdated={again}
                  onDone={(words) => {
                    setSaid(words);
                    again();
                  }}
                />
              </OneMonth>
            )}
          </StaffList>
          <ExportForm kinds={["earnings"]} />
        </>
      )}
    </Section>
  );
}

function OneMonth({ earning, name, children }: { earning: Earning; name: string; children?: ReactNode }) {
  const t = useTranslations("earnings");
  const locale = useLocale();
  const { state, salesCents, refundsCents, feesCents, feesKnown, earnedCents, lines, approvedAt, paidOn } = earning;
  const cents = (amount: number) => shownCents(locale, amount);
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <strong className={commerce.name}>{name}</strong>
        <span className={commerce.amount}>{cents(earnedCents)}</span>
      </div>
      <p className={commerce.row}>
        <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
        <span className={commerce.note}>{paidOn ? t("paidOn", { day: shownDay(locale, momentOf(paidOn)) }) : approvedAt ? t("approvedOn", { day: shownDay(locale, approvedAt) }) : t("notFinal")}</span>
      </p>
      <Facts
        facts={[
          [t("sales"), cents(salesCents)],
          [t("refunds"), cents(refundsCents)],
          [t("fees"), cents(feesCents)],
          [t("earned"), cents(earnedCents)],
        ]}
      />
      {!feesKnown && <p className={commerce.note}>{t("feesUnknown")}</p>}
      {lines.length > 0 && (
        <details className={commerce.fold}>
          <summary>{t("byCourse")}</summary>
          <div className={table.scroll} role="region" aria-label={`${t("byCourse")}: ${name}`} tabIndex={0}>
            <table className={`${table.table} ${table.numbers}`}>
              <thead>
                <tr>
                  {(["course", "sold", "refundedCount", "sales", "refunds", "share", "earned"] as const).map((key) => (
                    <th key={key} scope="col">
                      {t(key)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.map(({ course, sold, refunded, salesCents: sales, refundsCents: refunds, shareBasisPoints, earnedCents: earned }, index) => (
                  <tr key={`${course.id} ${index}`}>
                    <th scope="row">{shownIn(locale, course.title)}</th>
                    <td>{sold}</td>
                    <td>{refunded}</td>
                    <td>{cents(sales)}</td>
                    <td>{cents(refunds)}</td>
                    <td>{percentWords(locale, shareBasisPoints)}</td>
                    <td>{cents(earned)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {children}
    </li>
  );
}

type MonthActionsProps = { earning: Earning; onDone: (words: string) => void; onOutdated: () => void };

function MonthActions({ earning: { id, version, state, tutor, month, earnedCents, actions }, onDone, onOutdated }: MonthActionsProps) {
  const t = useTranslations("earnings");
  const locale = useLocale();
  const facts = { name: tutor.name, month: monthWords(locale, month), amount: shownCents(locale, earnedCents) };
  if (actions.length === 0) return state === "working" ? <p className={commerce.note}>{t("notYet")}</p> : null;
  return actions.map((action) => (
    <Action
      key={action}
      id={`earning ${id} ${action}`}
      label={t(`actions.${action}`)}
      named={`${tutor.name}, ${facts.month}`}
      intro={t(`actionHelp.${action}`, facts)}
      isHeld
      {...(action === "markPaid" && { fields: [{ name: "paidOn", label: t("paidOnTyped"), kind: "date" as const }], start: { paidOn: hongKongToday() } })}
      schema={earningActionRequestSchema}
      reply={earningSchema}
      call={({ paidOn }) => ({ path: `/earnings/${encodeURIComponent(id)}/actions`, body: { action, version, paidOn: action === "markPaid" ? (paidOn ?? "") : null } })}
      onOutdated={onOutdated}
      onDone={() => onDone(t(`actionDone.${action}`, facts))}
    />
  ));
}

/** The rules. A rule is never changed: a new one begins on a later day. */
function Rules() {
  const t = useTranslations("earnings");
  const locale = useLocale();
  const pages = useOwnPages<CompensationRule>("/compensation-rules", compensationRulesResponseSchema);
  const tutors = useAll("/managed-tutors", managedTutorsResponseSchema);
  const courses = useAll(withQuery("/courses", { locale }), coursesResponseSchema);
  const [said, setSaid] = useState("");
  const known = new Map([...(tutors.items ?? []).map(({ id, name }) => [id, name ?? t("noName")] as const), ...pages.items.map(({ tutorId, tutorName }) => [tutorId, tutorName] as const)]);
  const options = [...known].map(([id, label]) => ({ id, label }));
  return (
    <Section title={t("rules")}>
      <Said>{said}</Said>
      <p>{t("rulesHelp")}</p>
      {tutors.hasFailed && <p role="alert">{t(options.length > 0 ? "someTutors" : "noTutors")}</p>}
      <Action
        id="compensation rule"
        label={t("addRule")}
        intro={t("addRuleHelp")}
        variant="primary"
        isDisabled={options.length === 0}
        fields={[
          { name: "tutorId", label: t("tutor"), kind: "choice", options },
          { name: "courseId", label: t("course"), help: t("courseHelp"), kind: "choice", isOptional: true, options: courses.items?.map(({ id, title }) => ({ id, label: title })) ?? [] },
          { name: "shareBasisPoints", label: t("sharePercent"), help: t("shareHelp") },
          { name: "feesTakenOffFirst", label: t("feesFirst"), help: t("feesFirstHelp"), kind: "yesNo" },
          { name: "startsOn", label: t("startsOn"), help: t("startsOnHelp"), kind: "date" },
          { name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 },
        ]}
        isHeld
        schema={addCompensationRuleRequestSchema}
        reply={compensationRuleSchema}
        call={({ tutorId, courseId, shareBasisPoints, feesTakenOffFirst, startsOn, reason }) => ({
          path: "/compensation-rules",
          body: { tutorId, courseId: courseId || null, shareBasisPoints: basisPointsOf(shareBasisPoints ?? ""), feesTakenOffFirst: feesTakenOffFirst === "yes", startsOn, reason },
        })}
        onDone={({ tutorName }) => {
          setSaid(t("ruleAdded", { name: tutorName }));
          void pages.reload();
        }}
      />
      <ListOfPages pages={pages} label={t("rules")} empty={t("noRules")}>
        {({ id, tutorName, course, shareBasisPoints, feesTakenOffFirst, startsOn, addedByName }) => (
          <li key={id} className={commerce.item}>
            <div className={commerce.itemHead}>
              <strong className={commerce.name}>{tutorName}</strong>
              <span className={commerce.amount}>{percentWords(locale, shareBasisPoints)}</span>
            </div>
            <p>{course ? shownIn(locale, course.title) : t("everyCourse")}</p>
            <p className={commerce.note}>{[t("from", { day: shownDay(locale, momentOf(startsOn)) }), t(feesTakenOffFirst ? "feesOff" : "feesStay"), t("addedBy", { name: addedByName })].join(" · ")}</p>
          </li>
        )}
      </ListOfPages>
    </Section>
  );
}

/** The same months for a tutor, who sees only their own and changes nothing. */
export function MyEarningsPage() {
  const t = useTranslations("earnings");
  const locale = useLocale();
  const pages = useOwnPages<Earning, Reply>("/my-earnings", earningsResponseSchema);
  const viewer = useWorkspaceViewer();
  if (!viewer) return null;
  const { first } = pages;
  return (
    <PageFrame title={t("title")} intro={t("myIntro")} isWide>
      {first && !first.hasRules ? (
        <p>{t("nothingAgreedTutor")}</p>
      ) : (
        <>
          <p className={commerce.note}>{t("monthsHelp")}</p>
          <ListOfPages pages={pages} label={t("months")} empty={t("noMonths")}>
            {(earning) => <OneMonth key={earning.id} earning={earning} name={monthWords(locale, earning.month)} />}
          </ListOfPages>
        </>
      )}
    </PageFrame>
  );
}
