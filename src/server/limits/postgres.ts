import "server-only";
import { sql, type Transaction } from "kysely";
import { signInDatabase } from "../database/access";
import type { SignInTables } from "../database/tables";
import type { AttemptStore } from "./attempts";

/** Undoes the transaction, so that a refused attempt adds to no count. */
class CountIsFull extends Error {
  constructor(readonly waitSeconds: number) {
    super();
  }
}

/** Counts in our own database, which every copy of the server shares. */
export const attemptsInPostgres: AttemptStore = {
  async take(counts) {
    const now = new Date();
    try {
      return await signInDatabase()
        .transaction()
        .execute(async (transaction) => {
          const rows = await transaction
            .insertInto("identity.attempts")
            // Always in the same order, so that two requests never wait for each other.
            .values(inOrder(counts).map(({ key, endsAt }) => ({ key, hits: 1, windowEndsAt: endsAt })))
            .onConflict((conflict) =>
              conflict.column("key").doUpdateSet({
                hits: sql`case when attempts.window_ends_at <= ${now} then 1 else attempts.hits + 1 end`,
                windowEndsAt: sql`case when attempts.window_ends_at <= ${now} then excluded.window_ends_at else attempts.window_ends_at end`,
              }),
            )
            .returning(["key", "hits", "windowEndsAt"])
            .execute();
          const mostOf = new Map(counts.map(({ key, most }) => [key, most]));
          const waits = rows
            .filter(({ key, hits }) => hits > mostOf.get(key)!)
            .map(({ windowEndsAt }) => Math.max(1, Math.ceil((windowEndsAt.getTime() - now.getTime()) / 1000)));
          if (waits.length > 0) throw new CountIsFull(Math.max(...waits));
          await removeSomeOld(transaction, now);
          return { isLast: rows.some(({ key, hits }) => hits === mostOf.get(key)) };
        });
    } catch (error) {
      if (error instanceof CountIsFull) return { waitSeconds: error.waitSeconds };
      throw error;
    }
  },

  async giveBack(counts) {
    await signInDatabase()
      .with("held", (query) =>
        query
          .selectFrom("identity.attempts")
          .select("key")
          .where("key", "in", counts.map(({ key }) => key))
          .orderBy("key")
          .forUpdate(),
      )
      .updateTable("identity.attempts")
      .set((column) => ({ hits: column("hits", "-", 1) }))
      .where("key", "in", (query) => query.selectFrom("held").select("held.key"))
      .where("hits", ">", 0)
      .execute();
  },

  async clear(counts) {
    await signInDatabase()
      .deleteFrom("identity.attempts")
      .where("key", "in", counts.map(({ key }) => key))
      .execute();
  },
};

const inOrder = <Item extends { readonly key: string }>(items: readonly Item[]) =>
  items.toSorted((one, other) => (one.key < other.key ? -1 : 1));

/** Each attempt adds a few rows and removes more old ones, so the table stays small without a scheduled job. */
async function removeSomeOld(transaction: Transaction<SignInTables>, now: Date): Promise<void> {
  await transaction
    .deleteFrom("identity.attempts")
    .where("key", "in", (query) =>
      query.selectFrom("identity.attempts").select("key").where("windowEndsAt", "<=", now).limit(10).forUpdate().skipLocked(),
    )
    .execute();
}
