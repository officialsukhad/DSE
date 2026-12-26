"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { documentsResponseSchema } from "../../contracts/learning";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { OwnList, PageFrame, StateBadge } from "../commerce/parts";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import { StateMessage } from "../states/state-message";

/** P22. Every document in the courses that the student can open now. */
export function StudentDocumentsPage() {
  const t = useTranslations();
  const locale = useLocale();
  if (!useWorkspaceViewer()) return null;
  return (
    <PageFrame title={t("reader.toList")} intro={t("reader.listIntro")}>
      <OwnList
        path={withQuery("/documents", { locale })}
        reply={documentsResponseSchema}
        label={t("reader.toList")}
        empty={
          <StateMessage
            kind="empty"
            title={t("reader.none")}
            message={t("reader.noneHelp")}
            actions={<Link href={destinationPath(locale, "student", "myCourses")}>{t("myCourses.title")}</Link>}
          />
        }
      >
        {({ id, title, courseTitle, pages, language, update }) => (
          <li key={id} className={commerce.item}>
            <div className={commerce.itemHead}>
              <Link href={linkedPagePath(locale, "reader", { documentId: id })} className={commerce.name}>
                {title}
              </Link>
              {update && <StateBadge look="wait">{t("reader.newVersion")}</StateBadge>}
            </div>
            <p className={commerce.note}>
              {courseTitle} · {t("study.pages", { count: pages })} · {t(`study.language.${language}`)}
            </p>
            {update?.change && <p className={commerce.words}>{update.change}</p>}
          </li>
        )}
      </OwnList>
    </PageFrame>
  );
}
