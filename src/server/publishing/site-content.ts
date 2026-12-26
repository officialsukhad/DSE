import "server-only";
import { sql } from "kysely";
import type { z } from "zod";
import type { FieldError, pageQuerySchema } from "../../contracts/api";
import type { Permission } from "../../contracts/permissions";
import {
  contentKinds,
  contentReadySchemas,
  orderedKinds,
  pageKeys,
  type contentActionRequestSchema,
  type contentActions,
  type ContentDraft,
  type contentHistoryResponseSchema,
  type ContentItem,
  type ContentKind,
  type contentListSchema,
  type contentOrderRequestSchema,
  type contentQuerySchema,
  type ContentSummary,
  type PageKey,
} from "../../contracts/publishing";
import { afterReply } from "../http/after-reply";
import { ApiError } from "../http/api-error";
import { wakeJobs } from "../jobs/run";
import { pageCursors, type Position } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, holds, requireReady, type Session } from "../identity/session";
import { asStaff, missingFrom, nameOf, refuseMissing, statusOf, type PublishingTransaction, type SavedName, type StatusRow } from "./as-staff";
import { once } from "./once";

/**
 * Pages, articles, FAQs, tutor profiles, batches and reviews as staff see them. As for courses, the views and
 * functions in the database decide again who sees and does what, and record it.
 */

const permissions: Record<ContentKind, { readonly edit: Permission; readonly publish: Permission }> = {
  pages: { edit: "page.edit", publish: "page.publish" },
  tutors: { edit: "page.edit", publish: "page.publish" },
  articles: { edit: "article.edit", publish: "article.publish" },
  faqs: { edit: "faq.edit", publish: "faq.edit" },
  batches: { edit: "batch.manage", publish: "batch.manage" },
  reviews: { edit: "review.moderate", publish: "review.moderate" },
};

const isKind = (part: string): part is ContentKind => (contentKinds as readonly string[]).includes(part);

/** The person, if they may work on this kind of content. `alsoReads` is another permission that is enough to read. */
export async function requireContentAccess(
  request: Request,
  part: string,
  { to = "edit", alsoReads }: { readonly to?: "edit" | "publish"; readonly alsoReads?: Permission } = {},
): Promise<{ session: Session; kind: ContentKind }> {
  const session = await requireReady(request);
  if (!isKind(part)) {
    // Whoever works on no content at all learns nothing about which kinds there are.
    throw new ApiError(contentKinds.some((kind) => holds(session, permissions[kind].edit)) ? "NOT_FOUND" : "FORBIDDEN");
  }
  if (!holds(session, permissions[part][to]) && !(alsoReads && holds(session, alsoReads))) throw new ApiError("FORBIDDEN");
  return { session, kind: part };
}

type WorkingState = "draft" | "scheduled";
type Action = (typeof contentActions)[number];

const statusColumns = sql`
  id, version, archived, updated_at, working_number, working_state, publish_at, live_number, live_state, live_since, can_edit, actions
`;
interface ItemRow extends StatusRow<WorkingState> {
  readonly canEdit: boolean;
  readonly actions: Action[];
}

async function findItem<Kind extends ContentKind>(transaction: PublishingTransaction, kind: Kind, id: string): Promise<ContentItem<Kind>> {
  const { rows } = await sql<ItemRow & { slugFixed: boolean; content: ContentDraft<Kind> }>`
    select ${statusColumns}, slug_fixed, content from app.managed_content where id = ${id} and kind = ${kind}
  `.execute(transaction);
  const [row] = rows;
  if (!row) throw new ApiError("NOT_FOUND");
  const { slugFixed, content, canEdit, actions } = row;
  return { ...statusOf(row), slugFixed, content, canEdit, actions } as ContentItem<Kind>;
}

export const readContentItem = <Kind extends ContentKind>(session: Session, kind: Kind, id: string) =>
  asStaff(session, (transaction) => findItem(transaction, kind, id));

/** What an item is called in a list. A review has the same name in both languages. */
const titleOf = sql`
  coalesce(
    content -> 'title', content -> 'question', content -> 'name',
    jsonb_build_object('en', content -> 'displayName', 'zh-HK', content -> 'displayName')
  )
`;

const isOrdered = (kind: ContentKind) => (orderedKinds as readonly ContentKind[]).includes(kind);

/** The place of an item in its list, as a number that goes up. */
function placeIn(kind: ContentKind) {
  if (kind === "pages") return sql`array_position(${[...pageKeys]}::text[], slug)`;
  if (isOrdered(kind)) return sql`sort_order`;
  // A batch without a start yet goes last. The number is the largest time that a date in JavaScript can hold.
  if (kind === "batches") return sql`coalesce(extract(epoch from starts_at) * 1000, 8.64e15)::bigint`;
  return sql`-(extract(epoch from created_at) * 1000)::bigint`;
}

type ContentQuery = z.infer<typeof contentQuerySchema>;
type ContentList = z.infer<typeof contentListSchema>;

export function listContent(session: Session, kind: ContentKind, query: ContentQuery): Promise<ContentList> {
  if (!holds(session, permissions[kind].edit)) return listPublishedTutors(session, query);
  const { working, live, archived, cursor, limit } = query;
  const cursors = pageCursors("content", kind, working, live, archived);
  const after = cursors.read(cursor);
  return asStaff(session, async (transaction) => {
    const { rows } = await sql<ItemRow & Pick<ContentSummary, "title"> & { pageKey: PageKey | null; place: string | number }>`
      select * from (
        select ${statusColumns}, ${titleOf} as title, case when kind = 'pages' then slug end as page_key, ${placeIn(kind)} as place
        from app.managed_content
        where kind = ${kind} and archived = ${archived}
          and (${working ?? null}::text is null or working_state = ${working ?? null})
          and (${live ?? null}::text is null or live_state = ${live ?? null})
      ) items
      where ${isAfter(after)}
      order by place, id
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(
      rows,
      limit,
      ({ place, id }) => ({ value: Number(place), id }),
      ({ title, pageKey, canEdit, actions, ...row }) => ({ ...statusOf(row), title, pageKey, canEdit, actions }),
    );
  });
}

const isAfter = (after: Position | null) => (after ? sql`(place, id) > (${after.value}::bigint, ${after.id}::uuid)` : sql`true`);

/** For a tutor who fills the course form: the published profiles, with their published names, and nothing to do with them. */
function listPublishedTutors(session: Session, { working, live, archived, cursor, limit }: ContentQuery): Promise<ContentList> {
  const cursors = pageCursors("publishedTutors", working, live, archived);
  const after = cursors.read(cursor);
  const isEmpty = working !== undefined || live === "withdrawn" || archived;
  interface Row {
    readonly id: string;
    readonly version: number;
    readonly updatedAt: Date;
    readonly number: number;
    readonly publicFrom: Date;
    readonly title: ContentSummary["title"];
    readonly place: number;
  }
  return asStaff(session, async (transaction) => {
    const { rows } = await sql<Row>`
      select * from (
        select id, version, updated_at, number, public_from, content -> 'name' as title, sort_order as place
        from app.public_content where kind = 'tutors' and not ${isEmpty}
      ) items
      where ${isAfter(after)}
      order by place, id
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(
      rows,
      limit,
      ({ place, id }) => ({ value: place, id }),
      ({ id, version, updatedAt, number, publicFrom, title }) => ({
        id,
        version,
        working: null,
        live: { number, state: "published" as const, since: publicFrom.toISOString() },
        archived: false,
        updatedAt: updatedAt.toISOString(),
        title,
        pageKey: null,
        canEdit: false,
        actions: [],
      }),
    );
  });
}

export function createContent<Kind extends ContentKind>(
  session: Session,
  kind: Kind,
  content: ContentDraft<Kind>,
  key: string,
): Promise<ContentItem<Kind>> {
  return asStaff(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "content.create", key, body: [kind, content] }, async () => {
      const { rows } = await sql<{ id: string }>`
        select app.create_content(${kind}, ${JSON.stringify(content)}::jsonb) as id
      `.execute(transaction);
      return rows[0]!.id;
    });
    return findItem(transaction, kind, id);
  });
}

export function saveContentDraft<Kind extends ContentKind>(
  session: Session,
  kind: Kind,
  id: string,
  { version, content }: { readonly version: number; readonly content: ContentDraft<Kind> },
): Promise<ContentItem<Kind>> {
  return asStaff(session, async (transaction) => {
    await sql`
      select app.save_content_draft(${kind}, ${id}, ${version}, ${JSON.stringify(content)}::jsonb)
    `.execute(transaction);
    return findItem(transaction, kind, id);
  });
}

export async function actOnContent<Kind extends ContentKind>(
  session: Session,
  kind: Kind,
  id: string,
  request: z.infer<typeof contentActionRequestSchema>,
  key: string,
): Promise<ContentItem<Kind>> {
  const { action, version } = request;
  const publishAt = "publishAt" in request ? request.publishAt : null;
  const note = "note" in request ? request.note : null;
  const number = "number" in request ? request.number : null;
  const needed = action === "publish" || action === "withdraw" ? permissions[kind].publish : permissions[kind].edit;
  const item = await asStaff(session, async (transaction) => {
    await once(transaction, { personId: session.personId, kind: "content.act", key, body: [kind, id, request] }, async () => {
      if (!holds(session, needed)) throw new ApiError("ACTION_FORBIDDEN");
      if (action === "publish") await requireReadyContent(transaction, kind, id, version);
      await sql`
        select app.act_on_content(
          ${kind}, ${id}, ${action}, ${version}, ${publishAt}, ${note}, ${number}, ${hasProof(session)}, ${requestId()}
        )
      `.execute(transaction);
      return id;
    });
    return findItem(transaction, kind, id);
  });
  // A new batch, or the first refund terms, can open a course that people wait for.
  if (action === "publish" && (kind === "batches" || kind === "pages")) afterReply("jobs.failed", wakeJobs);
  return item;
}

/** As `requireReadyCourse`. */
async function requireReadyContent(transaction: PublishingTransaction, kind: ContentKind, id: string, version: number): Promise<void> {
  const { rows } = await sql<{ content: Record<string, unknown> }>`
    select content from app.managed_content
    where id = ${id} and kind = ${kind} and version = ${version} and 'publish' = any (actions)
  `.execute(transaction);
  if (!rows[0]) return;
  const { content } = rows[0];
  const missing = missingFrom(contentReadySchemas[kind], content);
  // The database compares the times of a batch, so they have to be there first.
  if (missing.length > 0) refuseMissing(missing);
  const found = await sql<{ problems: FieldError[] }>`
    select app.content_problems(${kind}, ${JSON.stringify(content)}::jsonb) as problems
  `.execute(transaction);
  refuseMissing(found.rows[0]!.problems);
}

/** Every version that was ever public, newest first. */
export function listContentHistory(
  session: Session,
  kind: ContentKind,
  id: string,
  { cursor, limit }: z.infer<typeof pageQuerySchema>,
): Promise<z.infer<typeof contentHistoryResponseSchema>> {
  const cursors = pageCursors("contentHistory", id);
  const after = cursors.read(cursor);
  interface Row {
    readonly number: number;
    readonly publicFrom: Date;
    readonly byName: SavedName;
    readonly title: ContentSummary["title"];
  }
  return asStaff(session, async (transaction) => {
    await findItem(transaction, kind, id);
    const { rows } = await sql<Row>`
      select number, public_from, by_name, ${titleOf} as title
      from app.managed_content_history
      where item_id = ${id} and (${after?.value ?? null}::bigint is null or number < ${after?.value ?? null}::bigint)
      order by number desc
      limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(
      rows,
      limit,
      ({ number }) => ({ value: number, id }),
      ({ number, publicFrom, byName, title }) => ({ number, publishedAt: publicFrom.toISOString(), byName: nameOf(byName), title }),
    );
  });
}

export async function orderContent(
  session: Session,
  kind: ContentKind,
  { from, to }: z.infer<typeof contentOrderRequestSchema>,
): Promise<void> {
  // The other kinds have an order of their own, such as a date.
  if (!isOrdered(kind)) throw new ApiError("NOT_FOUND");
  await asStaff(session, (transaction) =>
    sql`select app.order_content(${kind}, ${from}::uuid[], ${to}::uuid[], ${requestId()})`.execute(transaction),
  );
}
