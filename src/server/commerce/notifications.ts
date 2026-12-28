import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { Notification, notificationsResponseSchema, ordersQuerySchema } from "../../contracts/commerce";
import type { Locale } from "../../i18n/locales";
import { asSignedIn } from "../database/signed-in";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";

type Notice = Notification["notice"];

/** Only the columns that belong to its kind have a value. The database checks that. */
type Row = { readonly id: string; readonly createdAt: Date; readonly readAt: Date | null } & (
  | Extract<Notice, { orderId: string }>
  | Extract<Notice, { ticketId: string }>
  | { readonly kind: "enrolmentOpen"; readonly slug: string; readonly title: Readonly<Record<Locale, string>> }
  | { readonly kind: "documentUpdated"; readonly documentId: string; readonly title: Readonly<Record<Locale, string>> }
  | { readonly kind: "resultCorrected"; readonly attemptId: string; readonly title: Readonly<Record<Locale, string>> }
  | { readonly kind: "planToday" | "planWeek"; readonly detail: { readonly day: string } }
  | { readonly kind: "threadReply"; readonly detail: { readonly threadId: string }; readonly title: Readonly<Record<Locale, string>> }
  | { readonly kind: "postDecided"; readonly detail: { readonly decisionId: string } }
  | { readonly kind: "announcement"; readonly detail: { readonly announcementId: string }; readonly title: Readonly<Record<Locale, string>> }
  | { readonly kind: "policyChange"; readonly detail: Omit<Extract<Notice, { kind: "policyChange" }>, "kind"> }
  | { readonly kind: "dataRequestAnswered"; readonly detail: { readonly requestId: string } }
  | { readonly kind: "feedbackAnswered"; readonly detail: { readonly feedbackId: string } }
  | { readonly kind: "accessChanged"; readonly detail: { readonly change: Extract<Notice, { kind: "accessChanged" }>["change"] }; readonly title: Readonly<Record<Locale, string>> }
  | { readonly kind: "courseWaiting"; readonly detail: Omit<Extract<Notice, { kind: "courseWaiting" }>, "kind"> }
  | { readonly kind: "giftAnswered"; readonly detail: Pick<Extract<Notice, { kind: "giftAnswered" }>, "answer">; readonly title: Readonly<Record<Locale, string>> }
  | { readonly kind: "subscriptionEnded"; readonly detail: Pick<Extract<Notice, { kind: "subscriptionEnded" }>, "reason">; readonly title: Readonly<Record<Locale, string>> }
  | { readonly kind: "certificateReady"; readonly detail: { readonly certificateId: string }; readonly title: Readonly<Record<Locale, string>> }
);

/** A person's own, newest first, with how many are unread in all. */
export function listNotifications(
  session: Session,
  { locale, cursor, limit }: z.infer<typeof ordersQuerySchema>,
): Promise<z.infer<typeof notificationsResponseSchema>> {
  const cursors = pageCursors("notifications");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    // Without a queue nobody else makes them.
    await sql`select app.remind_me()`.execute(transaction);
    const { rows } = await sql<Row>`
      select * from app.my_notifications
      where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc
      limit ${limit + 1}
    `.execute(transaction);
    const { rows: unread } = await sql<{ count: number }>`
      select count(*)::int as count from app.my_notifications where read_at is null
    `.execute(transaction);
    const page = cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), (row) => toNotification(row, locale));
    return { ...page, unreadCount: unread[0]!.count };
  });
}

const toNotification = (row: Row, locale: Locale): Notification => ({
  id: row.id,
  at: row.createdAt.toISOString(),
  isRead: row.readAt !== null,
  notice: toNotice(row, locale),
});

function toNotice(row: Row, locale: Locale): Notice {
  switch (row.kind) {
    case "ticketReply":
      return { kind: row.kind, ticketId: row.ticketId, ticketNumber: row.ticketNumber };
    case "enrolmentOpen":
      return { kind: row.kind, slug: row.slug, title: row.title[locale] };
    case "documentUpdated":
      return { kind: row.kind, documentId: row.documentId, title: row.title[locale] };
    case "resultCorrected":
      return { kind: row.kind, attemptId: row.attemptId, title: row.title[locale] };
    case "planToday":
    case "planWeek":
      return { kind: row.kind, day: row.detail.day };
    case "certificateReady":
      return { kind: row.kind, certificateId: row.detail.certificateId, title: row.title[locale] };
    case "threadReply":
      return { kind: row.kind, threadId: row.detail.threadId, title: row.title[locale] };
    case "postDecided":
      return { kind: row.kind, decisionId: row.detail.decisionId };
    case "announcement":
      return { kind: row.kind, announcementId: row.detail.announcementId, title: row.title[locale] };
    case "policyChange":
      return { kind: row.kind, policy: row.detail.policy, startsOn: row.detail.startsOn };
    case "dataRequestAnswered":
      return { kind: row.kind, requestId: row.detail.requestId };
    case "accessChanged":
      return { kind: row.kind, change: row.detail.change, title: row.title[locale] };
    case "courseWaiting":
      return { kind: row.kind, from: row.detail.from };
    case "giftAnswered":
      return { kind: row.kind, answer: row.detail.answer, title: row.title[locale] };
    case "subscriptionEnded":
      return { kind: row.kind, reason: row.detail.reason, title: row.title[locale] };
    case "feedbackAnswered":
      return { kind: row.kind, feedbackId: row.detail.feedbackId };
    default:
      return { kind: row.kind, orderId: row.orderId, orderNumber: row.orderNumber };
  }
}

/** Those that are not theirs are ignored, so the reply says nothing about them. */
export async function markRead(session: Session, ids: readonly string[]): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.read_notifications(${ids}::uuid[])`.execute(transaction));
}
