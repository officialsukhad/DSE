"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { migrationOrdersResponseSchema, orderExceptions, orderOutcomes, type MigrationBatch, type MigrationOrder, type OrderOutcome } from "../../contracts/migration";
import { shownLastDay, shownList, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { Said, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { shownIn } from "../publishing/form-values";
import { DecideOrder } from "./decide-order";
import { batchPath, shownAmount } from "./parts";

const looks = {
  ready: "good",
  needsDecision: "wait",
  duplicate: undefined,
  leftOut: undefined,
  rejected: "wait",
  imported: "good",
  failed: "wait",
  reversed: undefined,
  kept: undefined,
} as const satisfies Record<OrderOutcome, "good" | "wait" | undefined>;

type BatchOrdersProps = { batch: MigrationBatch; onDecided: () => void; onOutdated: () => void };

export function BatchOrders({ batch: { id, state, counts }, onDecided, onOutdated }: BatchOrdersProps) {
  const t = useTranslations("migration");
  return (
    <Section title={t("orders")}>
      <StaffList
        path={`${batchPath(id)}/orders`}
        reply={migrationOrdersResponseSchema}
        label={t("orders")}
        empty={t("noOrders")}
        searchHelp={t("orderSearch")}
        shortestSearch={1}
        choices={[
          { key: "outcome", label: t("outcomeFilter"), options: orderOutcomes.filter((one) => counts[one] > 0).map((one) => ({ id: one, label: t(`outcome.${one}`) })) },
          { key: "exception", label: t("exceptionFilter"), options: orderExceptions.map((one) => ({ id: one, label: t(`exceptions.${one}`) })) },
        ]}
      >
        {(order) => <Order key={order.id} start={order} isOpened={state === "opened"} onDecided={onDecided} onOutdated={onOutdated} />}
      </StaffList>
    </Section>
  );
}

/** Rows of the file that are named. An order with more is found by its number. */
const shownRows = 10;

type OrderProps = { start: MigrationOrder; isOpened: boolean; onDecided: () => void; onOutdated: () => void };

function Order({ start, isOpened, onDecided, onOutdated }: OrderProps) {
  const t = useTranslations("migration");
  const locale = useLocale();
  const [order, setOrder] = useState(start);
  const [said, setSaid] = useState("");
  const { sourceNumber, paidAt, payment, currency, paidCents, refundedCents, buyer, lines, outcome, exceptions, rows, decision, reason, decidedBy, learner, acceptance, choices } = order;
  const amount = (cents: number | null) => (currency && cents !== null ? shownAmount(locale, cents, currency) : null);
  const facts = [paidAt ? t("paidAt", { time: shownMoment(locale, paidAt) }) : t("neverPaid"), t(`payment.${payment}`), amount(paidCents), refundedCents ? t("backAmount", { amount: amount(refundedCents) ?? "" }) : null];
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <span className={commerce.name}>{sourceNumber}</span>
        <StateBadge look={looks[outcome]}>{t(`outcome.${outcome}`)}</StateBadge>
      </div>
      <p className={commerce.note}>{facts.filter(Boolean).join(" · ")}</p>
      {buyer && <p>{t("buyer", { buyer })}</p>}
      <ul className={commerce.plain}>
        {lines.map(({ title, quantity, course, endsAt }, index) => (
          <li key={index}>
            {title}
            {quantity > 1 && ` · ${t("times", { count: quantity })}`}: {course ? (endsAt ? t("opensUntil", { course: shownIn(locale, course), day: shownLastDay(locale, endsAt) }) : shownIn(locale, course)) : t("noCourse")}
          </li>
        ))}
      </ul>
      {exceptions.length > 0 && (
        <ul aria-label={`${t("exceptionFilter")}: ${sourceNumber}`} className={commerce.plain}>
          {exceptions.map((one) => (
            <li key={one}>
              <strong>{t(`exceptions.${one}`)}</strong>
            </li>
          ))}
        </ul>
      )}
      {learner && (
        <p>
          {t("isFor", { name: learner.label })} · {t(`acceptance.${acceptance}`)}
        </p>
      )}
      {decision && <p className={commerce.words}>{decidedBy ? t("decisionBy", { decision: t(`decisions.${decision.kind}`), name: decidedBy, reason: reason ?? "" }) : `${t(`decisions.${decision.kind}`)}. ${reason ?? ""}`}</p>}
      {rows.length > 0 && <p className={commerce.note}>{t("rows", { rows: shownList(locale, rows.slice(0, shownRows).map(String)) + (rows.length > shownRows ? " …" : "") })}</p>}
      <Said>{said}</Said>
      {choices.length > 0 && (
        <DecideOrder
          order={order}
          onDecided={(next) => {
            setOrder(next);
            setSaid(t(isOpened ? "decisionSavedLater" : "decisionSaved"));
            onDecided();
          }}
          onOutdated={onOutdated}
        />
      )}
    </li>
  );
}
