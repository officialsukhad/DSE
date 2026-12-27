"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { statusSchema } from "../../contracts/operations";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { shownMoment } from "../catalogue/format";
import { usePublicRead } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, Section, StateBadge } from "../commerce/parts";
import { MaintenanceWords } from "./maintenance-notice";

const looks = { working: "good", slow: "wait", down: "wait", unknown: undefined } as const;

/** What works at the moment, for anyone. */
export function StatusPage() {
  const t = useTranslations("systemStatus");
  const locale = useLocale();
  const { data, failure, isLoading, retry } = usePublicRead("/status", statusSchema);
  return (
    <PageFrame title={t("title")} intro={t("intro")} isLoading={isLoading} failure={failure} onRetry={retry}>
      {data && (
        <>
          {data.maintenance.state !== "off" && (
            <Section title={t("repair")}>
              <MaintenanceWords maintenance={data.maintenance} />
            </Section>
          )}
          <Section title={t("parts")}>
            <ul aria-label={t("parts")} className={commerce.list}>
              {data.items.map(({ key, state }) => (
                <li key={key} className={commerce.item}>
                  <p className={commerce.row}>
                    <strong>{t(`keys.${key}`)}</strong>
                    <StateBadge look={looks[state]}>{t(`states.${state}`)}</StateBadge>
                  </p>
                  <p className={commerce.note}>{t(`keysHelp.${key}`)}</p>
                </li>
              ))}
            </ul>
            <p className={commerce.note}>{t("checkedAt", { time: shownMoment(locale, data.checkedAt) })}</p>
          </Section>
          <p className={commerce.row}>
            <span>{t("else")}</span>
            <Link href={linkedPagePath(locale, "help")}>{t("toHelp")}</Link>
            <Link href={destinationPath(locale, "public", "contact")}>{t("toContact")}</Link>
          </p>
        </>
      )}
    </PageFrame>
  );
}
