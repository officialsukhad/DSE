"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { answerEscalationRequestSchema, escalationsResponseSchema } from "../../contracts/support-desk";
import { linkedPagePath } from "../../contracts/routes";
import { shownMoment } from "../catalogue/format";
import styles from "../commerce/commerce.module.css";
import { PageFrame, Said, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Action } from "../operations/action";
import { shownIn } from "../publishing/form-values";
import { useWorkspaceViewer } from "../shell/workspace-frame";

type EscalationsWorkspace = "finance" | "tutor" | "admin";

/** What Support asked this team. It holds the question only, never the ticket or the student. */
export function EscalationsPage({ workspace }: { workspace: EscalationsWorkspace }) {
  const t = useTranslations("escalations");
  const locale = useLocale();
  const viewer = useWorkspaceViewer();
  const [round, setRound] = useState(0);
  const [said, setSaid] = useState("");
  if (!viewer) return null;
  const again = () => setRound((count) => count + 1);
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      <Said>{said}</Said>
      <StaffList key={round} path="/escalations" reply={escalationsResponseSchema} label={t("title")} empty={t("none")} choices={[{ key: "state", label: t("state"), options: (["waiting", "answered"] as const).map((id) => ({ id, label: t(`states.${id}`) })) }]}>
        {({ id, version, state, question, answer, askedAt, order, course }) => (
          <li key={id} className={styles.item}>
            <p className={styles.row}>
              <StateBadge look={state === "answered" ? "good" : "wait"}>{t(`states.${state}`)}</StateBadge>
              <span className={styles.note}>{shownMoment(locale, askedAt)}</span>
            </p>
            {order && (
              <p>
                {workspace === "tutor" ? t("order", { number: order.number }) : <Link href={linkedPagePath(locale, workspace === "admin" ? "adminOrder" : "financeOrder", { orderId: order.id })}>{t("order", { number: order.number })}</Link>}
              </p>
            )}
            {course && <p>{t("course", { title: shownIn(locale, course.title) })}</p>}
            <p className={styles.words}>{question}</p>
            {answer && (
              <div className={styles.message} data-from="support">
                <strong>{t("answered")}</strong>
                <p className={styles.words}>{answer}</p>
              </div>
            )}
            {state === "waiting" && (
              <Action
                id={`escalation ${id}`}
                label={t("answer")}
                named={question.slice(0, 60)}
                intro={t("answerHelp")}
                fields={[{ name: "answer", label: t("yourAnswer"), kind: "long", max: 2000 }]}
                schema={answerEscalationRequestSchema}
                call={(typed) => ({ path: `/escalations/${encodeURIComponent(id)}/answer`, body: { version, answer: typed.answer } })}
                onDone={() => {
                  setSaid(t("sent"));
                  again();
                }}
                onOutdated={again}
              />
            )}
          </li>
        )}
      </StaffList>
    </PageFrame>
  );
}
