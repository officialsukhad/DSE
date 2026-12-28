"use client";

import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { notificationsResponseSchema, type Notification } from "../../contracts/commerce";
import { destinationPath, linkedPagePath } from "../../contracts/routes";
import { useOwnPages } from "../account/use-own-pages";
import { shownDay, shownMoment } from "../catalogue/format";
import { withQuery } from "../catalogue/public-read";
import { Button } from "../controls/button";
import { FormProblem } from "../identity/form-problem";
import { useRequest } from "../identity/use-request";
import { useWorkspaceViewer } from "../shell/workspace-frame";
import styles from "./commerce.module.css";
import { ListOfPages, PageFrame, StateBadge } from "./parts";

export function NotificationsPage() {
  if (!useWorkspaceViewer()) return null;
  return <Notifications />;
}

function Notifications() {
  const t = useTranslations("notifications");
  const locale = useLocale();
  const pages = useOwnPages<Notification>(withQuery("/notifications", { locale }), notificationsResponseSchema);
  const { send, isPending, failure, waitSeconds } = useRequest();
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set());
  const isUnread = ({ id, isRead }: Notification) => !isRead && !readIds.has(id);
  const unread = pages.items.filter(isUnread).map(({ id }) => id);

  const markRead = async () => {
    // One request takes 100. More are sent after it.
    for (let sent = 0; sent < unread.length; sent += 100) {
      const ids = unread.slice(sent, sent + 100);
      const result = await send({ method: "POST", path: "/notifications/read", body: { ids }, isKeyed: true });
      if (!result?.ok) return;
      setReadIds((before) => new Set([...before, ...ids]));
    }
  };
  return (
    <PageFrame title={t("title")} intro={t("intro")}>
      <FormProblem failure={failure} waitSeconds={waitSeconds} />
      {pages.items.length > 0 && (
        <div>
          <Button variant="outline" isBusy={isPending} isDisabled={unread.length === 0 || waitSeconds > 0} onPress={() => void markRead()}>
            {t("markRead")}
          </Button>
        </div>
      )}
      <ListOfPages pages={pages} label={t("title")} empty={t("none")}>
        {(notification) => (
          <li key={notification.id} className={styles.item}>
            <p>
              <Notice notice={notification.notice} />
            </p>
            <p className={styles.row}>
              {isUnread(notification) && <StateBadge look="wait">{t("unread")}</StateBadge>}
              <span className={styles.note}>{shownMoment(locale, notification.at)}</span>
            </p>
          </li>
        )}
      </ListOfPages>
    </PageFrame>
  );
}

function Notice({ notice }: { notice: Notification["notice"] }) {
  const t = useTranslations("notifications.kind");
  const locale = useLocale();
  switch (notice.kind) {
    case "ticketReply":
      return (
        <Link href={linkedPagePath(locale, "ticket", { ticketId: notice.ticketId })}>{t(notice.kind, { number: notice.ticketNumber })}</Link>
      );
    case "enrolmentOpen":
      return (
        <Link href={linkedPagePath(locale, "courseDetails", { courseSlug: notice.slug })}>{t(notice.kind, { title: notice.title })}</Link>
      );
    case "documentUpdated":
      return <Link href={linkedPagePath(locale, "reader", { documentId: notice.documentId })}>{t(notice.kind, { title: notice.title })}</Link>;
    case "resultCorrected":
    case "resultReady":
      return <Link href={linkedPagePath(locale, "examResults", { attemptId: notice.attemptId })}>{t(notice.kind, { title: notice.title })}</Link>;
    case "doubtReply":
      return <Link href={linkedPagePath(locale, "doubt", { doubtId: notice.doubtId })}>{t(notice.kind, { title: notice.title })}</Link>;
    case "reportReady":
      return <Link href={linkedPagePath(locale, "report", { reportId: notice.reportId })}>{t(notice.kind, { title: notice.title })}</Link>;
    case "rewriteAsked":
      return <Link href={linkedPagePath(locale, "task", { taskId: notice.taskId })}>{t(notice.kind, { title: notice.title })}</Link>;
    case "planToday":
    case "planWeek":
      return <Link href={destinationPath(locale, "student", "studyPlanner")}>{t(notice.kind)}</Link>;
    case "certificateReady":
      return (
        <Link href={linkedPagePath(locale, "certificate", { certificateId: notice.certificateId })}>{t(notice.kind, { title: notice.title })}</Link>
      );
    case "threadReply":
      return <Link href={linkedPagePath(locale, "thread", { threadId: notice.threadId })}>{t(notice.kind, { title: notice.title })}</Link>;
    case "postDecided":
      return <Link href={linkedPagePath(locale, "communityDecisions")}>{t(notice.kind)}</Link>;
    case "announcement":
      return (
        <Link href={linkedPagePath(locale, "announcement", { announcementId: notice.announcementId })}>
          {t(notice.kind, { title: notice.title })}
        </Link>
      );
    case "policyChange":
      return (
        <Link href={linkedPagePath(locale, "policy", { policy: notice.policy })}>
          {t(notice.kind, { day: shownDay(locale, notice.startsOn) })}
        </Link>
      );
    case "dataRequestAnswered":
      return <Link href={linkedPagePath(locale, "accountData")}>{t(notice.kind)}</Link>;
    case "accessChanged":
      return <Link href={destinationPath(locale, "student", "myCourses")}>{t(`${notice.kind}.${notice.change}`, { title: notice.title })}</Link>;
    case "courseWaiting":
      return <Link href={destinationPath(locale, "student", "myCourses")}>{t(`${notice.kind}.${notice.from}`)}</Link>;
    case "giftAnswered":
      return <Link href={destinationPath(locale, "student", "purchases")}>{t(`${notice.kind}.${notice.answer}`, { title: notice.title })}</Link>;
    case "subscriptionEnded":
      return <Link href={destinationPath(locale, "student", "purchases")}>{t(`${notice.kind}.${notice.reason}`, { title: notice.title })}</Link>;
    case "feedbackAnswered":
      return <Link href={linkedPagePath(locale, "accountFeedback")}>{t(notice.kind)}</Link>;
    default:
      return (
        <Link href={linkedPagePath(locale, "purchase", { orderId: notice.orderId })}>{t(notice.kind, { number: notice.orderNumber })}</Link>
      );
  }
}
