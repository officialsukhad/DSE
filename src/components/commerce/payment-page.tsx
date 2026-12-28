"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState } from "react";
import { orderSchema, paymentPageSchema, type Order } from "../../contracts/commerce";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { callApi } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { viewerResource } from "../identity/resource";
import { sameSessionReturned, sessionHasEnded } from "../identity/session-return";
import { useRequest } from "../identity/use-request";
import { SignedInOnly } from "./buying-frame";
import styles from "./commerce.module.css";
import { Confirm, PageFrame, Totals } from "./parts";
import { usePaymentPage } from "./use-payment-page";

/** Quick at first, because most payments are confirmed within seconds. */
const quickPause = 2_000;
const slowPause = 5_000;
const quickFor = 20_000;
const stopAfter = 120_000;

/** A gift and the places of a group never went through the cart, and give the buyer no course. */
const isForOthers = (order: Order): order is Order & { purpose: "gift" | "group" } => order.purpose === "gift" || order.purpose === "group";

type Phase = "waiting" | "processing" | "failed" | "paid" | "expired" | "cancelled" | "underReview";

export function paymentPhase({ state, payment }: Pick<Order, "state" | "payment">): Phase {
  if (state !== "awaitingPayment") return state;
  if (payment?.state === "failed" || payment?.state === "cancelled" || payment?.state === "expired") return "failed";
  return payment?.state === "processing" ? "processing" : "waiting";
}

/** P07b, after leaving to pay. Coming back proves nothing, so the page shows only what the server knows. */
export function PaymentPage({ orderId }: { orderId: string }) {
  const t = useTranslations("payment");
  return (
    <SignedInOnly title={t("title")} studentsOnly>
      {(viewer) => <Payment key={viewer.id} orderId={orderId} />}
    </SignedInOnly>
  );
}

function Payment({ orderId }: { orderId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const ordersPath = `/orders/${encodeURIComponent(orderId)}` as const;
  const path = withQuery(ordersPath, { locale });
  const { data: order, failure, reload, set } = useOwn(path, orderSchema);
  const [round, setRound] = useState(0);
  const [stoppedRound, setStoppedRound] = useState<number | null>(null);
  const phase = order && paymentPhase(order);
  const isOpen = phase === "waiting" || phase === "processing";
  const hasStopped = isOpen && stoppedRound === round;

  useEffect(() => {
    if (!isOpen) return;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let isOver = false;
    const plan = () => {
      const age = Date.now() - started;
      if (age >= stopAfter) return setStoppedRound(round);
      timer = setTimeout(() => void look(), age < quickFor ? quickPause : slowPause);
    };
    const look = async () => {
      const result = await callApi({ method: "GET", path, reply: orderSchema });
      if (isOver) return;
      if (result.ok) set(result.data);
      else if (sessionHasEnded(result.failure)) {
        await viewerResource.load();
        await sameSessionReturned();
      }
      if (!isOver) plan();
    };
    plan();
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [isOpen, round, path, set]);

  const checkAgain = () => {
    setRound((count) => count + 1);
    void reload();
  };
  return (
    <PageFrame title={t("payment.title")} isLoading={!order && !failure} failure={failure} onRetry={() => void reload()}>
      {order && phase && (
        <>
          <p className={styles.note}>{t("payment.order", { number: order.number })}</p>
          <div role="status" className={`${styles.box} ${phase === "paid" ? styles.good : phase === "failed" ? styles.warning : ""}`}>
            <strong>{t(`payment.${phase}Title`)}</strong>
            <p>{phase === "paid" && isForOthers(order) ? t(`payment.paidFor.${order.purpose}`) : t(`payment.${phase}`)}</p>
            {order.payBefore && phase !== "processing" && (
              <p>{t("payment.payBefore", { time: shownMoment(locale, order.payBefore) })}</p>
            )}
            {phase === "failed" && !order.canPay && <p>{t("payment.tooLate")}</p>}
            {hasStopped && <p>{t("payment.stopped")}</p>}
          </div>
          {hasStopped && (
            <div>
              <Button variant="outline" onPress={checkAgain}>
                {t("payment.checkAgain")}
              </Button>
            </div>
          )}
          <ul className={styles.plain}>
            {order.lines.map(({ id, title }) => (
              <li key={id}>{title}</li>
            ))}
          </ul>
          <Totals {...order} />
          <PaymentActions order={order} path={ordersPath} set={set} checkAgain={checkAgain} />
          <NextLinks order={order} />
        </>
      )}
    </PageFrame>
  );
}

type PaymentActionsProps = { order: Order; path: `/${string}`; set: (order: Order) => void; checkAgain: () => void };

function PaymentActions({ order, path, set, checkAgain }: PaymentActionsProps) {
  const t = useTranslations("payment");
  const locale = useLocale();
  const { send, isPending, failure, waitSeconds } = useRequest();
  const { isLeaving, open } = usePaymentPage(checkAgain);
  const pay = async () => {
    if (isLeaving) return;
    const result = await send({ method: "POST", path: `${path}/pay`, reply: paymentPageSchema, isKeyed: true });
    if (result?.ok) open(result.data.url);
    else if (result) checkAgain();
  };
  const cancel = async () => {
    const result = await send({
      method: "POST",
      path: withQuery(`${path}/cancel`, { locale }),
      reply: orderSchema,
      isKeyed: true,
    });
    if (result?.ok) set(result.data);
    else if (result) checkAgain();
  };
  return (
    <>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {(order.canPay || order.canCancel) && (
        <div className={styles.row}>
          {order.canPay && (
            <Button variant="primary" isBusy={isPending || isLeaving} isDisabled={waitSeconds > 0} onPress={() => void pay()}>
              {t("payAgain")}
            </Button>
          )}
          {order.canCancel && (
            <Confirm
              label={t("cancel")}
              question={t(isForOthers(order) ? "cancelSureOther" : "cancelSure")}
              yes={t("cancelYes")}
              no={t("cancelNo")}
              isBusy={isPending || isLeaving}
              onYes={() => void cancel()}
            />
          )}
        </div>
      )}
    </>
  );
}

function NextLinks({ order }: { order: Order }) {
  const t = useTranslations("payment");
  const locale = useLocale();
  const receipt = order.receipts.find(({ kind }) => kind === "receipt");
  const isUnpaid = order.state === "expired" || order.state === "cancelled" || (order.state === "awaitingPayment" && !order.canPay);
  return (
    <p className={styles.row}>
      {isForOthers(order) && <Link href={destinationPath(locale, "student", "purchases")}>{t("purchases")}</Link>}
      {order.state === "paid" && !isForOthers(order) && <Link href={destinationPath(locale, "student", "myCourses")}>{t("myCourses")}</Link>}
      {receipt && <Link href={linkedPagePath(locale, "receipt", { receiptId: receipt.id })}>{t("seeReceipt")}</Link>}
      {isUnpaid && !isForOthers(order) && <Link href={destinationPath(locale, "public", "cart")}>{t("backToCart")}</Link>}
      <Link href={linkedPagePath(locale, "purchase", { orderId: order.id })}>{t("seeOrder")}</Link>
    </p>
  );
}
