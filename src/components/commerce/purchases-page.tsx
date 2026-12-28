"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { ordersResponseSchema, type OrderState } from "../../contracts/commerce";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { shownDay, shownList } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import { OwnGiving } from "../giving/own-giving";
import { OwnOffers } from "../offers/own-offers";
import styles from "./commerce.module.css";
import { shownCents } from "./money";
import { OwnList, PageFrame, StateBadge } from "./parts";

export const orderLook = (state: OrderState) =>
  state === "paid" ? "good" : state === "awaitingPayment" || state === "underReview" ? "wait" : undefined;

export function PurchasesPage() {
  const t = useTranslations();
  const locale = useLocale();
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame title={t("orders.title")} intro={t("orders.intro")}>
      <p>
        <Link href={linkedPagePath(locale, "tickets")}>{t("orders.tickets")}</Link>
      </p>
      <OwnList
        path={withQuery("/orders", { locale })}
        reply={ordersResponseSchema}
        label={t("orders.title")}
        empty={
          <StateMessage
            kind="empty"
            title={t("orders.none")}
            actions={<Link href={destinationPath(locale, "public", "courses")}>{t("cart.findCourses")}</Link>}
          />
        }
      >
        {(order) => (
          <li key={order.id} className={styles.item}>
            <div className={styles.itemHead}>
              <Link href={linkedPagePath(locale, "purchase", { orderId: order.id })} className={styles.name}>
                {t("payment.order", { number: order.number })}
              </Link>
              <span className={styles.amount}>{shownCents(locale, order.totalCents)}</span>
            </div>
            <p>{shownList(locale, order.titles)}</p>
            <p className={styles.row}>
              <StateBadge look={orderLook(order.state)}>{t(`orders.state.${order.state}`)}</StateBadge>
              <span className={styles.note}>{t("orders.ordered", { date: shownDay(locale, order.createdAt) })}</span>
              {order.refundedCents > 0 && (
                <span className={styles.note}>{t("orders.refunded", { price: shownCents(locale, order.refundedCents) })}</span>
              )}
            </p>
          </li>
        )}
      </OwnList>
      <OwnGiving />
      <OwnOffers />
    </PageFrame>
  );
}
