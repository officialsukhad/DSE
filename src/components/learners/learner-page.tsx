"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { learnerActionRequestSchema, learnerNoteRequestSchema, learnerSchema, type Learner, type LearnerAccess } from "../../contracts/operations";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownDay, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { momentOf } from "../learning/time";
import { Action } from "../operations/action";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { AccessChange } from "./access-change";
import { LearnerRow } from "./learners-page";

type LearnerPageProps = { workspace: "admin" | "support"; learnerId: string };
const learnerPath = (id: string): `/${string}` => `/learners/${encodeURIComponent(id)}`;

/** One student: courses, notes of staff, and what may be done. No essays, answers, notes, chats or parent's contact. */
export function LearnerPage(props: LearnerPageProps) {
  return (
    <NeedsPermission anyOf={["learner.view"]}>
      <OneLearner key={props.learnerId} {...props} />
    </NeedsPermission>
  );
}

function OneLearner({ workspace, learnerId }: LearnerPageProps) {
  const t = useTranslations("learners");
  const locale = useLocale();
  const { data: learner, failure, reload } = useOwn(learnerPath(learnerId), learnerSchema);
  const again = () => void reload();
  return (
    <PageFrame
      title={learner ? (learner.name ?? t("noName")) : t("one")}
      back={{ href: destinationPath(locale, workspace, "students"), label: t("title") }}
      isLoading={!learner && !failure}
      failure={learner ? null : failure}
      onRetry={again}
    >
      {learner && (
        <>
          <Account learner={learner} reload={again} />
          <Section title={t("access")}>
            {learner.access.length === 0 ? (
              <p>{t("noAccess")}</p>
            ) : (
              <ul aria-label={t("access")} className={commerce.list}>
                {learner.access.map((access) => (
                  <AccessRow key={access.id} access={access} workspace={workspace} />
                ))}
              </ul>
            )}
          </Section>
          {learner.actions.includes("changeAccess") && (
            <Section title={t("changeAccess")}>
              <AccessChange id={learner.id} people={[{ id: learner.id, name: learner.name ?? learner.email }]} one={learner} onDone={again} />
            </Section>
          )}
          {learner.mayBeSameAs.length > 0 && (
            <Section title={t("same")}>
              <p>{t("sameHelp")}</p>
              <ul aria-label={t("same")} className={commerce.list}>
                {learner.mayBeSameAs.map((other) => (
                  <LearnerRow key={other.id} learner={other} workspace={workspace} />
                ))}
              </ul>
            </Section>
          )}
          <Notes learner={learner} reload={again} />
        </>
      )}
    </PageFrame>
  );
}

function Account({ learner, reload }: { learner: Learner; reload: () => void }) {
  const t = useTranslations("learners");
  const locale = useLocale();
  const [said, setSaid] = useState("");
  const { id, version, name, email, state, joinedOn, devices, openTickets, actions } = learner;
  return (
    <Section title={t("account")}>
      <Said>{said}</Said>
      <p className={commerce.row}>
        <StateBadge look={state === "active" ? "good" : "wait"}>{t(`states.${state}`)}</StateBadge>
        <span>{email}</span>
      </p>
      <p className={commerce.note}>{[t("joined", { day: shownDay(locale, momentOf(joinedOn)) }), t("devices", { count: devices }), t("tickets", { count: openTickets })].join(" · ")}</p>
      <div className={commerce.row}>
        {(["resetDevices", "block", "unblock"] as const)
          .filter((action) => actions.includes(action))
          .map((action) => (
            <Action
              key={action}
              id={`${action} ${id}`}
              label={t(`actions.${action}`)}
              intro={t(`actionHelp.${action}`)}
              fields={[{ name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 }]}
              isHeld={action === "block"}
              schema={learnerActionRequestSchema}
              call={({ reason }) => ({ path: `${learnerPath(id)}/actions`, body: { action, version, reason } })}
              onDone={() => {
                setSaid(t(`actionDone.${action}`, { name: name ?? t("noName") }));
                reload();
              }}
              onOutdated={reload}
            />
          ))}
      </div>
    </Section>
  );
}

export function AccessFacts({ access: { state, startsAt, endsAt, source, order, canChange }, workspace }: { access: LearnerAccess; workspace: "admin" | "support" }) {
  const t = useTranslations("learners");
  const locale = useLocale();
  return (
    <>
      <p className={commerce.row}>
        <StateBadge look={state === "active" ? "good" : undefined}>{t(`accessStates.${state}`)}</StateBadge>
        <span className={commerce.note}>{t("fromTo", { from: shownMoment(locale, startsAt), to: shownMoment(locale, endsAt) })}</span>
      </p>
      <p className={commerce.note}>
        {t(`sources.${source}`)}
        {order && <> · {workspace === "admin" ? <Link href={linkedPagePath(locale, "adminOrder", { orderId: order.id })}>{order.number}</Link> : order.number}</>}
      </p>
      {!canChange && <p className={commerce.note}>{t("refunded")}</p>}
    </>
  );
}

function AccessRow({ access, workspace }: { access: LearnerAccess; workspace: "admin" | "support" }) {
  const locale = useLocale();
  return (
    <li className={commerce.item}>
      <strong>{shownIn(locale, access.course.title)}</strong>
      <AccessFacts access={access} workspace={workspace} />
    </li>
  );
}

function Notes({ learner: { id, notes, actions }, reload }: { learner: Learner; reload: () => void }) {
  const t = useTranslations("learners");
  const locale = useLocale();
  const [said, setSaid] = useState("");
  return (
    <Section title={t("notes")}>
      <p className={commerce.note}>{t("notesHelp")}</p>
      <Said>{said}</Said>
      {notes.length === 0 ? (
        <p>{t("noNotes")}</p>
      ) : (
        <ul aria-label={t("notes")} className={commerce.list}>
          {notes.map((note) => (
            <li key={note.id} className={commerce.message} data-from="note">
              <p className={commerce.words}>{note.text}</p>
              <p className={commerce.note}>{t("noteBy", { name: note.byName, time: shownMoment(locale, note.at) })}</p>
            </li>
          ))}
        </ul>
      )}
      {actions.includes("addNote") && (
        <Action
          id={`note ${id}`}
          label={t("addNote")}
          fields={[{ name: "text", label: t("note"), help: t("noteHelp"), kind: "long", max: 1000 }]}
          schema={learnerNoteRequestSchema}
          call={({ text }) => ({ path: `${learnerPath(id)}/notes`, body: { text } })}
          onDone={() => {
            setSaid(t("noteAdded"));
            reload();
          }}
          onOutdated={reload}
        />
      )}
    </Section>
  );
}
