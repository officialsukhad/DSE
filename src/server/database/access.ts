import "server-only";
import { CamelCasePlugin, Kysely, PostgresDialect, sql, type Transaction } from "kysely";
import type { Pool } from "pg";
import { isLaunchEnforced } from "../launch/gate";
import { madeOnce } from "../made-once";
import { traced } from "../tracing";
import { database, jobsPool, paymentsPool, signInPool } from "./pool";
import type { PersonTables, SignInTables } from "./tables";

function connect<Tables>(pool: Pool): Kysely<Tables> {
  return new Kysely<Tables>({ dialect: new PostgresDialect({ pool }), plugins: [new CamelCasePlugin()] });
}

const people = madeOnce(() => connect<PersonTables>(database()));
let usedAt = 0;
function forPeople(): Kysely<PersonTables> {
  usedAt = Date.now();
  return people();
}
/** When this server last asked the database for something, in milliseconds. */
export const databaseUsedAt = (): number => usedAt;

/**
 * Runs queries as one signed-in person, in one transaction. The database shows and changes only that person's rows.
 * Take the person from the session, never from a header or body.
 */
export function asPerson<Result>(
  personId: string,
  work: (transaction: Transaction<PersonTables>) => Promise<Result>,
): Promise<Result> {
  return traced("database.asPerson", () =>
    forPeople().transaction().execute(async (transaction) => {
      // `true` ends the setting with the transaction, so the next person on this connection never inherits it.
      // Without the second one, the database keeps to the stage of the launch.
      await sql`select set_config('app.person_id', ${personId}, true), set_config('app.launch_gate', ${isLaunchEnforced() ? "on" : "off"}, true)`.execute(transaction);
      return work(transaction);
    }),
  );
}

/**
 * Runs queries as nobody, for what any visitor may read. The database then shows only what is public.
 * The reply never depends on who asks, so a shared cache may keep it.
 */
export function asVisitor<Result>(work: (database: Kysely<PersonTables>) => Promise<Result>): Promise<Result> {
  return traced("database.asVisitor", () => work(forPeople()));
}

/** Accounts, sessions and codes. Row rules do not narrow this one, so only `src/server/identity/` uses it. */
export const signInDatabase = madeOnce(() => connect<SignInTables & PersonTables>(signInPool()));

/** What the payment company said. It can only call the two functions that record it, so only `src/server/payments/` uses it. */
export const paymentsDatabase = madeOnce(() => connect<object>(paymentsPool()));

/** The emails that are still to be sent. It can only call the functions for that, so only `src/server/jobs/` uses it. */
export const jobsDatabase = madeOnce(() => connect<object>(jobsPool()));

/** True when the database could not be reached, stopped answering or was too busy, as opposed to refusing a query. */
export function isDatabaseDown(error: unknown, depth = 0): boolean {
  if (!(error instanceof Error) || depth > 4) return false;
  const { code } = error as { code?: unknown };
  return (
    // Classes 08, 28, 53 and 57P: connection, login, too many connections and shutdown. 55P03: waited too long for a lock.
    (typeof code === "string" && /^(08|28|53)\w{3}$|^57P\d\d$|^55P03$|^E(CONNREFUSED|CONNRESET|PIPE|TIMEDOUT|HOSTUNREACH|NOTFOUND)$/.test(code)) ||
    // pg gives these no code.
    /^(timeout exceeded when trying to connect|Connection terminated|Query read timeout)/.test(error.message) ||
    isDatabaseDown(error.cause, depth + 1)
  );
}
