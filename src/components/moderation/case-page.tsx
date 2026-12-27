"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import {
  decisionKinds,
  moderationActionRequestSchema,
  moderationCaseSchema,
  reportReasons,
  revealAuthorRequestSchema,
  revealAuthorResponseSchema,
  type ModerationAction,
  type ModerationCase,
} from "../../contracts/community";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section } from "../commerce/parts";
import { EarlierTexts } from "../community/earlier-texts";
import { PostText } from "../community/post-text";
import { Select } from "../controls/select";
import { Action, type ActionField } from "../operations/action";
import { wholeNumber } from "../operations/errors";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { CaseKind } from "./moderation-page";

type Workspace = "admin" | "support";

/** One post to decide about, with what was written before it and what was decided earlier. */
export function CasePage({ workspace, caseId }: { workspace: Workspace; caseId: string }) {
  return (
    <NeedsPermission anyOf={["community.moderate"]}>
      <OneCase key={caseId} workspace={workspace} caseId={caseId} />
    </NeedsPermission>
  );
}

function OneCase({ workspace, caseId }: { workspace: Workspace; caseId: string }) {
  const t = useTranslations("moderation");
  const all = useTranslations("community");
  const locale = useLocale();
  const permissions = useWorkspaceViewer()?.permissions;
  const { data, failure, reload, set } = useOwn(`/moderation-cases/${encodeURIComponent(caseId)}`, moderationCaseSchema);
  const [said, setSaid] = useState("");
  const [wasOpened, setWasOpened] = useState(false);
  return (
    <PageFrame title={data ? data.threadTitle : t("title")} back={{ href: destinationPath(locale, workspace, "moderation"), label: t("title") }} isLoading={!data && !failure} failure={failure} onRetry={() => void reload()}>
      {data && (
        <>
          <p className={commerce.row}>
            <CaseKind item={data} />
            <span className={commerce.note}>{[shownIn(locale, data.boardTitle), t("since", { time: shownMoment(locale, data.createdAt) })].join(" · ")}</span>
          </p>
          <Said>{said}</Said>
          {data.reasons.includes("unsafe") && data.state === "open" && (
            <div className={commerce.warning}>
              <p>
                <strong>{t("dangerTitle")}</strong> {t("dangerHelp")}
              </p>
            </div>
          )}
          <Section title={t("post")}>
            {data.post.before.length > 0 && (
              <>
                <h3>{t("before")}</h3>
                <ul className={commerce.plain}>
                  {data.post.before.map(({ body, authorName }, index) => (
                    <li key={index}>
                      <strong>{authorName}</strong>
                      <PostText text={body} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            <h3>{t("wroteBy", { name: data.author.name })}</h3>
            <blockquote>
              <PostText text={data.post.body} />
            </blockquote>
            <p className={commerce.note}>
              {shownMoment(locale, data.post.at)} · {all(`state.${data.post.state}`)}
            </p>
            <details className={commerce.fold} onToggle={({ currentTarget }) => currentTarget.open && setWasOpened(true)}>
              <summary>{all("history")}</summary>
              {wasOpened && <EarlierTexts postId={data.post.id} />}
            </details>
            <p>
              {t(`person.${data.author.state}`)} {t("earlier", { count: data.author.earlierDecisions })}
            </p>
          </Section>
          {data.appeal !== null && (
            <Section title={t("appeal")}>
              <p className={commerce.note}>{t("appealHelp")}</p>
              <p className={commerce.words}>{data.appeal}</p>
            </Section>
          )}
          {data.notes.length > 0 && (
            <Section title={t("reportsTitle")}>
              <p className={commerce.note}>{t("reportsHelp")}</p>
              <ul className={commerce.list}>
                {data.notes.map(({ at, reason, note }, index) => (
                  <li key={index} className={commerce.item}>
                    <strong>{all(`reasons.${reason}`)}</strong>
                    {note && <p className={commerce.words}>{note}</p>}
                    <span className={commerce.note}>{shownMoment(locale, at)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Decide
            data={data}
            onDone={(next, action) => {
              set(next);
              setSaid(t(`done.${action}`));
            }}
            onOutdated={() => void reload()}
          />
          {permissions?.includes("learner.view") && workspace === "admin" && <WhoItIs caseId={caseId} />}
          <Section title={t("history")}>
            {data.history.length === 0 ? (
              <p>{t("noHistory")}</p>
            ) : (
              <ol className={commerce.plain}>
                {data.history.map(({ at, byName, action, reason, note }, index) => (
                  <li key={index}>
                    <strong>{t(`actions.${action}`)}</strong>
                    {reason && ` · ${all(`reasons.${reason}`)}`}
                    <p className={commerce.words}>{note}</p>
                    <span className={commerce.note}>{t("byAt", { name: byName, time: shownMoment(locale, at) })}</span>
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </>
      )}
    </PageFrame>
  );
}

type DecideProps = { data: ModerationCase; onDone: (next: ModerationCase, action: ModerationAction) => void; onOutdated: () => void };

/** The server names what may be decided. A moderator never sees their own post here with something to press. */
function Decide({ data: { id, version, actions, state, reasons, author }, onDone, onOutdated }: DecideProps) {
  const t = useTranslations("moderation");
  const all = useTranslations("community");
  const [chosen, setChosen] = useState<ModerationAction | null>(null);
  const action = chosen && actions.includes(chosen) ? chosen : null;
  if (actions.length === 0) {
    return (
      <Section title={t("decide")}>
        <p>{t(state === "open" ? "notYours" : "closed")}</p>
      </Section>
    );
  }
  const needsReason = action !== null && (decisionKinds as readonly string[]).includes(action);
  const isTimed = action === "limit" || action === "suspend";
  const fields: ActionField[] = [
    ...(needsReason ? [{ name: "reason", label: t("reason"), help: t("reasonHelp"), kind: "choice" as const, options: reportReasons.map((key) => ({ id: key, label: all(`reasons.${key}`) })) }] : []),
    ...(isTimed ? [{ name: "days", label: t("days"), help: t("daysHelp"), kind: "number" as const }] : []),
    { name: "note", label: t("note"), help: t("noteHelp"), kind: "long", max: 1000 },
  ];
  return (
    <Section title={t("decide")}>
      <p className={commerce.note}>{t("decideHelp")}</p>
      <Select label={t("whatToDo")} placeholder={t("choose")} options={actions.map((key) => ({ id: key, label: t(`actions.${key}`) }))} value={action} onChange={(key) => setChosen(key as ModerationAction)} />
      {action && (
        <Action
          key={action}
          id={`moderate ${id} ${action}`}
          label={t(`actions.${action}`)}
          intro={t(`means.${action}`, { name: author.name })}
          fields={fields}
          start={{ reason: reasons.length === 1 ? reasons[0]! : "" }}
          schema={moderationActionRequestSchema}
          reply={moderationCaseSchema}
          isHeld={action === "remove" || action === "suspend"}
          isOpenAtOnce
          onClose={() => setChosen(null)}
          call={(typed) => ({
            path: `/moderation-cases/${encodeURIComponent(id)}/actions`,
            body: { action, version, reason: needsReason ? typed.reason || null : null, note: typed.note, days: isTimed ? wholeNumber(typed.days ?? "") : null },
          })}
          onDone={(next) => {
            setChosen(null);
            onDone(next, action);
          }}
          onOutdated={onOutdated}
          explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("another") : undefined)}
        />
      )}
    </Section>
  );
}

/** For danger or the police only. What it finds is never kept: leaving the page forgets it. */
function WhoItIs({ caseId }: { caseId: string }) {
  const t = useTranslations("moderation");
  const locale = useLocale();
  const [found, setFound] = useState<{ learnerId: string; name: string | null } | null>(null);
  return (
    <Section title={t("whoTitle")}>
      <p>{t("whoHelp")}</p>
      {found ? (
        <p role="status">
          <Link href={linkedPagePath(locale, "adminLearner", { learnerId: found.learnerId })}>{t("whoFound", { name: found.name ?? t("noName") })}</Link>
        </p>
      ) : (
        <Action
          id={`who ${caseId}`}
          label={t("who")}
          intro={t("whoRecorded")}
          fields={[{ name: "reason", label: t("whoReason"), max: 500 }]}
          schema={revealAuthorRequestSchema}
          reply={revealAuthorResponseSchema}
          isHeld
          call={({ reason }) => ({ path: `/moderation-cases/${encodeURIComponent(caseId)}/author`, body: { reason } })}
          onDone={setFound}
        />
      )}
    </Section>
  );
}
