"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import {
  dataRequestActionSchema,
  dataRequestKinds,
  dataRequestStates,
  managedDataRequestSchema,
  managedDataRequestsResponseSchema,
  retentionDecisionRequestSchema,
  retentionItemSchema,
  retentionResponseSchema,
  type ManagedDataRequest,
  type RetentionItem,
} from "../../contracts/requests";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { StaffList } from "../commerce/staff-list";
import { Tabs } from "../controls/tabs";
import { LearnerLink } from "../learners/learner-link";
import table from "../learning/table.module.css";
import { hongKongToday, momentOf } from "../learning/time";
import { Action, type ActionField } from "../operations/action";
import { daysBetween } from "../planning/days";
import { NeedsPermission } from "../publishing/staff-frame";

/** Requests about personal data, and the yearly list. */
export function StaffRequestsPage() {
  const t = useTranslations("dataDesk");
  return (
    <NeedsPermission anyOf={["dataRequest.manage"]}>
      <PageFrame title={t("title")} intro={t("intro")} isWide>
        <Tabs
          label={t("views")}
          items={[
            { id: "requests", label: t("requests"), content: <div className={commerce.stack}><Requests /></div> },
            { id: "yearly", label: t("yearly"), content: <div className={commerce.stack}><Yearly /></div> },
          ]}
        />
      </PageFrame>
    </NeedsPermission>
  );
}

const looks = { open: "wait", inWork: "wait", done: "good", refused: undefined, withdrawn: undefined } as const;

/** How long is left. Late is said in words, not only by a colour. */
function useDeadline() {
  const t = useTranslations("dataDesk");
  const locale = useLocale();
  return ({ state, answerBy }: ManagedDataRequest) => {
    if (state !== "open" && state !== "inWork") return null;
    const days = daysBetween(hongKongToday(), answerBy);
    return `${t("answerBy", { day: shownDay(locale, momentOf(answerBy)) })} ${days < 0 ? t("late", { days: -days }) : t("left", { days })}`;
  };
}

function Requests() {
  const t = useTranslations("dataDesk");
  const all = useTranslations("dataRequests");
  const locale = useLocale();
  const deadline = useDeadline();
  return (
    <StaffList
      path="/managed-data-requests"
      reply={managedDataRequestsResponseSchema}
      label={t("requests")}
      empty={t("none")}
      choices={[
        { key: "state", label: t("state"), options: dataRequestStates.map((id) => ({ id, label: all(`states.${id}`) })) },
        { key: "kind", label: t("kind"), options: dataRequestKinds.map((id) => ({ id, label: all(`kinds.${id}`) })) },
      ]}
    >
      {(request) => (
        <li key={request.id} className={commerce.item}>
          <p className={commerce.row}>
            <Link href={linkedPagePath(locale, "adminDataRequest", { requestId: request.id })} className={commerce.name}>
              {all(`kinds.${request.kind}`)} · {request.number}
            </Link>
            <StateBadge look={looks[request.state]}>{all(`states.${request.state}`)}</StateBadge>
          </p>
          <p>{request.person.name ?? request.person.email ?? t("noName")}</p>
          <p className={commerce.note}>{[deadline(request), request.assignee && t("takenBy", { name: request.assignee })].filter(Boolean).join(" ")}</p>
        </li>
      )}
    </StaffList>
  );
}

function Yearly() {
  const t = useTranslations("dataDesk");
  const [said, setSaid] = useState("");
  const [round, setRound] = useState(0);
  return (
    <>
      <p>{t("yearlyIntro")}</p>
      <Said>{said}</Said>
      <StaffList
        key={round}
        path="/retention"
        reply={retentionResponseSchema}
        label={t("yearly")}
        empty={t("yearlyNone")}
        choices={[{ key: "about", label: t("kind"), options: retentionItemSchema.shape.kind.options.map((id) => ({ id, label: t(`kept.${id}`) })), asks: (kind) => ({ kind }) }]}
      >
        {(item) => (
          <Kept
            key={item.id}
            item={item}
            onDone={(words) => {
              setSaid(words);
              setRound((count) => count + 1);
            }}
          />
        )}
      </StaffList>
    </>
  );
}

function Kept({ item: { id, kind, label, lastUsedOn, records }, onDone }: { item: RetentionItem; onDone: (words: string) => void }) {
  const t = useTranslations("dataDesk");
  const locale = useLocale();
  const reason: ActionField = { name: "reason", label: t("reason"), max: 500 };
  const shared = { fields: [reason], schema: retentionDecisionRequestSchema, named: label, onOutdated: () => onDone(t("usedSince", { label })) };
  const decide = (decision: "delete" | "keep") => (values: Record<string, string>) => ({ path: `/retention/${encodeURIComponent(id)}` as const, body: { decision, reason: values.reason ?? "" } });
  return (
    <li className={commerce.item}>
      <p>
        <strong>{label}</strong> · {t(`kept.${kind}`)}
      </p>
      <p className={commerce.note}>{t("lastUsed", { day: shownDay(locale, momentOf(lastUsedOn)), records })}</p>
      <div className={commerce.row}>
        <Action {...shared} id={`keep ${id}`} label={t("keepYear")} call={decide("keep")} onDone={() => onDone(t("keptNow", { label }))} />
        <Action {...shared} id={`delete ${id}`} label={t("deleteNow")} intro={t("deleteWarning", { records })} isHeld call={decide("delete")} onDone={() => onDone(t("deletedNow", { label }))} />
      </div>
    </li>
  );
}

export function StaffRequestPage({ requestId }: { requestId: string }) {
  return (
    <NeedsPermission anyOf={["dataRequest.manage"]}>
      <OneRequest key={requestId} requestId={requestId} />
    </NeedsPermission>
  );
}

function OneRequest({ requestId }: { requestId: string }) {
  const t = useTranslations("dataDesk");
  const all = useTranslations("dataRequests");
  const locale = useLocale();
  const path = `/managed-data-requests/${encodeURIComponent(requestId)}` as const;
  const { data, failure, reload, set } = useOwn(path, managedDataRequestSchema);
  const [said, setSaid] = useState("");
  const deadline = useDeadline();
  const back = { href: destinationPath(locale, "admin", "dataRequests"), label: t("title") };
  if (!data) return <PageFrame title={t("title")} back={back} isLoading={!failure} failure={failure} onRetry={() => void reload()} />;
  const { version, number, kind, state, message, createdAt, answer, person, assignee, groups, actions, copy, givesUpAccess = false, blockedBy = [] } = data;
  const answerField: ActionField = { name: "answer", label: t("answer"), help: t("answerHelp"), kind: "long" };
  const act = (action: ManagedDataRequest["actions"][number]) => (values: Record<string, string>) => ({
    path: `${path}/actions` as const,
    body: { action, version, answer: values.answer || null, confirm: values.confirm || null },
  });
  const shared = {
    // The number is compared on this page already, before anything is sent.
    schema: dataRequestActionSchema.superRefine(({ action, confirm }, context) => {
      if (action === "delete" && confirm !== number) context.addIssue({ code: "custom", path: ["confirm"], message: "other number" });
    }) as z.ZodType,
    reply: managedDataRequestSchema,
    onOutdated: () => void reload(),
  };
  const done = (words: string) => (next: ManagedDataRequest) => {
    set(next);
    setSaid(words);
  };
  const can = (action: ManagedDataRequest["actions"][number]) => actions.includes(action);
  return (
    <PageFrame title={`${all(`kinds.${kind}`)} · ${number}`} back={back}>
      <Said>{said}</Said>
      <p className={commerce.row}>
        <StateBadge look={looks[state]}>{all(`states.${state}`)}</StateBadge>
        <span>{deadline(data)}</span>
      </p>
      <Section title={t("person")}>
        <p>
          <LearnerLink student={{ id: person.id, name: person.name ?? t("noName") }} workspace="admin" /> {person.email && `· ${person.email}`}
        </p>
        <p className={commerce.note}>{all("askedAt", { time: shownMoment(locale, createdAt) })}</p>
        <p className={commerce.words}>{message}</p>
        {givesUpAccess && <p>{t("givesUp")}</p>}
        {assignee && <p className={commerce.note}>{t("takenBy", { name: assignee })}</p>}
      </Section>
      {blockedBy.length > 0 && (
        <Section title={t("blocked")}>
          <ul>
            {blockedBy.map((reason) => (
              <li key={reason}>{t(reason === "paidAccess" && givesUpAccess ? "endAccessFirst" : `blockers.${reason}`)}</li>
            ))}
          </ul>
        </Section>
      )}
      {groups.length > 0 && (
        <Section title={t("effects")}>
          <div className={table.scroll} tabIndex={0} role="group" aria-label={t("effects")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th scope="col">{t("group")}</th>
                  <th scope="col">{t("records")}</th>
                  <th scope="col">{t("outcome")}</th>
                </tr>
              </thead>
              <tbody>
                {groups.map(({ group, records, outcome, keptUntil }) => (
                  <tr key={group}>
                    <th scope="row">{all(`groups.${group}`)}</th>
                    <td>{records}</td>
                    <td>
                      {t(`outcomes.${outcome}`)} {keptUntil && t("until", { day: shownDay(locale, momentOf(keptUntil)) })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}
      {answer && (
        <Section title={all("answer")}>
          <p className={commerce.words}>{answer}</p>
        </Section>
      )}
      {copy && <p>{t("copyReady", { time: shownMoment(locale, copy.endsAt) })}</p>}
      {actions.length > 0 && (
        <Section title={t("next")}>
          {kind === "deletion" && <p>{t("readFirst")}</p>}
          {can("take") && <Action {...shared} id={`take ${number}`} label={t("take")} call={act("take")} onDone={done(t("taken"))} />}
          {can("makeCopy") && <Action {...shared} id={`make ${number}`} label={t("makeCopy")} intro={t("makeCopyHelp")} call={act("makeCopy")} onDone={done(t("copyStarted"))} />}
          {can("finish") && <Action {...shared} id={`finish ${number}`} label={t("finish")} fields={[answerField]} call={act("finish")} onDone={done(t("finished"))} />}
          {can("refuse") && <Action {...shared} id={`refuse ${number}`} label={t("refuse")} intro={kind === "deletion" ? t("refuseDeletion") : t("refuseHelp")} fields={[answerField]} call={act("refuse")} onDone={done(t("refused"))} />}
          {can("delete") && (
            <Action
              {...shared}
              id={`delete ${number}`}
              label={t("delete")}
              isHeld
              intro={t("deleteIntro")}
              fields={[{ name: "confirm", label: t("confirm", { number }), help: t("confirmHelp") }, answerField]}
              call={act("delete")}
              onDone={done(t("deleted"))}
              explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("cannotDelete") : undefined)}
            />
          )}
        </Section>
      )}
    </PageFrame>
  );
}
