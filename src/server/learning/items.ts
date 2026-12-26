import "server-only";
import { sql, type RawBuilder } from "kysely";
import type { z } from "zod";
import type { courseItemActionSchema, courseItemsQuerySchema, titleSchema } from "../../contracts/materials";
import { asSignedIn } from "../database/signed-in";
import { ApiError } from "../http/api-error";
import { pageCursors } from "../http/page-cursor";
import type { Session } from "../identity/session";
import type { PublishingTransaction } from "../publishing/as-staff";
import { once } from "../publishing/once";

/**
 * What documents, tests and tasks share: one draft, finished versions that never change, and one course. The database
 * decides whose they are, and what keeps a draft from being finished.
 */
export type ItemKind = "document" | "test" | "task";

export interface ItemRow<Content> {
  readonly id: string;
  readonly courseId: string;
  readonly version: number;
  readonly content: Content;
  readonly latest: number | null;
  readonly hasChanges: boolean;
  readonly archived: boolean;
  readonly updatedAt: Date | string;
}

export const itemStatus = <Content extends { title: z.infer<typeof titleSchema> }>(row: ItemRow<Content>) => ({
  id: row.id,
  courseId: row.courseId,
  version: row.version,
  title: row.content.title,
  latest: row.latest,
  hasChanges: row.hasChanges,
  archived: row.archived,
  updatedAt: new Date(row.updatedAt).toISOString(),
});

/** Another tutor's course is not found, also by a Super admin, who reviews it in another way. */
export async function requireOwnCourse(transaction: PublishingTransaction, courseId: string): Promise<void> {
  const { rows } = await sql`select from app.managed_courses where id = ${courseId} and is_owner`.execute(transaction);
  if (rows.length === 0) throw new ApiError("NOT_FOUND");
}

/** `extra` is what one kind needs besides the shared columns, from `items`. */
export async function findItem<Row extends ItemRow<unknown>>(
  transaction: PublishingTransaction,
  kind: ItemKind,
  id: string,
  extra: RawBuilder<unknown> = sql`null as extra`,
): Promise<Row> {
  const { rows } = await sql<Row>`select items.*, ${extra} from app.managed_items items where id = ${id} and kind = ${kind}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return rows[0];
}

/** Last changed first. */
export function listItems<Row extends ItemRow<unknown>, Item>(
  session: Session,
  kind: ItemKind,
  { courseId, archived, cursor, limit }: z.infer<typeof courseItemsQuerySchema>,
  toItem: (row: Row) => Item,
  extra: RawBuilder<unknown> = sql`null as extra`,
): Promise<{ items: Item[]; nextCursor: string | null }> {
  const cursors = pageCursors(kind, courseId, archived);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    await requireOwnCourse(transaction, courseId);
    const { rows } = await sql<Row>`
      select items.*, ${extra} from app.managed_items items
      where course_id = ${courseId} and kind = ${kind} and archived = ${archived}
        and ${after ? sql`(updated_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by updated_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ updatedAt, id }) => ({ value: new Date(updatedAt).getTime(), id }), toItem);
  });
}

export async function createItem(
  transaction: PublishingTransaction,
  { personId }: Session,
  { kind, courseId, content, key }: { readonly kind: ItemKind; readonly courseId: string; readonly content: object; readonly key: string },
): Promise<string> {
  return once(transaction, { personId, kind: `${kind}s.create`, key, body: [courseId, content] }, async () => {
    const { rows } = await sql<{ id: string }>`select app.create_item(${kind}, ${courseId}, ${JSON.stringify(content)}::jsonb) as id`.execute(transaction);
    return rows[0]!.id;
  });
}

export async function saveItem(
  transaction: PublishingTransaction,
  { kind, id, version, content, change = "" }: { readonly kind: ItemKind; readonly id: string; readonly version: number; readonly content: object; readonly change?: string },
): Promise<void> {
  await sql`select app.save_item(${kind}, ${id}, ${version}, ${JSON.stringify(content)}::jsonb, ${change})`.execute(transaction);
}

export async function actOnItem(
  transaction: PublishingTransaction,
  { personId }: Session,
  { kind, id, request, key }: { readonly kind: ItemKind; readonly id: string; readonly request: z.infer<typeof courseItemActionSchema>; readonly key: string },
): Promise<void> {
  await once(transaction, { personId, kind: `${kind}s.act`, key, body: [id, request] }, async () => {
    await sql`select app.act_on_item(${kind}, ${id}, ${request.action}, ${request.version})`.execute(transaction);
    return id;
  });
}
