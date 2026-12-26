"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { orderStates, paymentMethods, paymentStates, type PaymentState } from "../../contracts/commerce";
import {
  managedOrdersResponseSchema,
  managedPaymentsResponseSchema,
  managedRefundsResponseSchema,
  refundedAmounts,
  refundStepStates,
  type RefundStepState,
} from "../../contracts/commerce-staff";
import { linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import { shownMoment } from "../catalogue/format";
import { NeedsPermission } from "../publishing/staff-frame";
import styles from "./commerce.module.css";
import { shownCents } from "./money";
import { PageFrame, StateBadge } from "./parts";
import { orderLook } from "./purchases-page";
import { StaffList } from "./staff-list";

/** Finance and Super admins have the same pages, each inside their own menu. */
export type MoneyWorkspace = "finance" | "admin";

export const staffOrderPath = (locale: Locale, workspace: MoneyWorkspace, orderId: string) =>
  linkedPagePath(locale, workspace === "admin" ? "adminOrder" : "financeOrder", { orderId });
export const staffRefundPath = (locale: Locale, workspace: MoneyWorkspace, refundId: string) =>
  linkedPagePath(locale, workspace === "admin" ? "adminRefund" : "financeRefund", { refundId });

export const paymentLook = (state: PaymentState) => (state === "paid" ? "good" : state === "processing" ? "wait" : undefined);
export const refundStepLook = (state: RefundStepState) =>
  state === "refunded" ? "good" : ["requested", "awaitingSecond", "processing", "failed"].includes(state) ? "wait" : undefined;

/** P26a. */
export function OrdersPage({ workspace }: { workspace: MoneyWorkspace }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["payment.view"]}>
      <PageFrame title={t("staffOrders.ordersTitle")} intro={t("staffOrders.ordersIntro")} isWide>
        <StaffList
          path="/managed-orders"
          reply={managedOrdersResponseSchema}
          label={t("staffOrders.list")}
          empty={t("staffOrders.none")}
          searchHelp={t("staffOrders.searchHelp")}
          hasDays
          choices={[
            {
              key: "state",
              label: t("staffOrders.state"),
              options: orderStates.map((id) => ({ id, label: t(`orders.state.${id}`) })),
            },
            {
              key: "refunded",
              label: t("staffOrders.refunded"),
              options: refundedAmounts.map((id) => ({ id, label: t(`staffOrders.refundedAmount.${id}`) })),
            },
            {
              key: "needs",
              label: t("staffOrders.needs"),
              options: [
                { id: "needsReview", label: t("staffOrders.needsReview") },
                { id: "disputed", label: t("staffOrders.needsDisputed") },
              ],
              asks: (id) => ({ [id]: "true" }),
            },
          ]}
        >
          {(order) => (
            <li key={order.id} className={styles.item}>
              <div className={styles.itemHead}>
                <Link href={staffOrderPath(locale, workspace, order.id)} className={styles.name}>
                  {t("staffOrders.order", { number: order.number })}
                </Link>
                <span className={styles.amount}>{shownCents(locale, order.totalCents)}</span>
              </div>
              <p>
                {order.student.name} · {order.student.email}
              </p>
              <p className={styles.row}>
                <StateBadge look={orderLook(order.state)}>{t(`orders.state.${order.state}`)}</StateBadge>
                {order.needsReview && <StateBadge look="wait">{t("staffOrders.needsReview")}</StateBadge>}
                {order.isDisputed && <StateBadge look="wait">{t("staffOrders.disputed")}</StateBadge>}
                <span className={styles.note}>
                  {t("staffOrders.created", { date: shownMoment(locale, order.createdAt) })}
                  {order.method && ` · ${t(`buying.method.${order.method}`)}`}
                  {order.refundedCents > 0 && ` · ${t("staffOrders.paidBack", { price: shownCents(locale, order.refundedCents) })}`}
                </span>
              </p>
            </li>
          )}
        </StaffList>
      </PageFrame>
    </NeedsPermission>
  );
}

export function PaymentsPage({ workspace }: { workspace: MoneyWorkspace }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["payment.view"]}>
      <PageFrame title={t("staffOrders.paymentsTitle")} intro={t("staffOrders.paymentsIntro")} isWide>
        <StaffList
          path="/managed-payments"
          reply={managedPaymentsResponseSchema}
          label={t("staffOrders.list")}
          empty={t("staffOrders.none")}
          searchHelp={t("staffOrders.searchHelp")}
          hasDays
          choices={[
            {
              key: "state",
              label: t("staffOrders.state"),
              options: paymentStates.map((id) => ({ id, label: t(`staffOrders.paymentState.${id}`) })),
            },
            {
              key: "method",
              label: t("staffOrders.method"),
              options: paymentMethods.map((id) => ({ id, label: t(`buying.method.${id}`) })),
            },
          ]}
        >
          {(payment) => (
            <li key={payment.id} className={styles.item}>
              <div className={styles.itemHead}>
                <Link href={staffOrderPath(locale, workspace, payment.order.id)} className={styles.name}>
                  {t("staffOrders.order", { number: payment.order.number })}
                </Link>
                <span className={styles.amount}>{shownCents(locale, payment.amountCents)}</span>
              </div>
              <p>{payment.studentName}</p>
              <p className={styles.row}>
                <StateBadge look={paymentLook(payment.state)}>{t(`staffOrders.paymentState.${payment.state}`)}</StateBadge>
                <span className={styles.note}>
                  {payment.method ? t(`buying.method.${payment.method}`) : t("staffOrders.unknownMethod")} ·{" "}
                  {shownMoment(locale, payment.updatedAt)}
                </span>
              </p>
              {payment.reference && <p className={styles.note}>{t("staffOrders.reference", { reference: payment.reference })}</p>}
            </li>
          )}
        </StaffList>
      </PageFrame>
    </NeedsPermission>
  );
}

export function RefundsPage({ workspace }: { workspace: MoneyWorkspace }) {
  const t = useTranslations();
  const locale = useLocale();
  return (
    <NeedsPermission anyOf={["refund.approve"]}>
      <PageFrame title={t("staffOrders.refundsTitle")} intro={t("staffOrders.refundsIntro")} isWide>
        <StaffList
          path="/managed-refunds"
          reply={managedRefundsResponseSchema}
          label={t("staffOrders.list")}
          empty={t("staffOrders.none")}
          searchHelp={t("staffOrders.searchHelp")}
          choices={[
            {
              key: "state",
              label: t("staffOrders.state"),
              options: refundStepStates.map((id) => ({ id, label: t(`staffRefunds.state.${id}`) })),
            },
          ]}
        >
          {(refund) => (
            <li key={refund.id} className={styles.item}>
              <div className={styles.itemHead}>
                <Link href={staffRefundPath(locale, workspace, refund.id)} className={styles.name}>
                  {t("staffRefunds.title", { number: refund.order.number })}
                </Link>
                {refund.amountCents !== null && <span className={styles.amount}>{shownCents(locale, refund.amountCents)}</span>}
              </div>
              <p>{refund.studentName}</p>
              <p className={styles.row}>
                <StateBadge look={refundStepLook(refund.state)}>{t(`staffRefunds.state.${refund.state}`)}</StateBadge>
                <span className={styles.note}>{shownMoment(locale, refund.requestedAt)}</span>
              </p>
            </li>
          )}
        </StaffList>
      </PageFrame>
    </NeedsPermission>
  );
}
