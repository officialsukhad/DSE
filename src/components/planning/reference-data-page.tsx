"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createReleaseRequestSchema, examReleaseSchema, examReleasesResponseSchema } from "../../contracts/planner";
import { jupasReleaseSchema, jupasReleasesResponseSchema } from "../../contracts/jupas";
import { linkedPagePath } from "../../contracts/routes";
import type { Locale } from "../../i18n/locales";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, Section } from "../commerce/parts";
import { hongKongToday } from "../learning/time";
import { Action } from "../operations/action";
import { NeedsPermission } from "../publishing/staff-frame";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { ReleaseState } from "./release-parts";

export type ReferenceWorkspace = "admin" | "content";
export const examReleasePath = (locale: Locale, workspace: ReferenceWorkspace, releaseId: string) => linkedPagePath(locale, workspace === "admin" ? "adminExamRelease" : "examRelease", { releaseId });
const jupasReleasePath = (locale: Locale, workspace: ReferenceWorkspace, releaseId: string) => linkedPagePath(locale, workspace === "admin" ? "adminJupasRelease" : "jupasRelease", { releaseId });

/** Dates and rules that come from an official site. One person enters them, and another compares and publishes them. */
export function ReferenceDataPage({ workspace }: { workspace: ReferenceWorkspace }) {
  return (
    <NeedsPermission anyOf={["referenceData.edit", "referenceData.publish"]}>
      <ReferenceData workspace={workspace} />
    </NeedsPermission>
  );
}

function ReferenceData({ workspace }: { workspace: ReferenceWorkspace }) {
  const t = useTranslations("releases");
  const locale = useLocale();
  const router = useRouter();
  const canEdit = useWorkspaceViewer()?.permissions.includes("referenceData.edit");
  const j = useTranslations("jupasData");
  const thisYear = Number(hongKongToday().slice(0, 4));
  const years = Array.from({ length: 4 }, (_, index) => String(Math.max(2027, thisYear) + index)).map((id) => ({ id, label: id }));
  return (
    <PageFrame title={t("title")} intro={t("introPage")}>
      <Section title={t("examDates")}>
        {canEdit && (
          <Action
            id="new exam release"
            label={t("newExamDates")}
            intro={t("newHelp")}
            fields={[{ name: "year", label: t("year"), kind: "choice", options: years }]}
            schema={createReleaseRequestSchema}
            reply={examReleaseSchema}
            call={({ year }) => ({ path: "/managed-exam-dates", body: { year: Number(year) } })}
            onDone={({ id }) => router.push(examReleasePath(locale, workspace, id))}
          />
        )}
        <OwnList path="/managed-exam-dates" reply={examReleasesResponseSchema} label={t("examDates")} empty={t("none")}>
          {(release) => (
            <li key={release.id} className={commerce.item}>
              <Link href={examReleasePath(locale, workspace, release.id)} className={commerce.name}>
                {t("examDatesOf", { year: String(release.year), number: release.number })}
              </Link>
              <ReleaseState release={release} />
            </li>
          )}
        </OwnList>
      </Section>
      <Section title={j("title")}>
        {canEdit && (
          <Action
            id="new jupas release"
            label={j("newRelease")}
            intro={j("newHelp")}
            fields={[{ name: "year", label: t("year"), kind: "choice", options: years }]}
            schema={createReleaseRequestSchema}
            reply={jupasReleaseSchema}
            call={({ year }) => ({ path: "/managed-jupas", body: { year: Number(year) } })}
            onDone={({ id }) => router.push(jupasReleasePath(locale, workspace, id))}
          />
        )}
        <OwnList path="/managed-jupas" reply={jupasReleasesResponseSchema} label={j("title")} empty={t("none")}>
          {(release) => (
            <li key={release.id} className={commerce.item}>
              <Link href={jupasReleasePath(locale, workspace, release.id)} className={commerce.name}>
                {j("of", { year: String(release.year), number: release.number })}
              </Link>
              <p>{j("count", { count: release.programmes })}</p>
              <ReleaseState release={release} />
            </li>
          )}
        </OwnList>
      </Section>
    </PageFrame>
  );
}
