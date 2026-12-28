"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import {
  askRefundRequestSchema,
  orderSchema,
  type Order,
  type RefundState,
} from "../../contracts/commerce";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownList } from "../catalogue/format";
import { offeredRefundReasons } from "../catalogue/offered";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { CheckboxGroup } from "../controls/checkbox-group";
import { Form } from "../controls/form";
import { Select } from "../controls/select";
import { TextField } from "../controls/text-field";
import { fieldErrorsOf, fieldErrorWording } from "../identity/failure-wording";
import { FormProblem } from "../identity/form-problem";
import { mayHaveWorked, useRequest } from "../identity/use-request";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import styles from "./commerce.module.css";
import { shownCents } from "./money";
import { PageFrame, Said, Section, StateBadge, Totals } from "./parts";
import { orderLook } from "./purchases-page";
import { useFormDraft } from "./use-form-draft";

export const refundLook = (state: RefundState) =>
  state === "refunded" ? "good" : state === "requested" || state === "processing" ? "wait" : undefined;

/** One order of the student, with its receipts and refunds. */
export function PurchasePage({ orderId }: { orderId: string }) {
  if (!useWorkspaceViewer()) return null;
  return <Purchase orderId={orderId} />;
}

function Purchase({ orderId }: { orderId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const path = `/orders/${encodeURIComponent(orderId)}` as const;
  const { data: order, failure, reload, set } = useOwn(withQuery(path, { locale }), orderSchema);
  const [said, setSaid] = useState("");
  return (
    <PageFrame
      title={order ? t("payment.order", { number: order.number }) : t("orders.title")}
      back={{ href: destinationPath(locale, "student", "purchases"), label: t("orders.title") }}
      isLoading={!order && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {order && (
        <>
          <p className={styles.row}>
            <StateBadge look={orderLook(order.state)}>{t(`orders.state.${order.state}`)}</StateBadge>
            <span className={styles.note}>{t("orders.ordered", { date: shownDay(locale, order.createdAt) })}</span>
          </p>
          {order.state === "underReview" && <p>{t("payment.underReview")}</p>}
          {order.state === "awaitingPayment" && (
            <p>
              <Link href={linkedPagePath(locale, "checkoutOrder", { orderId: order.id })}>{t("orders.continue")}</Link>
            </p>
          )}
          <Lines order={order} />
          {order.receipts.length > 0 && (
            <Section title={t("orders.receipts")}>
              <ul className={styles.plain}>
                {order.receipts.map(({ id, kind, number, issuedAt }) => (
                  <li key={id}>
                    <Link href={linkedPagePath(locale, "receipt", { receiptId: id })}>{t(`orders.receiptKind.${kind}`, { number })}</Link>{" "}
                    <span className={styles.note}>{shownDay(locale, issuedAt)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Refunds order={order} path={path} set={set} reload={reload} said={said} setSaid={setSaid} />
          <p>
            <Link href={linkedPagePath(locale, "refundTerms", { orderId: order.id })}>{t("orders.refundTerms")}</Link>
          </p>
          <p>
            <Link href={`${linkedPagePath(locale, "tickets")}?order=${encodeURIComponent(order.id)}`}>{t("orders.help")}</Link>
          </p>
        </>
      )}
    </PageFrame>
  );
}

function Lines({ order }: { order: Order }) {
  const t = useTranslations();
  const locale = useLocale();
  const method = order.payment?.method;
  return (
    <Section title={t("orders.courses")}>
      {order.purpose === "gift" && <p>{t("orders.forGift")}</p>}
      {order.purpose === "group" && <p>{t("orders.forGroup", { count: order.places ?? 0 })}</p>}
      <ul className={styles.list}>
        {order.lines.map((line) => (
          <li key={line.id} className={styles.item}>
            <div className={styles.itemHead}>
              {line.slug ? (
                <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: line.slug })} className={styles.name}>
                  {line.title}
                </Link>
              ) : (
                <span className={styles.name}>{line.title}</span>
              )}
              <span className={styles.amount}>{shownCents(locale, line.priceCents)}</span>
            </div>
            <p className={styles.note}>
              {t(`course.type.${line.type}`)} · {t("cart.access", { days: line.accessDays })}
            </p>
            {line.batches.map((batch, index) => (
              <p key={index}>
                {line.batches.length > 1 && `${batch.courseTitle}: `}
                {batch.title} · {batch.timetable} · {t("orders.starts", { date: shownDay(locale, batch.startsAt) })}
              </p>
            ))}
            {line.refundedCents > 0 && <p className={styles.note}>{t("orders.refunded", { price: shownCents(locale, line.refundedCents) })}</p>}
          </li>
        ))}
      </ul>
      <Totals {...order} />
      {(order.couponCode || (method && order.paidAt)) && (
        <p className={styles.note}>
          {[
            order.couponCode && t("orders.coupon", { code: order.couponCode }),
            method && order.paidAt && t("orders.paidWith", { method: t(`buying.method.${method}`) }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
    </Section>
  );
}

type RefundsProps = {
  order: Order;
  path: `/${string}`;
  set: (order: Order) => void;
  reload: () => Promise<void>;
  said: string;
  setSaid: (said: string) => void;
};

function Refunds({ order, path, set, reload, said, setSaid }: RefundsProps) {
  const t = useTranslations("refund");
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const canAsk = order.lines.some(({ canAskRefund }) => canAskRefund);
  if (order.refunds.length === 0 && !canAsk && !said) return null;

  const withdraw = async (refundId: string) => {
    setSaid("");
    const result = await send({
      method: "POST",
      path: withQuery(`${path}/refunds/${encodeURIComponent(refundId)}/withdraw`, { locale }),
      reply: orderSchema,
      isKeyed: true,
    });
    if (result?.ok) {
      set(result.data);
      setSaid(t("withdrawn"));
    } else if (result && (result.failure.code === "CONFLICT" || mayHaveWorked(result.failure))) void reload();
  };
  const titles = new Map(order.lines.map(({ id, title }) => [id, title]));
  return (
    <Section title={t("title")}>
      <Said>{said}</Said>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {order.refunds.length > 0 && (
        <ul className={styles.list}>
          {order.refunds.map((refund) => (
            <li key={refund.id} className={styles.item}>
              <p className={styles.name}>
                {refund.lineIds.length > 0 ? shownList(locale, refund.lineIds.map((id) => titles.get(id) ?? "")) : t("wholePayment")}
              </p>
              <p className={styles.row}>
                <StateBadge look={refundLook(refund.state)}>{t(`state.${refund.state}`)}</StateBadge>
                <span className={styles.note}>{t(refund.reason ? "asked" : "started", { date: shownDay(locale, refund.requestedAt) })}</span>
              </p>
              {refund.amountCents !== null && <p>{t("amount", { price: shownCents(locale, refund.amountCents) })}</p>}
              {refund.message && <p className={styles.words}>{refund.message}</p>}
              {refund.state === "requested" && (
                <div>
                  <Button variant="outline" isBusy={isPending} isDisabled={waitSeconds > 0} onPress={() => void withdraw(refund.id)}>
                    {t("withdraw")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canAsk && (
        <details className={styles.fold}>
          <summary>{t("ask")}</summary>
          <AskRefund
            order={order}
            path={path}
            reload={reload}
            onSent={(next) => {
              set(next);
              setSaid(t("sent"));
            }}
          />
        </details>
      )}
    </Section>
  );
}

const nothingAsked = { lineIds: [] as string[], reason: null as string | null, details: "" };

function AskRefund({ order, path, reload, onSent }: { order: Order; path: `/${string}`; reload: () => Promise<void>; onSent: (order: Order) => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const draft = useFormDraft(`refund/${order.id}`, nothingAsked);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const lines = order.lines.filter(({ canAskRefund }) => canAskRefund);
  const lineIds = draft.values.lineIds.filter((id) => lines.some((line) => line.id === id));

  const ask = async () => {
    const input = { ...draft.values, lineIds, details: draft.values.details.trim() || null };
    const parsed = askRefundRequestSchema.safeParse(input);
    if (!parsed.success) {
      return setErrors({
        ...fieldErrorWording(t, fieldErrorsOf(parsed.error, input)),
        ...(lineIds.length === 0 && { lineIds: t("refund.chooseCourse") }),
        ...(!input.reason && { reason: t("refund.chooseReason") }),
      });
    }
    setErrors({});
    const result = await send({
      method: "POST",
      path: withQuery(`${path}/refunds`, { locale }),
      body: parsed.data,
      reply: orderSchema,
      isKeyed: true,
    });
    if (result?.ok) {
      draft.reset();
      onSent(result.data);
    } else if (result && ["CONFLICT", "ACTION_FORBIDDEN"].includes(result.failure.code)) void reload();
  };
  return (
    <div className={styles.stack}>
      <p>{t("refund.askIntro")}</p>
      <p>
        {t("refund.askRule")}{" "}
        <Link href={linkedPagePath(locale, "refundTerms", { orderId: order.id })} target="_blank">
          {t("orders.refundTerms")}
        </Link>
      </p>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <Form
        errors={errors}
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <CheckboxGroup
          name="lineIds"
          label={t("refund.courses")}
          options={lines.map(({ id, title }) => ({ id, label: title }))}
          value={lineIds}
          onChange={(lineIds) => draft.change({ lineIds })}
        />
        <Select
          name="reason"
          label={t("refund.reason")}
          placeholder={t("refund.chooseReason")}
          options={offeredRefundReasons.map((id) => ({ id, label: t(`refund.reasons.${id}`) }))}
          value={draft.values.reason}
          onChange={(key) => draft.change({ reason: key === null ? null : String(key) })}
        />
        <TextField
          name="details"
          label={t("refund.details")}
          optional={t("form.optional")}
          rows={4}
          value={draft.values.details}
          onChange={(details) => draft.change({ details })}
        />
        <div>
          <Button type="submit" variant="primary" isBusy={isPending} isDisabled={waitSeconds > 0}>
            {t("refund.send")}
          </Button>
        </div>
      </Form>
    </div>
  );
}
