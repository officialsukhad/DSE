import "server-only";
import { sql, type Kysely } from "kysely";
import { signInDatabase } from "../database/access";
import type { SignInTables } from "../database/tables";
import type { AttemptCount, AttemptStore } from "./attempts";

/**
 * Adds one to every count, or to none if one is full, and then returns only when that one ends.
 * It is one statement, so its locks end inside the database. In a transaction they would last until this server sends
 * the next step, and a few password checks at once can keep it from that for longer than others may wait.
 */
const addOne = (counts: readonly AttemptCount[], now: Date) => sql<{
  key: string | null;
  hits: number | null;
  windowEndsAt: Date;
}>`
  with wanted as (
    select * from unnest(
      ${counts.map(({ key }) => key)}::text[],
      ${counts.map(({ most }) => most)}::integer[],
      ${counts.map(({ endsAt }) => endsAt.toISOString())}::timestamptz[]
    ) as wanted (key, most, ends_at)
  ),
  -- This takes no locks. Locking the old rows here and the new ones below could make two requests wait for each other.
  used_up as (
    select max(attempts.window_ends_at) as ends_at from identity.attempts join wanted using (key)
    where attempts.window_ends_at > ${now} and attempts.hits >= wanted.most
  ),
  added as (
    -- Always in the same order, for the same reason.
    insert into identity.attempts (key, hits, window_ends_at)
    select key, 1, ends_at from wanted where (select ends_at from used_up) is null order by key
    on conflict (key) do update set
      hits = case when attempts.window_ends_at <= ${now} then 1 else attempts.hits + 1 end,
      window_ends_at = case when attempts.window_ends_at <= ${now} then excluded.window_ends_at else attempts.window_ends_at end
    returning key, hits, window_ends_at
  )
  select key, hits, window_ends_at from added
  union all
  select null, null, ends_at from used_up where ends_at is not null
`;

/** Counts in our own database, which every copy of the server shares. */
export const attemptsInPostgres: AttemptStore = {
  async take(counts) {
    const now = new Date();
    const database = signInDatabase();
    const { rows } = await addOne(counts, now).execute(database);
    const mostOf = new Map(counts.map(({ key, most }) => [key, most]));
    const full = rows.filter(({ key, hits }) => key === null || hits! > mostOf.get(key)!);
    if (full.length > 0) {
      // Attempts at the same moment do not see each other in the first check, so the count itself decides.
      if (full.some(({ key }) => key !== null)) await attemptsInPostgres.giveBack(counts);
      const waits = full.map(({ windowEndsAt }) => Math.ceil((windowEndsAt.getTime() - now.getTime()) / 1000));
      return { waitSeconds: Math.max(1, ...waits) };
    }
    await removeSomeOld(database, now);
    return { isLast: rows.some(({ key, hits }) => hits === mostOf.get(key!)) };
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

/** Each attempt adds a few rows and removes more old ones, so the table stays small without a scheduled job. */
async function removeSomeOld(database: Kysely<SignInTables>, now: Date): Promise<void> {
  await database
    .deleteFrom("identity.attempts")
    .where("key", "in", (query) =>
      query.selectFrom("identity.attempts").select("key").where("windowEndsAt", "<=", now).limit(10).forUpdate().skipLocked(),
    )
    .execute();
}
