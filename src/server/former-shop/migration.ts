import "server-only";
import { createHash } from "node:crypto";
import { sql, type Transaction } from "kysely";
import type { z } from "zod";
import type { pageQuerySchema } from "../../contracts/api";
import {
  migrationReportColumns, type addBatchRequestSchema, type BatchState, type ComparisonProblem, type cutoffRequestSchema, type decideOrderRequestSchema, type explainComparisonRequestSchema, type matchProductRequestSchema, type Migration,
  type MigrationBatch, type migrationBatchesResponseSchema, type MigrationComparison, type MigrationOrder, type migrationOrdersQuerySchema, type migrationOrdersResponseSchema, type MigrationProduct, type migrationProductsQuerySchema,
  type migrationProductsResponseSchema, type OrderOutcome, type Reversal,
} from "../../contracts/migration";
import { asSignedIn } from "../database/signed-in";
import type { PersonTables } from "../database/tables";
import { openFile, readFile } from "../files/files";
import { ApiError } from "../http/api-error";
import { afterReply } from "../http/after-reply";
import { pageCursors } from "../http/page-cursor";
import { requestId } from "../http/request-id";
import { hasProof, type Session } from "../identity/session";
import { wakeJobs } from "../jobs/run";
import { queue } from "../jobs/queue";
import { log } from "../log";
import { toCsv } from "../operations/exports";
import { once } from "../publishing/once";
import { formerShop, formerStore, invitationDays, isRehearsal } from "./connection";
import { ShopProblem, tryConnection } from "./shopify";

/** What a Super admin does to move the orders of the former shop. The rules are in the database, in `former_shop.sql`. */

type Database = Transaction<PersonTables>;

/** Whether the key still works is asked again after this long. */
const triedMinutes = 10;

const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;
const iso = (time: Date | null) => time?.toISOString() ?? null;

// ---- Overview ----

interface OverviewRow {
  readonly version: number;
  readonly cutoffAt: Date | null;
  readonly connection: "limited" | "ready" | "failing" | null;
  readonly triedAt: Date | null;
  readonly waiting: number;
  readonly matched: number;
  readonly ignored: number;
}

const findShop = (session: Session, store: string): Promise<OverviewRow | null> =>
  asSignedIn(session, async (transaction) => (await sql<OverviewRow>`select * from app.show_former_shop(${store})`.execute(transaction)).rows[0] ?? null);

/** What the key can do, tried again when the last answer is old. `off` without one. */
async function connectionOf(session: Session, known: OverviewRow | null): Promise<Migration["connection"]> {
  const settings = formerShop();
  if (!settings) return "off";
  if (known?.connection && known.triedAt && Date.now() - known.triedAt.getTime() < triedMinutes * 60_000) return known.connection;
  const state = await tryConnection(settings).catch((error: unknown) => {
    if (!(error instanceof ShopProblem)) throw error;
    log("warn", "formerShop.notReached", { reason: error.problem }, error);
    return "failing" as const;
  });
  await asSignedIn(session, (transaction) => sql`select app.save_former_connection(${settings.store}, ${state})`.execute(transaction));
  return state;
}

export async function readOverview(session: Session): Promise<Migration> {
  const store = formerStore();
  const known = store ? await findShop(session, store) : null;
  return {
    version: known?.version ?? 1,
    store,
    connection: await connectionOf(session, known),
    isRehearsal: isRehearsal(),
    cutoffAt: iso(known?.cutoffAt ?? null),
    products: { waiting: known?.waiting ?? 0, matched: known?.matched ?? 0, ignored: known?.ignored ?? 0 },
    invitationDays,
  };
}

function storeNow(): string {
  const store = formerStore();
  if (!store) throw new ApiError("FEATURE_UNAVAILABLE");
  return store;
}

export async function setCutoff(session: Session, { version, cutoffAt, reason }: z.infer<typeof cutoffRequestSchema>): Promise<Migration> {
  const store = storeNow();
  await asSignedIn(session, (transaction) => sql`select app.set_former_cutoff(${store}, ${version}, ${new Date(cutoffAt)}, ${reason}, ${hasProof(session)}, ${requestId()})`.execute(transaction));
  return readOverview(session);
}

// ---- Products ----

type ProductRow = Pick<MigrationProduct, "id" | "version" | "productId" | "variantId" | "sku" | "title" | "variant" | "orders" | "state" | "decidedBy" | "canChange"> & {
  readonly courseId: string | null;
  readonly courseTitle: NonNullable<MigrationProduct["course"]>["title"] | null;
  readonly accessStart: "orderPaid" | "opened" | null;
  readonly accessDays: number | null;
  readonly createdAt: Date;
};
const toProduct = ({ id, version, productId, variantId, sku, title, variant, orders, state, courseId, courseTitle, accessStart, accessDays, decidedBy, canChange }: ProductRow): MigrationProduct => ({
  id, version, productId, variantId, sku, title, variant, orders, state,
  course: courseId === null ? null : { id: courseId, title: courseTitle! },
  access: accessStart === null ? null : { start: accessStart, days: accessDays! },
  decidedBy,
  canChange,
});

/** Newest first. */
export async function listProducts(session: Session, { cursor, limit, state, q }: z.infer<typeof migrationProductsQuerySchema>): Promise<z.infer<typeof migrationProductsResponseSchema>> {
  const store = formerStore();
  const cursors = pageCursors("migrationProducts", store, state, q);
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<ProductRow>`
      select * from app.managed_former_products
      where store = ${store} and ${state ? sql`state = ${state}` : sql`true`}
        and ${q ? sql`(title ilike ${likePattern(q)} or sku ilike ${likePattern(q)} or variant ilike ${likePattern(q)})` : sql`true`}
        and ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toProduct);
  });
}

export const matchProduct = (session: Session, id: string, body: z.infer<typeof matchProductRequestSchema>): Promise<MigrationProduct> =>
  asSignedIn(session, async (transaction) => {
    const [course, start, days, reason] = body.state === "matched" ? [body.courseId, body.access.start, body.access.days, null] : [null, null, null, body.reason];
    await sql`select app.match_former_product(${id}, ${body.version}, ${body.state}, ${course}, ${start}, ${days}, ${reason}, ${requestId()})`.execute(transaction);
    const { rows } = await sql<ProductRow>`select * from app.managed_former_products where id = ${id}`.execute(transaction);
    return toProduct(rows[0]!);
  });

// ---- Batches ----

interface BatchRow extends Omit<MigrationBatch["found"], "orders"> {
  readonly id: string;
  readonly version: number;
  readonly reference: string;
  readonly source: MigrationBatch["source"];
  readonly fileName: string | null;
  readonly hash: string | null;
  readonly state: BatchState;
  readonly orders: number;
  readonly counts: Partial<Record<OrderOutcome, number>>;
  readonly totals: MigrationBatch["totals"];
  readonly createdAt: Date;
  readonly createdBy: string | null;
  readonly importedAt: Date | null;
  readonly openedAt: Date | null;
  readonly hasCutoff: boolean;
}

const noCounts: Record<OrderOutcome, number> = { ready: 0, needsDecision: 0, duplicate: 0, leftOut: 0, rejected: 0, imported: 0, failed: 0, reversed: 0, kept: 0 };

function toBatch({ rows, orders, buyers, products, refunds, withoutEmail, withNote, hasCutoff, counts: found, createdAt, importedAt, openedAt, id, version, reference, source, fileName, hash, state, totals, createdBy }: BatchRow): MigrationBatch {
  const counts = { ...noCounts, ...found };
  const isBack = state === "reversing" || state === "reversed";
  const done = isBack ? counts.reversed + counts.kept : counts.imported + counts.failed;
  return {
    id, version, reference, source, fileName, hash, state,
    found: { rows, orders, buyers, products, refunds, withoutEmail, withNote },
    counts,
    totals,
    progress: { done, total: done + (isBack ? counts.imported : counts.ready) },
    createdAt: createdAt.toISOString(),
    createdBy,
    importedAt: iso(importedAt),
    openedAt: iso(openedAt),
    actions: actionsOf(state, counts, hasCutoff),
  };
}

function actionsOf(state: BatchState, { ready, failed }: Record<OrderOutcome, number>, hasCutoff: boolean): MigrationBatch["actions"] {
  switch (state) {
    case "checked":
      return ["recheck", ...(hasCutoff && ready > 0 ? ["import" as const] : [])];
    case "outdated":
      return ["recheck"];
    case "importing":
      return ["pause"];
    case "paused":
      return ["resume", "reverse"];
    case "imported":
      return [...(failed > 0 ? ["resume" as const] : []), "open", "reverse"];
    case "opened":
      return ["reverse"];
    default:
      return [];
  }
}

async function findBatch(transaction: Database, id: string): Promise<MigrationBatch> {
  const { rows } = await sql<BatchRow>`select * from app.managed_former_batches where id = ${id}`.execute(transaction);
  if (!rows[0]) throw new ApiError("NOT_FOUND");
  return toBatch(rows[0]);
}

const isRunning = ({ state }: Pick<MigrationBatch, "state">) => state === "checking" || state === "importing" || state === "reversing";
/** Without a queue nobody else would go on with it, so whoever looks at it does. */
function goOn<Batch extends Pick<MigrationBatch, "state">>(batch: Batch): Batch {
  if (isRunning(batch) && !queue()) afterReply("jobs.failed", wakeJobs);
  return batch;
}

/** Newest first. */
export function listBatches(session: Session, { cursor, limit }: z.infer<typeof pageQuerySchema>): Promise<z.infer<typeof migrationBatchesResponseSchema>> {
  const cursors = pageCursors("migrationBatches");
  const after = cursors.read(cursor);
  return asSignedIn(session, async (transaction) => {
    const { rows } = await sql<BatchRow>`
      select * from app.managed_former_batches where ${after ? sql`(created_at, id) < (${new Date(after.value)}, ${after.id})` : sql`true`}
      order by created_at desc, id desc limit ${limit + 1}
    `.execute(transaction);
    return cursors.page(rows, limit, ({ createdAt, id }) => ({ value: createdAt.getTime(), id }), toBatch);
  });
}

export const readBatch = async (session: Session, id: string): Promise<MigrationBatch> => goOn(await asSignedIn(session, (transaction) => findBatch(transaction, id)));

/** The same content is the same batch, whatever the file is called. */
async function contentOf(session: Session, fileId: string): Promise<string> {
  const wrong = () => new ApiError("VALIDATION_FAILED", { fields: [{ path: "fileId", code: "INVALID_FORMAT" }] });
  const file = await readFile(session, fileId).catch((error: unknown) => {
    throw error instanceof ApiError && error.code === "NOT_FOUND" ? wrong() : error;
  });
  if (file.purpose !== "shopifyOrders" || file.state !== "ready") throw wrong();
  const hash = createHash("sha256");
  for await (const bytes of await openFile(session, fileId)) hash.update(bytes);
  return hash.digest("hex");
}

export async function addBatch(session: Session, body: z.infer<typeof addBatchRequestSchema>, key: string): Promise<MigrationBatch> {
  const store = storeNow();
  const connection = body.source === "connection" ? await connectionOf(session, await findShop(session, store)) : null;
  if (connection === "off" || connection === "failing") throw new ApiError(connection === "off" ? "FEATURE_UNAVAILABLE" : "PROVIDER_UNAVAILABLE");
  // Not in a transaction, because it reads the storage.
  const content = body.source === "file" ? await contentOf(session, body.fileId) : null;
  const [file, from, to] = body.source === "file" ? [body.fileId, null, null] : [null, body.from, body.to];
  const batch = await asSignedIn(session, async (transaction) => {
    const id = await once(transaction, { personId: session.personId, kind: "migration.add", key, body }, async () => {
      const { rows } = await sql<{ id: string }>`select app.add_former_batch(${store}, ${file}, ${content}, ${from}, ${to}, ${connection === "limited"}, ${requestId()}) as id`.execute(transaction);
      return rows[0]!.id;
    });
    return findBatch(transaction, id);
  });
  afterReply("jobs.failed", wakeJobs);
  return batch;
}

type Action =
  | { readonly action: "recheck" | "pause" | "resume"; readonly version: number }
  | { readonly action: "import"; readonly version: number; readonly hash: string }
  | { readonly action: "open"; readonly version: number; readonly note: string | null }
  | { readonly action: "reverse"; readonly version: number; readonly reason: string };

/** Something changed after the check. */
class Outdated extends Error {}

export async function actOnBatch(session: Session, id: string, body: Action, key: string): Promise<MigrationBatch> {
  const isCurrent = async (transaction: Database, { version, hash }: { version: number; hash: string }) =>
    (await sql<{ isCurrent: boolean }>`select app.is_former_batch_current(${id}, ${version}, ${hash}) as is_current`.execute(transaction)).rows[0]!.isCurrent;
  try {
    const batch = await asSignedIn(session, async (transaction) => {
      await once(transaction, { personId: session.personId, kind: "migration.act", key, body: { id, ...body } }, async () => {
        if (body.action === "import" && hasProof(session) && !(await isCurrent(transaction, body))) throw new Outdated();
        const reason = body.action === "open" ? body.note : body.action === "reverse" ? body.reason : null;
        await sql`
          select app.act_on_former_batch(${id}, ${body.action}, ${body.version}, ${body.action === "import" ? body.hash : null}, ${reason}, ${invitationDays}, ${!isRehearsal()}, ${hasProof(session)}, ${requestId()})
        `.execute(transaction);
        return id;
      });
      return findBatch(transaction, id);
    });
    if (body.action !== "pause") afterReply("jobs.failed", wakeJobs);
    return batch;
  } catch (error) {
    if (!(error instanceof Outdated) || body.action !== "import") throw error;
    // The refused request left nothing behind, so the batch learns it on its own.
    await asSignedIn(session, (transaction) => isCurrent(transaction, body));
    throw new ApiError("CONFLICT", { cause: error });
  }
}

// ---- Orders ----

type ShownOrder = MigrationOrder & { readonly position: number };
function toOrder(shown: ShownOrder): MigrationOrder {
  const { position, ...order } = shown;
  void position;
  return order;
}

/** In the order of the shop's file. Nothing before the first check is over. */
export function listOrders(session: Session, id: string, { cursor, limit, ...filters }: z.infer<typeof migrationOrdersQuerySchema>): Promise<z.infer<typeof migrationOrdersResponseSchema>> {
  const cursors = pageCursors("migrationOrders", id, filters);
  const after = cursors.read(cursor);
  const { outcome = null, exception = null, q } = filters;
  return asSignedIn(session, async (transaction) => {
    await findBatch(transaction, id);
    const { rows } = await sql<{ shown: ShownOrder }>`
      select shown from app.show_former_orders(${id}, ${outcome}, ${exception}, ${q ? q.replace(/[\\%_]/g, "\\$&") : null}, ${after?.value ?? 0}, null, ${limit + 1}) shown
    `.execute(transaction);
    return cursors.page(rows, limit, ({ shown }) => ({ value: shown.position, id: shown.id }), ({ shown }) => toOrder(shown));
  });
}

export async function decideOrder(session: Session, id: string, { version, decision, reason }: z.infer<typeof decideOrderRequestSchema>): Promise<MigrationOrder> {
  const order = await asSignedIn(session, async (transaction) => {
    await sql`select app.decide_former_order(${id}, ${version}, ${JSON.stringify(decision)}::jsonb, ${reason}, ${invitationDays}, ${!isRehearsal()}, ${hasProof(session)}, ${requestId()})`.execute(transaction);
    const { rows } = await sql<{ shown: ShownOrder }>`select shown from app.show_former_orders(null, null, null, null, 0, ${id}, 1) shown`.execute(transaction);
    return toOrder(rows[0]!.shown);
  });
  afterReply("jobs.failed", wakeJobs);
  return order;
}

// ---- Comparing, taking back, and the report ----

const compare = async (transaction: Database, id: string): Promise<MigrationComparison> => {
  const { rows } = await sql<{ comparison: MigrationComparison | null }>`select app.compare_former_batch(${id}) as comparison`.execute(transaction);
  if (!rows[0]?.comparison) throw new ApiError("NOT_FOUND");
  return rows[0].comparison;
};
export const readComparison = (session: Session, id: string): Promise<MigrationComparison> => asSignedIn(session, (transaction) => compare(transaction, id));

export const explainProblem = (session: Session, id: string, problemId: string, { explanation }: z.infer<typeof explainComparisonRequestSchema>): Promise<ComparisonProblem> =>
  asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ problem: ComparisonProblem }>`select app.explain_former_problem(${id}, ${problemId}, ${explanation}, ${requestId()}) as problem`.execute(transaction);
    return rows[0]!.problem;
  });

export const readReversal = (session: Session, id: string): Promise<Reversal> =>
  asSignedIn(session, async (transaction) => {
    const { rows } = await sql<{ reversal: Reversal | null }>`select app.preview_former_reversal(${id}) as reversal`.execute(transaction);
    if (!rows[0]?.reversal) throw new ApiError("NOT_FOUND");
    return rows[0].reversal;
  });

export const readReport = (session: Session, id: string): Promise<{ readonly name: string; readonly text: string }> =>
  asSignedIn(session, async (transaction) => {
    const { reference } = await findBatch(transaction, id);
    const { rows } = await sql<Record<string, string | null>>`select * from app.report_former_orders(${id})`.execute(transaction);
    const amount = (value: string | null | undefined) => (value === null || value === undefined ? null : Number(value));
    const lines = rows.map((row) => ({
      source_order: row.sourceOrder, outcome: row.outcome, exceptions: row.exceptions, decision: row.decision, currency: row.currency, paid_cents: amount(row.paidCents), refunded_cents: amount(row.refundedCents), acceptance: row.acceptance,
    }));
    return { name: `former-shop-${reference}.csv`, text: toCsv(migrationReportColumns, lines) };
  });
