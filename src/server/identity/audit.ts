import "server-only";
import type { Transaction } from "kysely";
import type { AccountChange, PersonTables } from "../database/tables";
import { requestId } from "../http/request-id";

/**
 * Records a person's own sensitive change. Call it in the transaction that makes the change, so that neither is
 * saved without the other. The record says what changed, never the old or new value.
 */
export async function recordChange<Tables extends PersonTables>(
  transaction: Transaction<Tables>,
  personId: string,
  action: AccountChange,
): Promise<void> {
  await (transaction as unknown as Transaction<PersonTables>)
    .insertInto("app.auditEvents")
    .values({ actorId: personId, action, subjectId: personId, requestId: requestId() })
    .execute();
}
