"use client";

import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import Link from "next/link";
import { certificatesResponseSchema, type Certificate } from "../../contracts/certificates";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import type { Messages } from "../../i18n/messages";
import { locales, type Locale } from "../../i18n/locales";
import { shownDay } from "../catalogue/format";
import commerce from "../commerce/commerce.module.css";
import { PageFrame } from "../commerce/parts";
import { Button } from "../controls/button";
import { momentOf } from "../learning/time";
import { useAll } from "../publishing/use-all";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";
import styles from "./certificate.module.css";

/** The wording of the paper in both languages, because it shows both. */
export type CertificateWording = Record<Locale, Messages["certificates"]["paper"]>;

/** P11b. A certificate to print. It says that a course was finished, and nothing about a grade. */
export function CertificatePage({ certificateId, wording }: { certificateId: string; wording: CertificateWording }) {
  return useWorkspaceViewer() ? <OwnCertificate certificateId={certificateId} wording={wording} /> : null;
}

function OwnCertificate({ certificateId, wording }: { certificateId: string; wording: CertificateWording }) {
  const t = useTranslations("certificates");
  const all = useTranslations();
  const locale = useLocale();
  const { items, hasFailed, reload } = useAll("/certificates", certificatesResponseSchema);
  const certificate = items?.find(({ id }) => id === certificateId);
  return (
    <div className={styles.page}>
      <PageFrame title={t("one")} back={{ href: destinationPath(locale, "student", "certificates"), label: t("title") }} isLoading={!items && !hasFailed}>
        {hasFailed ? (
          <StateMessage
            kind="error"
            title={t("failed")}
            actions={
              <Button variant="outline" onPress={reload}>
                {all("action.tryAgain")}
              </Button>
            }
          />
        ) : !certificate ? (
          <StateMessage kind="unavailable" title={t("notFound")} />
        ) : certificate.state === "revoked" ? (
          <StateMessage kind="unavailable" title={t("revoked")} message={t("revokedHelp")} />
        ) : (
          <>
            <div className={`${commerce.row} ${styles.tools}`}>
              <Button variant="primary" onPress={() => window.print()}>
                {t("print")}
              </Button>
              <Link href={linkedPagePath(locale, "certificateCheck", { code: certificate.code })}>{t("openCheck")}</Link>
            </div>
            <Paper certificate={certificate} wording={wording} />
          </>
        )}
      </PageFrame>
    </div>
  );
}

function Paper({ certificate: { holderName, courseTitle, tutorName, completedOn, issuedOn, code }, wording }: { certificate: Certificate; wording: CertificateWording }) {
  const locale = useLocale();
  const both = (text: (locale: Locale) => string) => {
    const texts = locales.map((language) => [language, text(language)] as const);
    return texts
      .filter(([, words], index) => index === 0 || words !== texts[0]![1])
      .map(([language, words]) => (
        <span key={language} lang={language}>
          {words}
        </span>
      ));
  };
  const day = (value: string) => both((language) => shownDay(language, momentOf(value)));
  return (
    <article className={styles.paper}>
      <Image src="/logo.png" alt="DSE Celestial" width={165} height={96} loading="eager" />
      <h2>{both((language) => wording[language].title)}</h2>
      <p>{both((language) => wording[language].given)}</p>
      <p className={styles.name}>{holderName}</p>
      <p>{both((language) => wording[language].finished)}</p>
      <p className={styles.course}>{both((language) => courseTitle[language])}</p>
      <dl className={styles.facts}>
        <div>
          <dt>{both((language) => wording[language].tutor)}</dt>
          <dd>{tutorName}</dd>
        </div>
        <div>
          <dt>{both((language) => wording[language].completedOn)}</dt>
          <dd>{day(completedOn)}</dd>
        </div>
        <div>
          <dt>{both((language) => wording[language].issuedOn)}</dt>
          <dd>{day(issuedOn)}</dd>
        </div>
      </dl>
      <p className={styles.small}>{both((language) => wording[language].noGrade)}</p>
      <p className={styles.small}>
        {both((language) => wording[language].check)}
        <span className={styles.code}>{code}</span>
        <span>{`${window.location.origin}${linkedPagePath(locale, "certificateCheck", { code })}`}</span>
      </p>
    </article>
  );
}
