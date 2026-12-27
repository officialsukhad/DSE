"use client";

import { useLocale, useTranslations } from "next-intl";
import { failedEmailSchema } from "../../contracts/commerce-staff";
import { emailDeliveriesResponseSchema } from "../../contracts/requests";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";

const states = ["waiting", "held", "sent", "failed", "notWanted"] as const;
const looks = { waiting: "wait", held: "wait", sent: "good", failed: "wait", notWanted: undefined } as const;

/** What became of the emails. It never says who one was for, or what was in it. */
export function EmailDeliveries() {
  const t = useTranslations("emailDeliveries");
  const all = useTranslations();
  const locale = useLocale();
  return (
    <>
      <p>{t("intro")}</p>
      <StaffList
        path="/email-deliveries"
        reply={emailDeliveriesResponseSchema}
        label={t("title")}
        empty={t("none")}
        choices={[{ key: "state", label: t("state"), options: states.map((id) => ({ id, label: t(`states.${id}`) })) }]}
      >
        {({ id, kind, state, createdAt, sentAt, attempts }) => {
          const known = failedEmailSchema.shape.kind.options.find((one) => one === kind);
          return (
            <li key={id} className={commerce.item}>
            <p className={commerce.row}>
              <strong>{known ? all(`failedEmails.kinds.${known}`) : kind}</strong>
              <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
            </p>
            <p className={commerce.note}>
              {t("written", { time: shownMoment(locale, createdAt) })} {sentAt && t("sentAt", { time: shownMoment(locale, sentAt) })} {t("attempts", { count: attempts })}
            </p>
          </li>
          );
        }}
      </StaffList>
    </>
  );
}
