"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { coursesResponseSchema } from "../../contracts/catalogue";
import { paymentPageSchema } from "../../contracts/commerce";
import {
  cancelSubscriptionRequestSchema,
  referralSchema,
  startSubscriptionRequestSchema,
  subscriptionPlansResponseSchema,
  subscriptionSchema,
  subscriptionsResponseSchema,
  type Subscription,
  type SubscriptionPlan,
} from "../../contracts/finance";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay, shownList } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { ListOfPages, Said, Section, StateBadge } from "../commerce/parts";
import { usePaymentPage } from "../commerce/use-payment-page";
import { Button } from "../controls/button";
import { Checkbox } from "../controls/checkbox";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { Action } from "../operations/action";
import { shownIn } from "../publishing/form-values";
import { useAll } from "../publishing/use-all";
import { StillArriving } from "../states/in-order";
import { useOffers } from "./offers";

export const subscriptionLooks = { awaitingPayment: "wait", active: "good", paymentFailed: "wait", held: "wait", ending: undefined, ended: undefined } as const;

/** What a student has besides orders. It is nothing at all while both are off. */
export function OwnOffers() {
  const { subscriptions, referrals, isKnown, failure } = useOffers();
  if (!isKnown && !failure) return <StillArriving />;
  return (
    <>
      {subscriptions && <OwnSubscriptions />}
      {referrals && <OwnReferral />}
    </>
  );
}

function OwnSubscriptions() {
  const t = useTranslations("subscriptions");
  const pages = useOwnPages<Subscription>("/subscriptions", subscriptionsResponseSchema);
  const plans = useAll("/subscription-plans", subscriptionPlansResponseSchema);
  const [said, setSaid] = useState("");
  const again = () => void pages.reload();
  const has = (plan: SubscriptionPlan) => pages.items.some(({ plan: { id }, state }) => id === plan.id && state !== "ended");
  const open = pages.isLoaded ? (plans.items ?? []).filter((plan) => plan.isOpen && !has(plan)) : [];
  return (
    <>
      <Section title={t("own")}>
        <Said>{said}</Said>
        <ListOfPages pages={pages} label={t("own")} empty={t("noneOwn")}>
          {(subscription) => (
            <OneSubscription
              key={subscription.id}
              subscription={subscription}
              onCancelled={(words) => {
                setSaid(words);
                again();
              }}
              onOutdated={again}
            />
          )}
        </ListOfPages>
      </Section>
      {open.length > 0 && (
        <Section title={t("plans")}>
          <ul className={commerce.list} aria-label={t("plans")}>
            {open.map((plan) => (
              <Plan key={plan.id} plan={plan} onChanged={() => {
                plans.reload();
                again();
              }} />
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

type OneSubscriptionProps = { subscription: Subscription; onCancelled: (words: string) => void; onOutdated: () => void };

function OneSubscription({ subscription: { id, version, plan, priceCents, every, state, paidUntil, renewsAt, canCancel }, onCancelled, onOutdated }: OneSubscriptionProps) {
  const t = useTranslations("subscriptions");
  const locale = useLocale();
  const [openedAt] = useState(() => Date.now());
  const name = shownIn(locale, plan.title);
  const isOver = !!paidUntil && Date.parse(paidUntil) <= openedAt;
  // Only a pause of sales takes the day of renewal away before the paid time is over.
  const isPaused = (state === "active" || state === "paymentFailed") && !renewsAt && !isOver;
  const cancelIntro = () => {
    if (state === "held") return t("cancelHeld");
    if (!paidUntil) return t("cancelUnpaid");
    return isOver ? t("cancelOver") : t("cancelHelp", { day: shownDay(locale, paidUntil) });
  };
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <strong className={commerce.name}>{name}</strong>
        <span className={commerce.amount}>{t(`price.${every}`, { price: shownCents(locale, priceCents) })}</span>
      </div>
      <p className={commerce.row}>
        <StateBadge look={subscriptionLooks[state]}>{t(`states.${state}`)}</StateBadge>
        <span className={commerce.note}>{[paidUntil && t("paidUntil", { day: shownDay(locale, paidUntil) }), renewsAt && t("renewsAt", { day: shownDay(locale, renewsAt) })].filter(Boolean).join(" · ")}</span>
      </p>
      {state === "held" && <p>{t("heldHelp")}</p>}
      {isPaused && paidUntil && <p>{t("pausedHelp", { day: shownDay(locale, paidUntil) })}</p>}
      {canCancel && (
        <Action
          id={`cancel subscription ${id}`}
          label={t("cancel")}
          named={name}
          intro={cancelIntro()}
          schema={cancelSubscriptionRequestSchema}
          reply={subscriptionSchema}
          call={() => ({ path: `/subscriptions/${encodeURIComponent(id)}/cancel`, body: { version } })}
          onOutdated={onOutdated}
          onDone={(next) => onCancelled(next.paidUntil && next.state !== "ended" ? t("cancelled", { name, day: shownDay(locale, next.paidUntil) }) : t("cancelledNow", { name }))}
        />
      )}
    </li>
  );
}

function Plan({ plan, onChanged }: { plan: SubscriptionPlan; onChanged: () => void }) {
  const t = useTranslations("subscriptions");
  const locale = useLocale();
  const courses = useAll(withQuery("/courses", { locale }), coursesResponseSchema);
  const [agrees, setAgrees] = useState(false);
  const [isMissing, setIsMissing] = useState(false);
  const { send, failure, isPending, waitSeconds } = useRequest();
  const { isLeaving, open } = usePaymentPage(onChanged);
  const { id, version, title, description, priceCents, every, courseIds } = plan;
  const price = t(`price.${every}`, { price: shownCents(locale, priceCents) });
  const names = courseIds.flatMap((courseId) => courses.items?.find((one) => one.id === courseId)?.title ?? []);
  const start = async () => {
    setIsMissing(!agrees);
    if (!agrees || isLeaving) return;
    const body = startSubscriptionRequestSchema.parse({ planId: id, version, agreesToRenewal: true });
    const result = await send({ method: "POST", path: "/subscriptions", body, reply: paymentPageSchema, isKeyed: true });
    if (result?.ok) return open(result.data.url);
    // The price may have changed. It is read again before anyone agrees to it.
    if (result?.failure.code === "CONFLICT") {
      setAgrees(false);
      onChanged();
    }
  };
  return (
    <li className={commerce.item}>
      <div className={commerce.itemHead}>
        <strong className={commerce.name}>{shownIn(locale, title)}</strong>
        <span className={commerce.amount}>{price}</span>
      </div>
      <p>{shownIn(locale, description)}</p>
      <p className={commerce.note}>{names.length === courseIds.length ? t("courses", { names: shownList(locale, names) }) : t("courseCount", { count: courseIds.length })}</p>
      <p>{t(`renewal.${every}`, { price: shownCents(locale, priceCents) })}</p>
      <Checkbox label={t("agree")} isSelected={agrees} onChange={setAgrees} />
      {isMissing && !agrees && <p role="alert">{t("agreeFirst")}</p>}
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      <div>
        <Button variant="outline" isBusy={isPending || isLeaving} isDisabled={waitSeconds > 0} aria-label={`${t("start")}: ${shownIn(locale, title)}`} onPress={() => void start()}>
          {t("start")}
        </Button>
      </div>
    </li>
  );
}

/** The student's own code. It never says who used it, and nothing here can be paid out. */
function OwnReferral() {
  const t = useTranslations("referral");
  const all = useTranslations();
  const locale = useLocale();
  const { data, failure, reload } = useOwn("/referral", referralSchema);
  return (
    <Section title={t("title")}>
      {!data ? (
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
      ) : (
        <>
          <p>{t("help")}</p>
          <p>
            {t("code")} <strong translate="no">{data.code}</strong>
          </p>
          <p className={commerce.note}>{[t("used", { count: data.used }), data.waiting > 0 && t("waiting", { count: data.waiting })].filter(Boolean).join(" · ")}</p>
          {data.coupons.length > 0 && (
            <ul className={commerce.list} aria-label={t("coupons")}>
              {data.coupons.map(({ code, amountCents, endsAt, isUsed }) => (
                <li key={code} className={commerce.item}>
                  <p className={commerce.row}>
                    <strong translate="no">{code}</strong>
                    <span>{t("off", { amount: shownCents(locale, amountCents) })}</span>
                    <span className={commerce.note}>{isUsed ? t("isUsed") : t("until", { day: shownDay(locale, endsAt) })}</span>
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p className={commerce.note}>{t("noMoney")}</p>
        </>
      )}
    </Section>
  );
}
