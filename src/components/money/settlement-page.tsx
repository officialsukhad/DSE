"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { acceptSettlementRequestSchema, explainProblemRequestSchema, settlementProblemSchema, settlementProblemsResponseSchema, settlementSchema, type SettlementProblem } from "../../contracts/finance";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { ListOfPages, PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { momentOf } from "../learning/time";
import { Facts } from "../library/video-usage-page";
import { Action } from "../operations/action";
import { NeedsPermission } from "../publishing/staff-frame";
import { settlementLooks } from "./settlements-page";

export function SettlementPage({ settlementId }: { settlementId: string }) {
  return (
    <NeedsPermission anyOf={["settlement.manage"]}>
      <OneSettlement key={settlementId} settlementId={settlementId} />
    </NeedsPermission>
  );
}

/** One statement: its sums, every difference with its explanation, and accepting it. */
function OneSettlement({ settlementId }: { settlementId: string }) {
  const t = useTranslations("settlements");
  const locale = useLocale();
  const path = `/settlements/${encodeURIComponent(settlementId)}` as const;
  const { data, failure, reload, set } = useOwn(path, settlementSchema);
  const problems = useOwnPages<SettlementProblem>(`${path}/problems`, settlementProblemsResponseSchema);
  const [said, setSaid] = useState("");
  const again = () => {
    void reload();
    void problems.reload();
  };
  const cents = (amount: number) => shownCents(locale, amount);
  return (
    <PageFrame
      title={data?.reference ?? t("one")}
      intro={
        data && (
          <p className={commerce.row}>
            <StateBadge look={settlementLooks[data.state]}>{t(`states.${data.state}`)}</StateBadge>
            {t("days", { from: shownDay(locale, momentOf(data.from)), to: shownDay(locale, momentOf(data.to)) })}
          </p>
        )
      }
      back={{ href: destinationPath(locale, "finance", "settlement"), label: t("title") }}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && (
        <>
          <Said>{said}</Said>
          <Section title={t("sums")}>
            <Facts
              facts={[
                [t("lines"), String(data.lines)],
                [t("paid"), cents(data.paidCents)],
                [t("refunded"), cents(data.refundedCents)],
                [t("fees"), cents(data.feeCents)],
                [t("payout"), cents(data.payoutCents)],
                [t("ledger"), cents(data.ledgerCents)],
                [t("difference"), cents(data.differenceCents)],
              ]}
            />
            <p className={commerce.note}>{t("received", { time: shownMoment(locale, data.receivedAt) })}</p>
          </Section>
          <Section title={t("problems")}>
            <p>{t("problemsHelp")}</p>
            <ListOfPages pages={problems} label={t("problems")} empty={t(data.state === "checking" ? "stillChecking" : "noProblems")}>
              {(problem) => (
                <Problem
                  key={problem.id}
                  problem={problem}
                  path={path}
                  isFixed={data.state === "accepted"}
                  onDone={(next) => {
                    setSaid(t("explained"));
                    problems.update((one) => (one.id === next.id ? next : one));
                    void reload();
                  }}
                  onOutdated={again}
                />
              )}
            </ListOfPages>
          </Section>
          <Section title={t("accept")}>
            {data.state === "accepted" ? (
              <p>{data.acceptedBy ? t("acceptedBy", { name: data.acceptedBy }) : t("states.accepted")}</p>
            ) : data.canAccept ? (
              <Action
                id={`accept settlement ${settlementId}`}
                label={t("accept")}
                intro={t("acceptHelp")}
                variant="primary"
                fields={[{ name: "note", label: t("note"), kind: "long", max: 1000, ...(data.differenceCents === 0 ? { isOptional: true } : { help: t("noteForDifference", { amount: cents(data.differenceCents) }) }) }]}
                isHeld
                schema={acceptSettlementRequestSchema}
                reply={settlementSchema}
                call={({ note }) => ({ path: `${path}/accept`, body: { version: data.version, note: note || null } })}
                onOutdated={again}
                onDone={(next) => {
                  set(next);
                  setSaid(t("accepted"));
                }}
              />
            ) : (
              <>
                <p>{t(data.state === "checking" ? "stillChecking" : "explainFirst")}</p>
                <div>
                  <Button variant="outline" onPress={again}>
                    {t("again")}
                  </Button>
                </div>
              </>
            )}
          </Section>
        </>
      )}
    </PageFrame>
  );
}

type ProblemProps = { problem: SettlementProblem; path: `/${string}`; isFixed: boolean; onDone: (next: SettlementProblem) => void; onOutdated: () => void };

function Problem({ problem: { id, why, payment, order, statementCents, ledgerCents, explanation }, path, isFixed, onDone, onOutdated }: ProblemProps) {
  const t = useTranslations("settlements");
  const all = useTranslations();
  const locale = useLocale();
  const amount = (cents: number | null) => (cents === null ? t("notThere") : shownCents(locale, cents));
  return (
    <li className={commerce.item}>
      <p className={commerce.row}>
        <strong>{t(`why.${why}`)}</strong>
        <StateBadge look={explanation ? "good" : "wait"}>{t(explanation ? "isExplained" : "needsExplaining")}</StateBadge>
      </p>
      {payment && (
        <p className={commerce.note}>
          {t("payment")} <code>{payment}</code>
        </p>
      )}
      {order && (
        <p>
          <Link href={linkedPagePath(locale, "financeOrder", { orderId: order.id })}>{all("staffOrders.order", { number: order.number })}</Link>
        </p>
      )}
      <Facts
        facts={[
          [t("inStatement"), amount(statementCents)],
          [t("inLedger"), amount(ledgerCents)],
        ]}
      />
      {explanation && <p className={commerce.words}>{explanation}</p>}
      {!isFixed && (
        <Action
          id={`settlement problem ${id}`}
          label={t(explanation ? "changeExplanation" : "explain")}
          named={payment ?? order?.number ?? t(`why.${why}`)}
          fields={[{ name: "explanation", label: t("explanation"), help: t("explanationHelp"), kind: "long", max: 1000 }]}
          start={{ explanation: explanation ?? "" }}
          schema={explainProblemRequestSchema}
          reply={settlementProblemSchema}
          call={(body) => ({ method: "PUT", path: `${path}/problems/${encodeURIComponent(id)}`, body: { explanation: body.explanation } })}
          onOutdated={onOutdated}
          onDone={onDone}
        />
      )}
    </li>
  );
}
