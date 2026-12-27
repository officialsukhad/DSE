import { randomBytes } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { inject } from "vitest";
import { bootstrap, withClient } from "../../scripts/db/bootstrap";
import { readLocalDatabase, type LocalDatabase } from "../../scripts/db/settings";

export interface TestDatabase extends LocalDatabase {
  remove(): Promise<void>;
}

/**
 * Creates an empty database beside the developer's own, with a name nobody else uses.
 * `clean-up.ts` removes it at the end of the run if a test could not.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const { admin, ...inside } = readLocalDatabase(process.env);
  const name = `${inject("databasePrefix")}${randomBytes(6).toString("hex")}`;
  for (const url of Object.values(inside)) url.pathname = name;
  const local = { admin, ...inside };
  await bootstrap(local);
  return {
    ...local,
    remove: () =>
      withClient(admin, async (client) => {
        // A pool says that it has ended before Postgres has closed its connections. Forcing one closed then fails the run.
        for (let wait = 0; wait < 100; wait++) {
          const { rowCount } = await client.query("select from pg_stat_activity where datname = $1", [name]);
          if (!rowCount) break;
          await setTimeout(50);
        }
        await client.query(`drop database ${name} with (force)`);
      }),
  };
}
