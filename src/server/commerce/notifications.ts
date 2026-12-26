import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { Notification, notificationsResponseSchema, ordersQuerySchema } from "../../contracts/commerce";
import { asSignedIn } from "../database/signed-in";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";

interface Row {
  readonly id: string;
  readonly createdAt: Date;
  readonly readAt: Date | null;
  readonly kind: "orderPaid" | "orderUnderReview" | "orderExpired" | "refundPaid" | "refundRefused";
  readonly orderId: string;
  readonly orderNumber: string;
}

/** A person's own, newest first, with how many are unread in all. */
export function listNotifications(
  session: Session,
  { cursor, limit }: z.infer<typeof ordersQuerySchema>,
): Promise<z.infer<typeof notificationsResponseSchema>> {
  const cursors = pageCursors("notifications");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from app.my_notifications
      where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc
      limit ${limit + 1}
    `.execute(transaction);
    const { rows: unread } = await sql<{ count: number }>`
      select count(*)::int as count from app.my_notifications where read_at is null
    `.execute(transaction);
    const page = cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toNotification);
    return { ...page, unreadCount: unread[0]!.count };
  });
}

const toNotification = ({ id, createdAt, readAt, ...notice }: Row): Notification => ({
  id,
  at: createdAt.toISOString(),
  isRead: readAt !== null,
  notice,
});

/** Those that are not theirs are ignored, so the reply says nothing about them. */
export async function markRead(session: Session, ids: readonly string[]): Promise<void> {
  await asSignedIn(session, (transaction) => sql`select app.read_notifications(${ids}::uuid[])`.execute(transaction));
}
