"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  managedOrderSchema,
  managedRefundSchema,
  resolveOrderRequestSchema,
  startRefundRequestSchema,
  type ManagedOrder,
} from "../../contracts/commerce-staff";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { SaveForm } from "../account/save-form";
import { useOwn } from "../account/use-own";
import { shownDay, shownLastDay, shownMoment } from "../catalogue/format";
import { Button } from "../controls/button";
import { TextField } from "../controls/text-field";
import { mayHaveWorked, useRequest } from "../identity/use-request";
import { LearnerLink } from "../learners/learner-link";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import styles from "./commerce.module.css";
import { paymentLook, refundStepLook, staffRefundPath, type MoneyWorkspace } from "./finance-lists";
import { shownCents } from "./money";
import { PageFrame, Said, Section, StateBadge, Totals } from "./parts";
import { orderLook } from "./purchases-page";
import { RefundAmounts, useRefundLines, type Amounts, type RefundLine } from "./refund-amounts";
import { useFormDraft } from "./use-form-draft";

type PageProps = { orderId: string; workspace: MoneyWorkspace };

export function StaffOrderPage(props: PageProps) {
  return (
    <NeedsPermission anyOf={["payment.view"]}>
      <StaffOrder {...props} />
    </NeedsPermission>
  );
}

function StaffOrder({ orderId, workspace }: PageProps) {
  const t = useTranslations();
  const locale = useLocale();
  const { data: order, failure, reload, set } = useOwn(`/managed-orders/${encodeURIComponent(orderId)}`, managedOrderSchema);
  const [said, setSaid] = useState("");
  return (
    <PageFrame
      title={order ? t("staffOrders.order", { number: order.number }) : t("staffOrders.ordersTitle")}
      back={{ href: destinationPath(locale, workspace, "orders"), label: t("staffOrders.ordersTitle") }}
      isWide
      isLoading={!order && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {order && (
        <>
          <p className={styles.row}>
            <StateBadge look={orderLook(order.state)}>{t(`orders.state.${order.state}`)}</StateBadge>
            {order.isDisputed && <StateBadge look="wait">{t("staffOrders.disputed")}</StateBadge>}
            <span className={styles.note}>
              {t("staffOrders.created", { date: shownMoment(locale, order.createdAt) })}
              {order.paidAt && ` · ${t("staffOrders.paid", { date: shownMoment(locale, order.paidAt) })}`}
            </span>
          </p>
          <Said>{said}</Said>
          {order.reviews.map((review) => (
            <Review
              key={review.paymentId}
              order={order}
              review={review}
              reload={reload}
              onDone={(next, message) => {
                set(next);
                setSaid(message);
              }}
            />
          ))}
          <Section title={t("staffOrders.student")}>
            <p>
              <LearnerLink student={order.student} workspace={workspace} />
              <br />
              {order.student.email}
            </p>
          </Section>
          <Bought order={order} />
          <MoneyRecords order={order} />
          <Access order={order} />
          <Papers order={order} />
          <OrderRefunds order={order} workspace={workspace} reload={reload} />
        </>
      )}
    </PageFrame>
  );
}

type ReviewProps = {
  order: ManagedOrder;
  review: ManagedOrder["reviews"][number];
  reload: () => Promise<void>;
  onDone: (order: ManagedOrder, message: string) => void;
};
type Decision = ReviewProps["review"]["actions"][number];

/** Money that arrived and gave no access. Someone gives the access, or sends the money back. */
function Review({ order, review, reload, onDone }: ReviewProps) {
  const t = useTranslations();
  const locale = useLocale();
  const request = useRequest();
  const draft = useFormDraft(`review/${review.paymentId}`, { decision: null as Decision | null, note: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const decision = review.actions.find((action) => action === draft.values.decision);
  const payment = order.payments.find(({ id }) => id === review.paymentId);

  const decide = async () => {
    const parsed = resolveOrderRequestSchema.safeParse({
      paymentId: review.paymentId,
      decision,
      version: order.version,
      note: draft.values.note,
    });
    if (!parsed.success) return setErrors({ note: t("form.required") });
    setErrors({});
    const result = await request.send({
      method: "POST",
      path: `/managed-orders/${encodeURIComponent(order.id)}/resolve`,
      body: parsed.data,
      reply: managedOrderSchema,
      isKeyed: true,
    });
    if (result?.ok) {
      draft.reset();
      onDone(result.data, t(`review.done.${parsed.data.decision}`));
    } else if (result && (result.failure.code === "CONFLICT" || mayHaveWorked(result.failure))) void reload();
  };
  return (
    <section aria-label={t("review.title")} className={`${styles.box} ${styles.warning}`}>
      <h2>{t("review.title")}</h2>
      <p>{t("review.intro")}</p>
      <p className={styles.name}>
        {payment && (
          <>
            {t("review.amount", { price: shownCents(locale, payment.amountCents) })}
            <br />
          </>
        )}
        {t(`review.reason.${review.reason}`)}
      </p>
      <p className={styles.note}>{shownMoment(locale, review.since)}</p>
      {review.actions.length === 0 && <p>{t("review.cannot")}</p>}
      {decision ? (
        <SaveForm
          request={request}
          errors={errors}
          onSave={() => void decide()}
          saveLabel={t(`review.${decision}`)}
          after={
            <div>
              <Button onPress={() => draft.reset()}>{t("action.cancel")}</Button>
            </div>
          }
        >
          <p>{t(`review.${decision}Intro`)}</p>
          <TextField
            name="note"
            autoFocus
            rows={3}
            maxLength={1000}
            label={t("review.note")}
            value={draft.values.note}
            onChange={(note) => draft.change({ note })}
          />
        </SaveForm>
      ) : (
        <div className={styles.row}>
          {review.actions.map((action) => (
            <Button
              key={action}
              variant="outline"
              onPress={() => {
                request.setFailure(null);
                draft.change({ decision: action });
              }}
            >
              {t(`review.${action}`)}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

function Bought({ order }: { order: ManagedOrder }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <Section title={t("staffOrders.courses")}>
      {(order.purpose === "gift" || order.purpose === "group") && <p>{t(`orders.staffFor.${order.purpose}`, { count: order.places ?? 0 })}</p>}
      <ul className={styles.list}>
        {order.lines.map((line) => (
          <li key={line.id} className={styles.item}>
            <div className={styles.itemHead}>
              <span className={styles.name}>{shownIn(locale, line.title)}</span>
              <span className={styles.amount}>{shownCents(locale, line.priceCents - line.discountCents)}</span>
            </div>
            <p className={styles.note}>{t(`course.type.${line.type}`)}</p>
            {line.batches.map((batch, index) => (
              <p key={index}>
                {line.batches.length > 1 && `${shownIn(locale, batch.courseTitle)}: `}
                {shownIn(locale, batch.title)} · {t("orders.starts", { date: shownDay(locale, batch.startsAt) })}
              </p>
            ))}
            {line.refundedCents > 0 && <p>{t("staffOrders.paidBack", { price: shownCents(locale, line.refundedCents) })}</p>}
          </li>
        ))}
      </ul>
      <Totals {...order} />
      {order.couponCode && <p className={styles.note}>{t("orders.coupon", { code: order.couponCode })}</p>}
    </Section>
  );
}

function MoneyRecords({ order }: { order: ManagedOrder }) {
  const t = useTranslations();
  const locale = useLocale();
  const balance = order.ledger.reduce((sum, { amountCents }) => sum + amountCents, 0);
  return (
    <>
      <Section title={t("staffOrders.payments")}>
        {order.payments.length === 0 && <p className={styles.note}>{t("staffOrders.noPayments")}</p>}
        <ul className={styles.list}>
          {order.payments.map((payment) => (
            <li key={payment.id} className={styles.item}>
              <div className={styles.itemHead}>
                <StateBadge look={paymentLook(payment.state)}>{t(`staffOrders.paymentState.${payment.state}`)}</StateBadge>
                <span className={styles.amount}>{shownCents(locale, payment.amountCents)}</span>
              </div>
              <p className={styles.note}>
                {payment.method ? t(`buying.method.${payment.method}`) : t("staffOrders.unknownMethod")} ·{" "}
                {shownMoment(locale, payment.updatedAt)}
                {payment.reference && ` · ${t("staffOrders.reference", { reference: payment.reference })}`}
              </p>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t("staffOrders.ledger")}>
        {order.ledger.length === 0 ? (
          <p className={styles.note}>{t("staffOrders.noLedger")}</p>
        ) : (
          <>
            <p className={styles.note}>{t("staffOrders.ledgerIntro")}</p>
            <dl className={styles.totals}>
              {order.ledger.map((entry) => (
                <div key={entry.id}>
                  <dt>
                    {t(`staffOrders.ledgerKind.${entry.kind}`)}{" "}
                    <span className={styles.note}>
                      {shownMoment(locale, entry.at)}
                      {entry.reference && ` · ${entry.reference}`}
                    </span>
                  </dt>
                  <dd>{shownCents(locale, entry.amountCents)}</dd>
                </div>
              ))}
              <div className={styles.sum}>
                <dt>{t("staffOrders.balance")}</dt>
                <dd>{shownCents(locale, balance)}</dd>
              </div>
            </dl>
          </>
        )}
      </Section>
    </>
  );
}

function Access({ order }: { order: ManagedOrder }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <Section title={t("staffOrders.access")}>
      {order.access.length === 0 && <p className={styles.note}>{t("staffOrders.noAccess")}</p>}
      <ul className={styles.plain}>
        {order.access.map(({ courseId, title, state, startsAt, endsAt }) => (
          <li key={courseId}>
            {shownIn(locale, title)} · {t(`staffOrders.accessState.${state}`)}{" "}
            <span className={styles.note}>
              ({shownDay(locale, startsAt)} – {shownLastDay(locale, endsAt)})
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Papers({ order }: { order: ManagedOrder }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <Section title={t("staffOrders.receipts")}>
      {order.receipts.length === 0 && <p className={styles.note}>{t("staffOrders.noReceipts")}</p>}
      <ul className={styles.plain}>
        {order.receipts.map(({ id, kind, number, issuedAt }) => (
          <li key={id}>
            <Link href={linkedPagePath(locale, "receipt", { receiptId: id })}>{t(`orders.receiptKind.${kind}`, { number })}</Link>{" "}
            <span className={styles.note}>{shownDay(locale, issuedAt)}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

type OrderRefundsProps = { order: ManagedOrder; workspace: MoneyWorkspace; reload: () => Promise<void> };

function OrderRefunds({ order, workspace, reload }: OrderRefundsProps) {
  const t = useTranslations();
  const locale = useLocale();
  const canStart = order.actions.includes("startRefund");
  if (order.refunds.length === 0 && !canStart) return null;
  return (
    <Section title={t("staffOrders.refundsTitle")}>
      {order.refunds.length > 0 && (
        <ul className={styles.list}>
          {order.refunds.map(({ id, state, amountCents, requestedAt }) => (
            <li key={id} className={styles.item}>
              <div className={styles.itemHead}>
                <Link href={staffRefundPath(locale, workspace, id)}>
                  {t("staffRefunds.requested", { date: shownMoment(locale, requestedAt) })}
                </Link>
                {amountCents !== null && <span className={styles.amount}>{shownCents(locale, amountCents)}</span>}
              </div>
              <StateBadge look={refundStepLook(state)}>{t(`staffRefunds.state.${state}`)}</StateBadge>
            </li>
          ))}
        </ul>
      )}
      {canStart && (
        <details className={styles.fold}>
          <summary>{t("staffRefunds.start")}</summary>
          <StartRefund order={order} workspace={workspace} reload={reload} />
        </details>
      )}
    </Section>
  );
}

const nothingTyped = { amounts: {} as Amounts, note: "", message: "" };

function StartRefund({ order, workspace, reload }: OrderRefundsProps) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const request = useRequest();
  const draft = useFormDraft(`startRefund/${order.id}`, nothingTyped);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const refundLines = useRefundLines();
  const lines: RefundLine[] = order.lines.map((line) => {
    const paidCents = line.priceCents - line.discountCents;
    return { lineId: line.id, title: line.title, paidCents, leftCents: paidCents - line.refundedCents };
  });

  const start = async () => {
    const { amounts, note, message } = draft.values;
    const read = refundLines.read(lines, amounts);
    const parsed = startRefundRequestSchema.safeParse({ orderId: order.id, lines: read.lines, note, message: message.trim() || null });
    if (!parsed.success || Object.keys(read.errors).length > 0) {
      return setErrors({ ...read.errors, ...(!note.trim() && { note: t("form.required") }) });
    }
    setErrors({});
    const result = await request.send({
      method: "POST",
      path: "/managed-refunds",
      body: parsed.data,
      reply: managedRefundSchema,
      isKeyed: true,
    });
    if (!result) return;
    if (result.ok) {
      draft.reset();
      return router.push(staffRefundPath(locale, workspace, result.data.id));
    }
    if (result.failure.code === "VALIDATION_FAILED") {
      setErrors(refundLines.refused(parsed.data.lines, lines, result.failure.fields));
      void reload();
    } else if (result.failure.code === "CONFLICT" || mayHaveWorked(result.failure)) void reload();
  };
  return (
    <div className={styles.stack}>
      <p>{t("staffRefunds.startIntro")}</p>
      <p>{t("staffRefunds.endsAccess")}</p>
      <SaveForm request={request} errors={errors} onSave={() => void start()} saveLabel={t("staffRefunds.start")}>
        <RefundAmounts lines={lines} amounts={draft.values.amounts} onChange={(amounts) => draft.change({ amounts })} />
        <TextField
          name="note"
          rows={3}
          maxLength={1000}
          label={t("staffRefunds.note")}
          value={draft.values.note}
          onChange={(note) => draft.change({ note })}
        />
        <TextField
          name="message"
          rows={3}
          maxLength={1000}
          label={t("staffRefunds.message")}
          optional={t("form.optional")}
          value={draft.values.message}
          onChange={(message) => draft.change({ message })}
        />
      </SaveForm>
    </div>
  );
}
