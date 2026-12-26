import "server-only";
import { CamelCasePlugin, Kysely, PostgresDialect, sql, type Transaction } from "kysely";
import type { Pool } from "pg";
import { traced } from "../tracing";
import { database, signInPool } from "./pool";
import type { PersonTables, SignInTables } from "./tables";

let forPeople: Kysely<PersonTables> | undefined;
let forSignIn: Kysely<SignInTables & PersonTables> | undefined;

function connect<Tables>(pool: Pool): Kysely<Tables> {
  return new Kysely<Tables>({ dialect: new PostgresDialect({ pool }), plugins: [new CamelCasePlugin()] });
}

/**
 * Runs queries as one signed-in person, in one transaction. The database shows and changes only that person's rows.
 * Take the person from the session, never from a header or body.
 */
export function asPerson<Result>(
  personId: string,
  work: (transaction: Transaction<PersonTables>) => Promise<Result>,
): Promise<Result> {
  forPeople ??= connect(database());
  const people = forPeople;
  return traced("database.asPerson", () =>
    people.transaction().execute(async (transaction) => {
      // `true` ends the setting with the transaction, so the next person on this connection never inherits it.
      await sql`select set_config('app.person_id', ${personId}, true)`.execute(transaction);
      return work(transaction);
    }),
  );
}

/** Accounts, sessions and codes. Row rules do not narrow this one, so only `src/server/identity/` uses it. */
export function signInDatabase(): Kysely<SignInTables & PersonTables> {
  return (forSignIn ??= connect(signInPool()));
}

/** True when the database could not be reached or stopped answering, as opposed to refusing a query. */
export function isDatabaseDown(error: unknown, depth = 0): boolean {
  if (!(error instanceof Error) || depth > 4) return false;
  const { code } = error as { code?: unknown };
  return (
    // Classes 08, 28, 53 and 57P: connection, login, too many connections and shutdown.
    (typeof code === "string" && /^(08|28|53)\w{3}$|^57P\d\d$|^E(CONNREFUSED|CONNRESET|PIPE|TIMEDOUT|HOSTUNREACH|NOTFOUND)$/.test(code)) ||
    // pg gives these no code.
    /^(timeout exceeded when trying to connect|Connection terminated|Query read timeout)/.test(error.message) ||
    isDatabaseDown(error.cause, depth + 1)
  );
}
