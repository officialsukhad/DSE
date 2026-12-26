import { randomBytes } from "node:crypto";
import { bootstrap, withClient } from "../../scripts/db/bootstrap";
import { readLocalDatabase, type LocalDatabase } from "../../scripts/db/settings";

export interface TestDatabase extends LocalDatabase {
  remove(): Promise<void>;
}

/** Creates an empty database beside the developer's own, with a name nobody else uses. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const { admin, migration, runtime } = readLocalDatabase(process.env);
  const name = `dse_test_${randomBytes(6).toString("hex")}`;
  migration.pathname = name;
  runtime.pathname = name;
  const local = { admin, migration, runtime };
  await bootstrap(local);
  return {
    ...local,
    remove: () => withClient(admin, async (client) => void (await client.query(`drop database ${name} with (force)`))),
  };
}
