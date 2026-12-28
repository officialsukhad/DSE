"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { casesOverviewResponseSchema, supportStaffResponseSchema, ticketPriorities, ticketQueues } from "../../contracts/support-desk";
import { shownMoment } from "../catalogue/format";
import styles from "../commerce/commerce.module.css";
import { StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { ticketLook } from "../commerce/tickets-page";
import { useAll } from "../publishing/use-all";

/** Every ticket by queue and priority. The server decides what is late, in opening hours. */
export function WorkList({ hrefOf }: { hrefOf: (ticketId: string) => string }) {
  const t = useTranslations("supportDesk");
  const all = useTranslations();
  const locale = useLocale();
  const staff = useAll("/support-staff", supportStaffResponseSchema);
  return (
    <StaffList
      path="/managed-cases"
      reply={casesOverviewResponseSchema}
      label={t("workList")}
      empty={t("noCases")}
      choices={[
        { key: "queue", label: t("queue"), options: ticketQueues.map((id) => ({ id, label: t(`queues.${id}`) })) },
        { key: "priority", label: t("priority"), options: ticketPriorities.map((id) => ({ id, label: t(`priorities.${id}`) })) },
        { key: "assigneeId", label: all("staffTickets.who"), options: (staff.items ?? []).map(({ personId, name }) => ({ id: personId, label: name })) },
        {
          key: "only",
          label: t("only"),
          options: (["isLate", "isEscalated"] as const).map((id) => ({ id, label: t(id) })),
          asks: (id) => ({ [id]: "true" }),
        },
      ]}
    >
      {({ ticketId, number, subject, state, queue, priority, answerBy, assignee, isLate, isEscalated }) => (
        <li key={ticketId} className={styles.item}>
          <Link href={hrefOf(ticketId)} className={styles.name}>
            {subject}
          </Link>
          <p className={styles.row}>
            <StateBadge look={ticketLook(state, true)}>{all(`tickets.state.${state}`)}</StateBadge>
            <StateBadge>{t(`queues.${queue}`)}</StateBadge>
            {priority !== "normal" && <StateBadge look={priority === "low" ? undefined : "wait"}>{t("priorityOf", { priority: t(`priorities.${priority}`) })}</StateBadge>}
            {isLate && <StateBadge look="wait">{t("isLate")}</StateBadge>}
            {isEscalated && <StateBadge>{t("isEscalated")}</StateBadge>}
          </p>
          <p className={styles.note}>
            {all("tickets.number", { number })} · {assignee ? all("staffTickets.takenBy", { name: assignee.name }) : all("staffTickets.notTaken")}
            {answerBy && ` · ${t("answerBy", { time: shownMoment(locale, answerBy) })}`}
          </p>
        </li>
      )}
    </StaffList>
  );
}
