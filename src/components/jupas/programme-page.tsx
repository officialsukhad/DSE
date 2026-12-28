"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { programmeSchema, type Programme } from "../../contracts/jupas";
import { dseLevels } from "../../contracts/planner";
import { destinationPath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { shownList } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { Said, Section, StateBadge } from "../commerce/parts";
import { FormProblem } from "../identity/form-problem";
import { StudentFrame } from "../learning/student-frame";
import { OfficialSource } from "../planning/official-source";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { EarlierScores } from "./comparison";
import { DataNotice } from "./data-notice";
import { ChoiceButton } from "./jupas-page";
import { requirementWords, shownHundredths } from "./score";
import { useJupasPlan } from "./use-plan";

export function ProgrammePage({ code }: { code: string }) {
  return useWorkspaceViewer() && <OneProgramme key={code} code={code} />;
}

function OneProgramme({ code }: { code: string }) {
  const t = useTranslations("jupas");
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery(`/jupas/programmes/${encodeURIComponent(code)}`, { locale }), programmeSchema);
  const work = useJupasPlan();
  const [said, setSaid] = useState("");
  const list = destinationPath(locale, "student", "jupasPlanner");
  return (
    <StudentFrame
      title={data ? `${data.code} ${data.title}` : t("title")}
      back={{ href: list, label: t("title") }}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
      gone={{ title: t("programmeGone"), message: t("programmeGoneHelp"), href: list, label: t("title") }}
    >
      {data && (
        <>
          <p className={commerce.row}>
            <span>{data.institution}</span>
            <StateBadge>{t(`areas.${data.area}`)}</StateBadge>
          </p>
          <DataNotice data={data.data} />
          <OfficialSource source={data.source} />
          <Said>{said}</Said>
          <div role="alert">{work.isOutdated && <p>{t("changedElsewhere")}</p>}</div>
          <FormProblem failure={work.request.failure} waitSeconds={work.request.waitSeconds} />
          <ChoiceButton code={data.code} title={data.title} work={work} onSaid={setSaid} />
          <Requirements programme={data} />
          <Rule programme={data} />
          <Section title={t("earlierTitle")}>
            <EarlierScores scores={data.earlierScores} code={data.code} />
          </Section>
          <p className={commerce.box}>{t("noPromise")}</p>
        </>
      )}
    </StudentFrame>
  );
}

function Requirements({ programme: { requirements } }: { programme: Pick<Programme, "requirements"> }) {
  const t = useTranslations("jupas");
  const locale = useLocale();
  return (
    <Section title={t("requirements")}>
      {requirements.length === 0 ? (
        <p>{t("noRequirements")}</p>
      ) : (
        <>
          <p>{t("allNeeded")}</p>
          <ul className={commerce.plain}>
            {requirements.map((requirement, index) => (
              <li key={index}>{requirementWords(t, (names) => shownList(locale, names), requirement)}</li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

/** The rule in words, so that a student can count along. */
export function Rule({ programme: { scoreRule } }: { programme: Pick<Programme, "scoreRule"> }) {
  const t = useTranslations("jupas");
  const locale = useLocale();
  if (!scoreRule) {
    return (
      <Section title={t("rule")}>
        <p>{t("noRule")}</p>
      </Section>
    );
  }
  const { points, steps, weights, excluded } = scoreRule;
  const nameOf = (subject: (typeof excluded)[number]) => t(`subjects.${subject}`);
  const levels = dseLevels.filter((level) => points[level] !== undefined);
  return (
    <Section title={t("rule")}>
      <ol>
        {steps.map(({ count, subjects, weight }, index) => (
          <li key={index}>
            {subjects.length > 0 && count >= subjects.length
              ? t("stepOf", { subjects: shownList(locale, subjects.map(nameOf)), weight: shownHundredths(weight) })
              : t(subjects.length === 0 ? "stepAny" : "stepAmong", { count, subjects: shownList(locale, subjects.map(nameOf)), weight: shownHundredths(weight) })}
          </li>
        ))}
      </ol>
      <p>{t("pointsAre", { points: levels.map((level) => `${level} = ${shownHundredths(points[level]!)}`).join(" · ") })}</p>
      {Object.entries(weights).length > 0 && (
        <p>
          {t("weightsAre", {
            weights: Object.entries(weights)
              .map(([subject, weight]) => `${nameOf(subject as (typeof excluded)[number])} × ${shownHundredths(weight!)}`)
              .join(" · "),
          })}
        </p>
      )}
      {excluded.length > 0 && <p>{t("excluded", { subjects: shownList(locale, excluded.map(nameOf)) })}</p>}
    </Section>
  );
}
