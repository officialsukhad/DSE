"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { agreementRoles, agreeRequestSchema, goOnRequestSchema, launchSchema, pauseLaunchRequestSchema, saveScopeRequestSchema, type Launch } from "../../contracts/launch";
import { useOwn } from "../account/use-own";
import { shownDay, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Said, Section, StateBadge } from "../commerce/parts";
import { useCoursesOnSale } from "../learners/access-change";
import { momentOf } from "../learning/time";
import { Action } from "../operations/action";
import { wholeNumber } from "../operations/errors";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { LaunchChecks } from "./launch-checks";
import { LaunchIssues } from "./launch-issues";
import { PilotLearners } from "./pilot-learners";
import { Releases } from "./releases";

/** From the first test to everyone. Only people move the site on, and the server decides whether it may. */
export function LaunchPage() {
  return (
    <NeedsPermission anyOf={["setting.edit"]}>
      <Stages />
    </NeedsPermission>
  );
}

function Stages() {
  const t = useTranslations("launch");
  const { data, failure, reload, set } = useOwn("/launch", launchSchema);
  const [said, setSaid] = useState("");
  // What is in the way depends on the checks, the faults and the students below.
  const again = useCallback(() => void reload(), [reload]);
  const done = (next: Launch, words: string) => {
    set(next);
    setSaid(words);
  };
  return (
    <PageFrame title={t("title")} intro={t("intro")} isWide isLoading={!data && !failure} failure={data ? null : failure} onRetry={again}>
      {data && (
        <>
          <Said>{said}</Said>
          <Stage launch={data} onDone={done} reload={again} />
          <Scope launch={data} onDone={done} reload={again} />
          <Agreements launch={data} onDone={done} reload={again} />
          <LaunchChecks onSaved={again} />
          <PilotLearners maximum={data.scope?.maximumLearners ?? null} onChanged={again} />
          <LaunchIssues onSaved={again} />
          <Releases />
        </>
      )}
    </PageFrame>
  );
}

type PartProps = { launch: Launch; onDone: (next: Launch, words: string) => void; reload: () => void };

function Stage({ launch: { version, stage, isEnforced, isPaused, next, blockers, actions }, onDone, reload }: PartProps) {
  const t = useTranslations("launch");
  const reason = { name: "reason", label: t("reason"), help: t("reasonHelp"), max: 500 };
  return (
    <Section title={t("stage")}>
      <div className={commerce.itemHead}>
        <strong>{t(`stages.${stage}`)}</strong>
        {isPaused && <StateBadge look="wait">{t("paused")}</StateBadge>}
      </div>
      <p>{t(`stageHelp.${stage}`)}</p>
      {!isEnforced && <p className={`${commerce.box} ${commerce.warning}`}>{t("notEnforced")}</p>}
      {isPaused && <p className={`${commerce.box} ${commerce.warning}`}>{t("pausedHelp")}</p>}
      {next && blockers.length > 0 && (
        <>
          <p>{t("inTheWay", { stage: t(`stages.${next}`) })}</p>
          <ul aria-label={t("blockersName")}>
            {blockers.map((key) => (
              <li key={key}>{t(`blockers.${key}`)}</li>
            ))}
          </ul>
        </>
      )}
      <div className={commerce.row}>
        {next && actions.includes("goOn") && (
          <Action
            id="launch go on"
            label={t(`goOn.${next}`)}
            intro={t(`goOnHelp.${next}`)}
            fields={[reason]}
            isHeld
            variant="primary"
            schema={goOnRequestSchema}
            reply={launchSchema}
            call={(typed) => ({ path: "/launch/stage", body: { version, stage: next, reason: typed.reason } })}
            onDone={(launch) => onDone(launch, t("wentOn", { stage: t(`stages.${launch.stage}`) }))}
            onOutdated={reload}
            explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("cannotGoOn") : undefined)}
          />
        )}
        {(["pause", "resume"] as const).map(
          (action) =>
            actions.includes(action) && (
              <Action
                key={action}
                id={`launch ${action}`}
                label={t(action)}
                intro={t(`${action}Help`)}
                fields={[reason]}
                // Stopping has to be quick. Starting again is for someone who means it.
                isHeld={action === "resume"}
                schema={pauseLaunchRequestSchema}
                reply={launchSchema}
                call={(typed) => ({ path: "/launch/pause", body: { version, isPaused: action === "pause", reason: typed.reason } })}
                onDone={(launch) => onDone(launch, t(launch.isPaused ? "nowPaused" : "nowResumed"))}
                onOutdated={reload}
              />
            ),
        )}
      </div>
    </Section>
  );
}

function Scope({ launch: { version, scope, learners, actions }, onDone, reload }: PartProps) {
  const t = useTranslations("launch");
  const locale = useLocale();
  const courses = useCoursesOnSale().options ?? [];
  return (
    <Section title={t("scope")}>
      {scope ? (
        <>
          <p>
            <strong>{shownIn(locale, scope.course.title)}</strong> · {t("scopeDays", { from: shownDay(locale, momentOf(scope.from)), to: shownDay(locale, momentOf(scope.to)) })} · {t("scopeLearners", { count: learners, maximum: scope.maximumLearners })}
          </p>
          <p className={commerce.words}>{scope.purpose}</p>
        </>
      ) : (
        <p>{t("noScope")}</p>
      )}
      {actions.includes("editScope") && (
        <Action
          id="launch scope"
          label={t(scope ? "changeScope" : "addScope")}
          intro={t("scopeHelp")}
          fields={[
            { name: "courseId", label: t("course"), kind: "choice", options: courses },
            { name: "maximumLearners", label: t("maximumLearners"), kind: "number", max: 3 },
            { name: "from", label: t("from"), kind: "date" },
            { name: "to", label: t("to"), kind: "date" },
            { name: "purpose", label: t("purpose"), kind: "long", max: 1000 },
          ]}
          start={scope ? { courseId: scope.course.id, maximumLearners: String(scope.maximumLearners), from: scope.from, to: scope.to, purpose: scope.purpose } : {}}
          misfit={t("daysMisfit")}
          schema={saveScopeRequestSchema}
          reply={launchSchema}
          call={(typed) => ({ method: "PUT", path: "/launch/scope", body: { version, courseId: typed.courseId, maximumLearners: wholeNumber(typed.maximumLearners!), from: typed.from, to: typed.to, purpose: typed.purpose } })}
          onDone={(launch) => onDone(launch, t("scopeSaved"))}
          onOutdated={reload}
        />
      )}
    </Section>
  );
}

function Agreements({ launch: { version, next, agreements, actions }, onDone, reload }: PartProps) {
  const t = useTranslations("launch");
  const locale = useLocale();
  if (!next) return null;
  const open = agreementRoles.filter((role) => !agreements.some((one) => one.role === role));
  return (
    <Section title={t("agreements")}>
      <p>{t("agreementsIntro", { stage: t(`stages.${next}`) })}</p>
      <ul className={commerce.list}>
        {agreementRoles.map((role) => {
          const agreed = agreements.find((one) => one.role === role);
          return (
            <li key={role}>
              <strong>{t(`roles.${role}`)}</strong>: {agreed ? t("agreed", { name: agreed.name, time: shownMoment(locale, agreed.at) }) : t("notAgreed")}
            </li>
          );
        })}
      </ul>
      {actions.includes("agree") && open.length > 0 && (
        <Action
          id={`agree ${next}`}
          label={t("addAgreement")}
          fields={[
            { name: "role", label: t("role"), kind: "choice", options: open.map((id) => ({ id, label: t(`roles.${id}`) })) },
            { name: "name", label: t("name"), max: 100 },
            { name: "evidence", label: t("whereSaid"), help: t("whereSaidHelp"), kind: "long", max: 1000 },
          ]}
          schema={agreeRequestSchema}
          reply={launchSchema}
          call={({ role, name, evidence }) => ({ path: "/launch/agreements", body: { version, stage: next, role, name, evidence } })}
          onDone={(launch) => onDone(launch, t("agreementSaved"))}
          onOutdated={reload}
          explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("samePerson") : undefined)}
        />
      )}
    </Section>
  );
}
