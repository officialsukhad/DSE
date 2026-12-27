"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { achievementsResponseSchema, certificateSchema, certificatesResponseSchema, issueCertificateRequestSchema } from "../../contracts/certificates";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwn } from "../account/use-own";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { ListOfPages, PageFrame, Section, StateBadge } from "../commerce/parts";
import { ProgressBar } from "../learning/progress";
import { momentOf } from "../learning/time";
import { Action } from "../operations/action";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { useRouter } from "next/navigation";

/** P11b. Certificates that a student has or can get, and private milestones. */
export function CertificatesPage() {
  return useWorkspaceViewer() ? <Certificates /> : null;
}

function Certificates() {
  const t = useTranslations("certificates");
  const locale = useLocale();
  const router = useRouter();
  const pages = useOwnPages("/certificates", certificatesResponseSchema);
  const available = pages.first?.available ?? [];
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      {available.length > 0 && (
        <Section title={t("ready")}>
          <ul className={commerce.list}>
            {available.map(({ courseId, title }) => (
              <li key={courseId} className={commerce.item}>
                <strong>{title[locale]}</strong>
                <Action
                  id={`certificate ${courseId}`}
                  label={t("get")}
                  named={title[locale]}
                  schema={issueCertificateRequestSchema}
                  reply={certificateSchema}
                  call={() => ({ path: "/certificates", body: { courseId } })}
                  explain={({ code }) => (code === "ACTION_FORBIDDEN" ? t("notFinished") : undefined)}
                  onDone={({ id }) => router.push(linkedPagePath(locale, "certificate", { certificateId: id }))}
                  onOutdated={() => void pages.reload()}
                />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title={t("yours")}>
        <ListOfPages
          pages={pages}
          label={t("yours")}
          empty={
            <p>
              {t("none")} <Link href={destinationPath(locale, "student", "myCourses")}>{t("toCourses")}</Link>
            </p>
          }
        >
          {({ id, courseTitle, issuedOn, state }) => (
            <li key={id} className={commerce.item}>
              <Link href={linkedPagePath(locale, "certificate", { certificateId: id })} className={commerce.name}>
                {courseTitle[locale]}
              </Link>
              <p className={commerce.row}>
                <StateBadge look={state === "valid" ? "good" : undefined}>{t(`state.${state}`)}</StateBadge>
                <span className={commerce.note}>{t("issuedOn", { day: shownDay(locale, momentOf(issuedOn)) })}</span>
              </p>
            </li>
          )}
        </ListOfPages>
      </Section>
      <Achievements />
    </PageFrame>
  );
}

/** Never compared with other students. If they cannot be read, the certificates still show. */
function Achievements() {
  const t = useTranslations("certificates");
  const locale = useLocale();
  const { data, failure } = useOwn("/achievements", achievementsResponseSchema);
  if (!data) return failure ? <p className={commerce.note}>{t("achievementsFailed")}</p> : null;
  return (
    <Section title={t("achievements")}>
      <p className={commerce.note}>{t("achievementsHelp")}</p>
      <ul className={commerce.list}>
        {data.items.map(({ kind, reachedAt, done, needed }) => {
          const words = t("progress", { done: Math.min(done, needed), needed });
          return (
            <li key={kind} className={commerce.item}>
              <strong>{t(`achievement.${kind}`)}</strong>
              {reachedAt ? (
                <p>{t("reached", { day: shownDay(locale, reachedAt) })}</p>
              ) : (
                <>
                  <ProgressBar value={Math.min(done, needed)} max={needed} label={`${t(`achievement.${kind}`)}: ${words}`} />
                  <p className={commerce.note}>{words}</p>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
