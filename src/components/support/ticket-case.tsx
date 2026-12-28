"use client";

import { useLocale, useTranslations } from "next-intl";
import { coursesResponseSchema } from "../../contracts/catalogue";
import { supportStaffResponseSchema, ticketCaseActionRequestSchema, ticketPriorities, ticketQueues, type TicketCase } from "../../contracts/support-desk";
import type { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import styles from "../commerce/commerce.module.css";
import { Section, StateBadge } from "../commerce/parts";
import { Button } from "../controls/button";
import { Action, type ActionField } from "../operations/action";
import { useAll } from "../publishing/use-all";

type CasePanelProps = {
  own: ReturnType<typeof useOwn<TicketCase>>;
  /** The ticket and its case have one version, so both are read again. */
  onDone: (said: string) => void;
  onOutdated: () => void;
};

/** What only staff see beside the ticket: its queue, who has it, and what another team was asked. */
export function CasePanel({ own: { data, failure, reload }, onDone, onOutdated }: CasePanelProps) {
  const t = useTranslations("supportDesk");
  const all = useTranslations();
  const locale = useLocale();
  if (!data) {
    return (
      <Section title={t("case")}>
        {failure ? (
          <div role="alert" className={styles.row}>
            <p>{t("caseFailed")}</p>
            <Button variant="outline" onPress={() => void reload()}>
              {all("action.tryAgain")}
            </Button>
          </div>
        ) : (
          <p role="status" data-loading="">{all("a11y.loadingContent")}</p>
        )}
      </Section>
    );
  }
  const { ticketId, version, queue, priority, answerBy, escalation, feedback, canAssign, canEscalate } = data;
  const path = `/managed-tickets/${encodeURIComponent(ticketId)}/case/actions` as const;
  const common = { schema: ticketCaseActionRequestSchema, onOutdated };
  return (
    <>
      <Section title={t("case")}>
        <p className={styles.row}>
          <StateBadge>{t(`queues.${queue}`)}</StateBadge>
          <StateBadge look={priority === "urgent" || priority === "high" ? "wait" : undefined}>{t("priorityOf", { priority: t(`priorities.${priority}`) })}</StateBadge>
        </p>
        <p className={styles.note}>{answerBy ? t("answerBy", { time: shownMoment(locale, answerBy) }) : t("firstAnswered")}</p>
        {canAssign && (
          <>
            <Action
              {...common}
              key={`sort ${queue} ${priority}`}
              id={`sort ${ticketId}`}
              label={t("sort")}
              fields={[
                { name: "queue", label: t("queue"), kind: "choice", options: ticketQueues.map((id) => ({ id, label: t(`queues.${id}`) })) },
                { name: "priority", label: t("priority"), help: t("priorityHelp"), kind: "choice", options: ticketPriorities.map((id) => ({ id, label: t(`priorities.${id}`) })) },
              ]}
              start={{ queue, priority }}
              call={(typed) => ({ path, body: { action: "sort", version, queue: typed.queue, priority: typed.priority } })}
              onDone={() => onDone(t("sorted"))}
            />
            <Assign common={common} path={path} current={data} onDone={onDone} />
          </>
        )}
      </Section>
      <Section title={t("askTeam")}>
        {escalation ? (
          <div className={styles.item}>
            <p className={styles.row}>
              <strong>{t(`targets.${escalation.to}`)}</strong>
              <StateBadge look={escalation.state === "answered" ? "good" : "wait"}>{t(`escalationState.${escalation.state}`)}</StateBadge>
            </p>
            <p className={styles.words}>{escalation.question}</p>
            <span className={styles.note}>{shownMoment(locale, escalation.askedAt)}</span>
            {escalation.answer && (
              <>
                <strong>{t("theirAnswer")}</strong>
                <p className={styles.words}>{escalation.answer}</p>
                {escalation.answeredAt && <span className={styles.note}>{shownMoment(locale, escalation.answeredAt)}</span>}
              </>
            )}
            {escalation.state === "waiting" && (
              <Action {...common} id={`takeBack ${ticketId}`} label={t("takeBack")} call={() => ({ path, body: { action: "takeBack", version } })} onDone={() => onDone(t("takenBack"))} />
            )}
          </div>
        ) : (
          <p className={styles.note}>{t("notAsked")}</p>
        )}
        {canEscalate && <Escalate common={common} path={path} current={data} onDone={onDone} />}
      </Section>
      {feedback && (
        <Section title={t("feedback")}>
          <p>{t("starsGiven", { count: feedback.stars })}</p>
          {feedback.comment && <p className={styles.words}>{feedback.comment}</p>}
        </Section>
      )}
    </>
  );
}

type PartProps = {
  common: { schema: typeof ticketCaseActionRequestSchema; onOutdated: () => void };
  path: `/${string}`;
  current: TicketCase;
  onDone: (said: string) => void;
};

function Assign({ common, path, current: { ticketId, version, assignee }, onDone }: PartProps) {
  const t = useTranslations("supportDesk");
  const staff = useAll("/support-staff", supportStaffResponseSchema);
  const others = (staff.items ?? []).filter(({ personId }) => personId !== assignee?.personId);
  if (staff.hasFailed) return <p className={styles.note}>{t("staffFailed")}</p>;
  if (others.length === 0) return null;
  return (
    <Action
      {...common}
      id={`assign ${ticketId}`}
      label={t("assign")}
      {...(assignee && { intro: t("assignFrom", { name: assignee.name }) })}
      fields={[{ name: "personId", label: t("colleague"), kind: "choice", options: others.map(({ personId, name, openTickets }) => ({ id: personId, label: `${name} · ${t("openTickets", { count: openTickets })}` })) }]}
      call={({ personId }) => ({ path, body: { action: "assign", version, personId } })}
      onDone={() => onDone(t("assigned"))}
    />
  );
}

/** One button for each team, because each is told something else. */
function Escalate({ common, path, current: { ticketId, version }, onDone }: PartProps) {
  const t = useTranslations("supportDesk");
  const locale = useLocale();
  const courses = useAll(withQuery("/courses", { locale }), coursesResponseSchema);
  const question: ActionField = { name: "question", label: t("question"), help: t("questionHelp"), kind: "long", max: 2000 };
  const course: ActionField = { name: "courseId", label: t("course"), kind: "choice", options: (courses.items ?? []).map(({ id, title }) => ({ id, label: title })) };
  return (["finance", "tutor", "admin"] as const).map((to) => (
    <Action
      {...common}
      key={to}
      id={`escalate ${to} ${ticketId}`}
      label={t(`ask.${to}`)}
      intro={t(`told.${to}`)}
      fields={to === "tutor" ? [course, question] : [question]}
      call={(typed) => ({ path, body: { action: "escalate", version, to, courseId: typed.courseId || null, question: typed.question } })}
      onDone={() => onDone(t("asked"))}
    />
  ));
}
