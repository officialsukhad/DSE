"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { agreementRoles, launchChecks, releaseRecordSchema, type ReleaseRecord } from "../../contracts/launch";
import { destinationPath } from "../../contracts/routes";
import type { Drill } from "../../contracts/monitoring";
import { useOwn } from "../account/use-own";
import { shownDay, shownMoment } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Section } from "../commerce/parts";
import { Button } from "../controls/button";
import figures from "../figures/figures.module.css";
import { momentOf } from "../learning/time";
import { shownIn } from "../publishing/form-values";
import { NeedsPermission } from "../publishing/staff-frame";
import { CheckState } from "./launch-checks";
import { useMeasured } from "./measured";
import { ReleaseState, shortSha } from "./releases";

/** What was true when a version went live, to print or keep as a file. */
export function ReleaseRecordPage({ releaseId }: { releaseId: string }) {
  return (
    <NeedsPermission anyOf={["setting.edit"]}>
      <OneRecord releaseId={releaseId} />
    </NeedsPermission>
  );
}

function OneRecord({ releaseId }: { releaseId: string }) {
  const t = useTranslations("launch");
  const locale = useLocale();
  const { data, failure, reload } = useOwn(`/releases/${encodeURIComponent(releaseId)}`, releaseRecordSchema);
  const back = { href: destinationPath(locale, "admin", "launch"), label: t("title") };
  return (
    <PageFrame title={t("record")} intro={t("recordIntro")} back={back} isWide isLoading={!data && !failure} failure={failure} onRetry={() => void reload()}>
      {data && <Paper record={data} />}
    </PageFrame>
  );
}

function Paper({ record: { release, stage, scope, agreements, checks, openIssues, switches, migrations, previousSha, limits, restore, rollback } }: { record: ReleaseRecord }) {
  const t = useTranslations("launch");
  const health = useTranslations("siteHealth");
  const locale = useLocale();
  const measured = useMeasured();
  return (
    <>
      <div className={figures.noPrint}>
        <Button variant="outline" onPress={() => window.print()}>
          {t("print")}
        </Button>
      </div>
      <Section title={t("releaseName", { version: shortSha(release.sha) })}>
        <ReleaseState release={release} />
        <Facts
          facts={[
            [t("fullVersion"), release.sha],
            [t("deployment"), release.deploymentId],
            [t("before"), previousSha ?? t("noneBefore")],
            [t("stage"), t(`stages.${stage}`)],
            [t("scope"), scope ? `${shownIn(locale, scope.course.title)}, ${t("scopeDays", { from: shownDay(locale, momentOf(scope.from)), to: shownDay(locale, momentOf(scope.to)) })}, ${t("maximumOf", { count: scope.maximumLearners })}` : t("noScope")],
            ...agreementRoles.map((role): Fact => {
              const agreed = agreements.find((one) => one.role === role);
              return [t(`roles.${role}`), agreed ? t("agreed", { name: agreed.name, time: shownMoment(locale, agreed.at) }) : t("notAgreed")];
            }),
          ]}
        />
      </Section>
      <Section title={t("checks")}>
        <ul className={commerce.list}>
          {checks.map((check) => (
            <li key={check.key} className={commerce.item}>
              <CheckState check={check} />
              <p className={commerce.note}>{t(`checksOf.${launchChecks[check.key]}`)}</p>
            </li>
          ))}
        </ul>
      </Section>
      <Section title={t("openIssues")}>
        <Facts facts={(["blocking", "major", "minor"] as const).map((key): Fact => [t(`severities.${key}`), new Intl.NumberFormat(locale).format(openIssues[key])])} />
      </Section>
      <Section title={t("switches")}>
        <Facts facts={switches.map(({ key, isOn }): Fact => [t(`switch.${key}`), t(isOn ? "on" : "off")])} />
      </Section>
      <Section title={t("rehearsals")}>
        <Facts facts={([[health("drillKinds.restore"), restore], [health("drillKinds.rollback"), rollback]] as const).map(([name, drill]): Fact => [name, drill ? <Ran key={name} drill={drill} /> : health("noDrills")])} />
      </Section>
      <Section title={t("limits")}>
        <Facts facts={limits.map(({ key, limit }): Fact => [health(`measures.${key}`), measured(key, limit)])} />
      </Section>
      <Section title={t("migrations")}>
        {migrations.length === 0 ? (
          <p>{t("noMigrations")}</p>
        ) : (
          <ul className={commerce.plain}>
            {migrations.map((name) => (
              <li key={name} className={commerce.words}>
                {name}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}

function Ran({ drill: { ranOn, hasPassed, minutesToReturn, minutesOfLoss } }: { drill: Drill }) {
  const health = useTranslations("siteHealth");
  const locale = useLocale();
  return [shownDay(locale, momentOf(ranOn)), health(hasPassed ? "passed" : "failed"), minutesToReturn !== null && health("wasBack", { count: minutesToReturn }), minutesOfLoss !== null && health("wasLost", { count: minutesOfLoss })].filter(Boolean).join(", ");
}

type Fact = readonly [string, ReactNode];
const Facts = ({ facts }: { facts: readonly Fact[] }) => (
  <dl className={commerce.stack}>
    {facts.map(([name, value]) => (
      <div key={name}>
        <dt className={commerce.note}>{name}</dt>
        <dd className={commerce.words} style={{ margin: 0 }}>
          {value}
        </dd>
      </div>
    ))}
  </dl>
);
