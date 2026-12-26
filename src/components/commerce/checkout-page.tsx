"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cartSchema, paymentPageSchema, type Cart } from "../../contracts/commerce";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import type { Viewer } from "../../contracts/viewer";
import { useOwn } from "../account/use-own";
import { shownDay } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { callApi } from "../identity/api-client";
import { FormProblem } from "../identity/form-problem";
import { mayHaveWorked, useRequest } from "../identity/use-request";
import { SellerDetails } from "../site/seller";
import { StateMessage } from "../states/state-message";
import { SignedInOnly } from "./buying-frame";
import { cartChanges, type CartChange } from "./cart-changes";
import styles from "./commerce.module.css";
import { shownCents } from "./money";
import { PageFrame, Section, Totals } from "./parts";
import { usePaymentPage } from "./use-payment-page";

/** P07b, before paying. */
export function CheckoutPage() {
  const t = useTranslations("checkout");
  return (
    <SignedInOnly title={t("title")} studentsOnly>
      {(viewer) => <Checkout key={viewer.id} viewer={viewer} />}
    </SignedInOnly>
  );
}

function Checkout({ viewer }: { viewer: Viewer }) {
  const t = useTranslations();
  const locale = useLocale();
  const path = withQuery("/cart", { locale });
  const { data: cart, failure: readFailure, reload, set } = useOwn(path, cartSchema);
  const { send, failure, setFailure, waitSeconds } = useRequest();
  const [changes, setChanges] = useState<CartChange[]>([]);
  const [isStillPaying, setIsStillPaying] = useState(false);
  const [isPaying, setIsPaying] = useState(false);

  /** Reads the cart again, and says what is not as the student last saw it. */
  const look = async (seen: Cart | null) => {
    const result = await callApi({ method: "GET", path, reply: cartSchema });
    if (!result.ok) return null;
    set(result.data);
    const found = seen ? cartChanges(seen, result.data) : [];
    setChanges(found);
    return { now: result.data, hasChanged: found.length > 0 };
  };
  const { isLeaving, open } = usePaymentPage(() => void look(cart));

  const pay = async (seen: Cart) => {
    if (isLeaving || isPaying) return;
    setIsPaying(true);
    await order(seen);
    setIsPaying(false);
  };
  const order = async (seen: Cart) => {
    setIsStillPaying(false);
    const result = await send({
      method: "POST",
      path: "/checkout",
      body: { quote: seen.quote, locale },
      reply: paymentPageSchema,
      isKeyed: true,
    });
    if (!result) return;
    if (result.ok) return open(result.data.url);
    const { code } = result.failure;
    if (code !== "CONFLICT" && code !== "PROVIDER_UNAVAILABLE" && code !== "FEATURE_UNAVAILABLE" && !mayHaveWorked(result.failure)) return;
    const looked = await look(seen);
    // A conflict that changed nothing is about the earlier order.
    if (code === "CONFLICT" && looked) {
      if (looked.hasChanged || looked.now.unpaidOrderId) setFailure(null);
      setIsStillPaying(!looked.hasChanged && looked.now.unpaidOrderId !== null);
    }
  };

  const cartPage = destinationPath(locale, "public", "cart");
  const isReady = cart !== null && cart.quote !== null && cart.checkout.isOpen;
  return (
    <PageFrame
      title={t("checkout.title")}
      intro={t("checkout.intro")}
      back={{ href: cartPage, label: t("checkout.backToCart") }}
      isWide
      isLoading={!cart && !readFailure}
      failure={readFailure}
      onRetry={() => void reload()}
    >
      <Changes changes={changes} />
      {/* What went wrong is known only once the cart is read again. */}
      <FormProblem failure={isPaying ? null : failure} waitSeconds={waitSeconds} />
      {cart?.unpaidOrderId && (
        <div role={isStillPaying ? "alert" : undefined} className={`${styles.box} ${styles.warning}`}>
          <p>{t(isStillPaying ? "checkout.stillPaying" : "cart.unpaid")}</p>
          <p>
            <Link href={linkedPagePath(locale, "checkoutOrder", { orderId: cart.unpaidOrderId })}>{t("checkout.openEarlier")}</Link>
          </p>
        </div>
      )}
      {cart && !isReady && (
        <StateMessage
          kind="empty"
          title={t("checkout.nothingTitle")}
          message={t(cart.checkout.isOpen ? "checkout.nothing" : "cart.closed")}
          actions={<Link href={cartPage}>{t("checkout.backToCart")}</Link>}
        />
      )}
      {cart && isReady && (
        <div className={styles.columns}>
          <div className={styles.stack}>
            <Section title={t("checkout.courses")}>
              <ul className={styles.list}>
                {cart.items.map((item) => (
                  <ReviewedCourse key={item.courseId} item={item} />
                ))}
              </ul>
            </Section>
            <Section title={t("checkout.accessFor")}>
              <p className={styles.name}>{viewer.displayName}</p>
              <p>{t("checkout.accessFrom")}</p>
              <p className={styles.note}>{t("checkout.parent")}</p>
            </Section>
          </div>
          <section aria-labelledby="total" className={`${styles.box} ${styles.summary}`}>
            <h2 id="total">{t("cart.summary")}</h2>
            {cart.coupon && (
              <p className={cart.coupon.problem ? styles.problem : styles.note}>
                {cart.coupon.problem
                  ? t(`cart.couponProblem.${cart.coupon.problem}`, { code: cart.coupon.code })
                  : t("cart.couponUsed", { code: cart.coupon.code })}
              </p>
            )}
            <Totals {...cart} />
            <SellerDetails label={t("buying.seller")} className={styles.note} />
            {cart.checkout.methods.length > 0 && (
              <div>
                <p className={styles.note}>{t("checkout.waysToPay")}</p>
                <p>{cart.checkout.methods.map((method) => t(`buying.method.${method}`)).join(" · ")}</p>
              </div>
            )}
            <p>
              <Link href={linkedPagePath(locale, "policy", { policy: "refunds" })} target="_blank">
                {t("checkout.refundTerms")}
              </Link>
            </p>
            <p className={styles.note}>
              {t("checkout.privacy")}{" "}
              <Link href={linkedPagePath(locale, "policy", { policy: "privacy" })} target="_blank">
                {t("checkout.privacyPolicy")}
              </Link>
            </p>
            <Button variant="primary" isBusy={isPaying || isLeaving} isDisabled={waitSeconds > 0} onPress={() => void pay(cart)}>
              {t("checkout.pay", { price: shownCents(locale, cart.totalCents) })}
            </Button>
            <p role="status" className={styles.note}>
              {isLeaving && t("checkout.leaving")}
            </p>
          </section>
        </div>
      )}
    </PageFrame>
  );
}

function ReviewedCourse({ item }: { item: Cart["items"][number] }) {
  const t = useTranslations();
  const locale = useLocale();
  const owned = item.parts.filter(({ isOwned }) => isOwned);
  return (
    <li className={styles.item}>
      <div className={styles.itemHead}>
        <span className={styles.name}>{item.title}</span>
        <span className={styles.amount}>{shownCents(locale, item.priceCents)}</span>
      </div>
      <p className={styles.note}>{t("cart.access", { days: item.accessDays })}</p>
      {item.parts.map((part) => {
        const batch = part.batches.find(({ id }) => id === part.chosenBatchId);
        if (!batch) return null;
        return (
          <p key={part.courseId}>
            {item.parts.length > 1 && `${part.title}: `}
            {batch.title} · {batch.timetable} · {t("orders.starts", { date: shownDay(locale, batch.startsAt) })}
          </p>
        );
      })}
      {owned.length > 0 && (
        <p className={styles.note}>{t("cart.owned", { titles: owned.map(({ title }) => title).join(locale === "en" ? ", " : "、") })}</p>
      )}
    </li>
  );
}

/** Nothing was paid, so the student first reads what is different. */
function Changes({ changes }: { changes: readonly CartChange[] }) {
  const t = useTranslations("checkout");
  const locale = useLocale();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (changes.length > 0) box.current?.focus();
  }, [changes]);
  const wording = (change: CartChange) => {
    switch (change.kind) {
      case "price":
        return t("change.price", { title: change.title, before: shownCents(locale, change.before), after: shownCents(locale, change.after) });
      case "total":
        return t("change.total", { before: shownCents(locale, change.before), after: shownCents(locale, change.after) });
      case "coupon":
      case "other":
        return t(`change.${change.kind}`);
      default:
        return t(`change.${change.kind}`, { title: change.title });
    }
  };
  return (
    <div role="alert">
      {changes.length > 0 && (
        <div ref={box} tabIndex={-1} className={`${styles.box} ${styles.warning}`}>
          <strong>{t("changedTitle")}</strong>
          <p>{t("changed")}</p>
          <ul className={styles.plain}>
            {changes.map((change, index) => (
              <li key={index}>{wording(change)}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
