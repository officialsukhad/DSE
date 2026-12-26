import "server-only";
import { sql } from "kysely";
import { ApiError } from "../http/api-error";
import { fingerprint, requestKey } from "../identity/codes";
import type { PublishingTransaction } from "./as-staff";

interface Request {
  readonly personId: string;
  /** Which request it is, such as `courses.create`. */
  readonly kind: string;
  /** Its `Idempotency-Key`. */
  readonly key: string;
  /** Everything that makes it a different request, with the record's identifier. */
  readonly body: unknown;
}

/**
 * Does something once for each `Idempotency-Key`, and returns the record it made or changed. A repeat waits for the
 * first to finish, then returns the same record. The same key with another body is a `CONFLICT`.
 */
export async function once(
  transaction: PublishingTransaction,
  { personId, kind, key: typedKey, body }: Request,
  work: () => Promise<string>,
): Promise<string> {
  const key = requestKey(kind, personId, typedKey);
  const mark = fingerprint(JSON.stringify(body));
  await transaction.deleteFrom("app.publishingRequests").where("createdAt", "<", sql<Date>`now() - interval '1 day'`).execute();
  const added = await transaction
    .insertInto("app.publishingRequests")
    .values({ key, personId, fingerprint: mark })
    .onConflict((conflict) => conflict.column("key").doNothing())
    .executeTakeFirst();
  if (added.numInsertedOrUpdatedRows === 1n) {
    const recordId = await work();
    await transaction.updateTable("app.publishingRequests").set({ recordId }).where("key", "=", key).execute();
    return recordId;
  }
  const earlier = await transaction
    .selectFrom("app.publishingRequests")
    .select(["fingerprint", "recordId"])
    .where("key", "=", key)
    .executeTakeFirst();
  if (!earlier?.recordId || earlier.fingerprint !== mark) throw new ApiError("CONFLICT");
  return earlier.recordId;
}
