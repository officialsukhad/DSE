import "server-only";
import { sql, type Kysely } from "kysely";
import { signInDatabase } from "../database/access";
import type { SignInTables } from "../database/tables";
import { readEnv } from "../env";
import { ApiError } from "../http/api-error";

const day = 24 * 60 * 60 * 1000;

/**
 * `many` stops first, because one change or announcement can write to hundreds. Then `job`, because what it sends can wait too. Then `registration`, so that people who already have an account
 * or an invitation can still get in.
 */
type Use = "many" | "job" | "registration" | "other";

const shares: Record<Use, number> = { many: 1 / 4, job: 1 / 2, registration: 3 / 4, other: 1 };

/** How many of these can go out in a day. Brevo's free plan sends 300 a day and holds the rest, but our codes last 10 minutes. */
export function mostFor(use: Use): number {
  const total = readEnv(process.env).EMAIL_DAILY_LIMIT ?? 280;
  return Math.floor(total * shares[use]);
}

/**
 * Counts one email towards the total of any 24 hours, for the whole site. Throws `RATE_LIMITED` if it is reached.
 * Every email needs this around the work that causes it. It is given back if the work failed, or if `happened` says so.
 *
 * Where the reply must not show whether an email has an account, count before looking that up, even if nothing
 * is sent in the end.
 */
export async function countEmail<Result>(
  use: Use,
  work: () => Promise<Result>,
  happened: (result: Result) => boolean = () => true,
): Promise<Result> {
  const id = await take(use);
  const giveBack = () => signInDatabase().deleteFrom("identity.sentEmails").where("id", "=", id).execute();
  let result: Result;
  try {
    result = await work();
  } catch (error) {
    await giveBack();
    throw error;
  }
  if (!happened(result)) await giveBack();
  return result;
}

export async function hasEmailsLeft(use: Use): Promise<boolean> {
  return (await secondsToWait(signInDatabase(), use, new Date())) === 0;
}

function take(use: Use): Promise<string> {
  return signInDatabase()
    .transaction()
    .execute(async (transaction) => {
      // Two requests at once take turns, so that they cannot both get the last one.
      await sql`select pg_advisory_xact_lock(hashtextextended('sentEmails', 0))`.execute(transaction);
      const now = new Date();
      const retryAfterSeconds = await secondsToWait(transaction, use, now);
      if (retryAfterSeconds > 0) throw new ApiError("RATE_LIMITED", { retryAfterSeconds });
      await transaction.deleteFrom("identity.sentEmails").where("sentAt", "<=", new Date(now.getTime() - day)).execute();
      const { id } = await transaction
        .insertInto("identity.sentEmails")
        .values({ sentAt: now })
        .returning("id")
        .executeTakeFirstOrThrow();
      return id;
    });
}

/** Until the oldest email that is in the way is a day old. */
async function secondsToWait(database: Kysely<SignInTables>, use: Use, now: Date): Promise<number> {
  const most = mostFor(use);
  if (most === 0) return day / 1000;
  const inTheWay = await database
    .selectFrom("identity.sentEmails")
    .select("sentAt")
    .where("sentAt", ">", new Date(now.getTime() - day))
    .orderBy("sentAt", "desc")
    .offset(most - 1)
    .limit(1)
    .executeTakeFirst();
  return inTheWay ? Math.max(1, Math.ceil((inTheWay.sentAt.getTime() + day - now.getTime()) / 1000)) : 0;
}
