"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { announcementSchema } from "../../contracts/campaigns";
import { linkedPagePath } from "../../contracts/routes";
import { OwnPage } from "../account/own-page";
import { useOwn } from "../account/use-own";
import { shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import commerce from "../commerce/commerce.module.css";
import { PageFrame } from "../commerce/parts";
import { targetPath } from "./target-path";

/** One announcement, for those it was sent to. */
export function AnnouncementPage({ announcementId }: { announcementId: string }) {
  const t = useTranslations("announcement");
  return <OwnPage title={t("title")}>{() => <OneAnnouncement key={announcementId} announcementId={announcementId} />}</OwnPage>;
}

function OneAnnouncement({ announcementId }: { announcementId: string }) {
  const t = useTranslations("announcement");
  const all = useTranslations();
  const locale = useLocale();
  const { data, failure, reload } = useOwn(withQuery(`/announcements/${encodeURIComponent(announcementId)}`, { locale }), announcementSchema);
  const href = data && targetPath(locale, data.target);
  return (
    <PageFrame
      title={data?.title ?? t("title")}
      intro={data && <p className={commerce.note}>{[data.courseTitle, t("from", { name: data.byName, time: shownMoment(locale, data.at) })].filter(Boolean).join(" · ")}</p>}
      back={{ href: linkedPagePath(locale, "account"), label: all("account.title") }}
      isLoading={!data && !failure}
      failure={failure}
      onRetry={() => void reload()}
    >
      {data && (
        <>
          <p className={commerce.words}>{data.words}</p>
          {href && data.target.kind !== "none" && (
            <p>
              <Link href={href} className={commerce.action}>
                {t(`open.${data.target.kind}`)}
              </Link>
            </p>
          )}
        </>
      )}
    </PageFrame>
  );
}
