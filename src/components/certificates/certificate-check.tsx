"use client";

import { useLocale, useTranslations } from "next-intl";
import { certificateCheckSchema, certificateCodeSchema } from "../../contracts/certificates";
import { shownDay } from "../catalogue/format";
import { usePublicRead } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame, StateBadge } from "../commerce/parts";
import { momentOf } from "../learning/time";
import { StateMessage } from "../states/state-message";

/** P11b. Anyone who was given the code can see whether the certificate is real. */
export function CertificateCheck({ code: typed }: { code: string }) {
  const t = useTranslations("certificateCheck");
  const locale = useLocale();
  const code = typed.trim().toUpperCase();
  const isCode = certificateCodeSchema.safeParse(code).success;
  const { data, failure, isLoading, retry } = usePublicRead(isCode ? `/certificate-checks/${code}` : null, certificateCheckSchema);
  const isUnknown = !isCode || failure?.code === "NOT_FOUND";
  const day = (value: string) => shownDay(locale, momentOf(value));
  return (
    <PageFrame title={t("title")} intro={t("intro")} isLoading={isLoading} failure={isUnknown ? null : failure} onRetry={retry}>
      <p>{t("code", { code })}</p>
      {isUnknown && <StateMessage kind="unavailable" title={t("unknown")} message={t("unknownHelp")} />}
      {data?.state === "revoked" && (
        <div className={commerce.box}>
          <p>
            <StateBadge>{t("revoked")}</StateBadge>
          </p>
          <p>{t("revokedOn", { day: day(data.revokedOn) })}</p>
        </div>
      )}
      {data?.state === "valid" && (
        <div className={commerce.box}>
          <p>
            <StateBadge look="good">{t("valid")}</StateBadge>
          </p>
          <p>{t("says", { name: data.holderName, course: data.courseTitle[locale] })}</p>
          <p>{t("days", { completed: day(data.completedOn), issued: day(data.issuedOn) })}</p>
          <p className={commerce.note}>{t("noGrade")}</p>
        </div>
      )}
    </PageFrame>
  );
}
