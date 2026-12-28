"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { linkedPagePath } from "../../contracts/routes";
import styles from "../commerce/commerce.module.css";
import { PageFrame } from "../commerce/parts";
import { useWorkspaceViewer } from "../shell/workspace-frame";

/** For students and tutors. Each setting has its own page, and this one leads there. */
export function SettingsPage() {
  const t = useTranslations();
  const locale = useLocale();
  if (!useWorkspaceViewer()) return null;
  const pages = [
    { page: "account", title: t("account.title"), about: t("settings.account") },
    { page: "accountSecurity", title: t("account.securityTitle"), about: t("settings.security") },
    { page: "accountNotifications", title: t("settings.noticesTitle"), about: t("settings.notices") },
    { page: "accountFeedback", title: t("settings.feedbackTitle"), about: t("settings.feedback") },
    { page: "accountData", title: t("settings.dataTitle"), about: t("settings.data") },
  ] as const;
  return (
    <PageFrame title={t("settings.title")} intro={t("settings.intro")}>
      <ul aria-label={t("settings.title")} className={styles.list}>
        {pages.map(({ page, title, about }) => (
          <li key={page} className={styles.item}>
            <Link href={linkedPagePath(locale, page)} className={styles.name}>
              {title}
            </Link>
            <p>{about}</p>
          </li>
        ))}
        <li className={styles.item}>
          <strong>{t("settings.language")}</strong>
          <p>{t("settings.languageHelp")}</p>
        </li>
      </ul>
    </PageFrame>
  );
}
