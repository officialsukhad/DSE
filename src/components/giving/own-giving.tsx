"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { cancelGiftRequestSchema, courseGroupsResponseSchema, giftsResponseSchema, type CourseGroup, type Gift } from "../../contracts/group-orders";
import { linkedPagePath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay, shownList } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { shownCents } from "../commerce/money";
import { ListOfPages, Said, Section, StateBadge } from "../commerce/parts";
import { momentOf } from "../learning/time";
import { useOffers } from "../offers/offers";
import { Action } from "../operations/action";
import { shownIn } from "../publishing/form-values";
import { StillArriving } from "../states/in-order";

const giftLooks = { awaitingPayment: "wait", waiting: "wait", accepted: "good", declined: undefined, expired: undefined, cancelled: undefined } as const;
export const groupLooks = { awaitingPayment: "wait", active: "good", ended: undefined, cancelled: undefined } as const;

/** What this person bought for others, or looks after for a school. It is nothing at all while these are off. */
export function OwnGiving() {
  const { gifts, groups, schoolLicences, isKnown, failure } = useOffers();
  if (!isKnown && !failure) return <StillArriving />;
  return (
    <>
      {gifts && <OwnGifts />}
      {(groups || schoolLicences) && <OwnGroups />}
    </>
  );
}

function OwnGifts() {
  const t = useTranslations("giving");
  const locale = useLocale();
  const pages = useOwnPages<Gift>("/gifts", giftsResponseSchema);
  const [said, setSaid] = useState("");
  return (
    <Section title={t("gifts")}>
      <Said>{said}</Said>
      <ListOfPages pages={pages} label={t("gifts")} empty={<p>{t("noGifts")}</p>}>
        {({ id, version, course, email, state, order, totalCents, acceptBy, canCancel }) => {
          const name = shownIn(locale, course.title);
          return (
            <li key={id} className={commerce.item}>
              <div className={commerce.itemHead}>
                <span className={commerce.name}>{name}</span>
                <span className={commerce.amount}>{shownCents(locale, totalCents)}</span>
              </div>
              <p className={commerce.row}>
                <StateBadge look={giftLooks[state]}>{t(`giftStates.${state}`)}</StateBadge>
                <span className={commerce.words}>{t("giftFor", { email })}</span>
                {state === "waiting" && <span className={commerce.note}>{t("until", { day: shownDay(locale, momentOf(acceptBy)) })}</span>}
              </p>
              {order && (
                <p>
                  <Link href={linkedPagePath(locale, "purchase", { orderId: order.id })}>{t("order", { number: order.number })}</Link>
                </p>
              )}
              {canCancel && (
                <Action
                  id={`cancel gift ${id}`}
                  label={t("cancelGift")}
                  named={`${name}, ${email}`}
                  intro={t("cancelGiftHelp")}
                  schema={cancelGiftRequestSchema}
                  call={() => ({ path: `/gifts/${encodeURIComponent(id)}/cancel`, body: { version } })}
                  onDone={() => {
                    setSaid(t("giftCancelled"));
                    void pages.reload();
                  }}
                  onOutdated={() => void pages.reload()}
                />
              )}
            </li>
          );
        }}
      </ListOfPages>
    </Section>
  );
}

function OwnGroups() {
  const t = useTranslations("giving");
  const locale = useLocale();
  const pages = useOwnPages<CourseGroup>("/course-groups", courseGroupsResponseSchema);
  return (
    <Section title={t("groups")}>
      <ListOfPages pages={pages} label={t("groups")} empty={<p>{t("noGroups")}</p>}>
        {({ id, name, courses, places, used, state }) => (
          <li key={id} className={commerce.item}>
            <div className={commerce.itemHead}>
              <Link href={linkedPagePath(locale, "courseGroup", { groupId: id })} className={commerce.name}>
                {name}
              </Link>
              <StateBadge look={groupLooks[state]}>{t(`groupStates.${state}`)}</StateBadge>
            </div>
            <p>{shownList(locale, courses.map(({ title }) => shownIn(locale, title)))}</p>
            <p className={commerce.note}>{t("used", { used, places })}</p>
          </li>
        )}
      </ListOfPages>
    </Section>
  );
}
