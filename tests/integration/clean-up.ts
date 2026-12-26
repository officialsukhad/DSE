import { randomBytes } from "node:crypto";
import { escapeIdentifier } from "pg";
import type { TestProject } from "vitest/node";
import { withClient } from "../../scripts/db/bootstrap";
import { readLocalDatabase } from "../../scripts/db/settings";

declare module "vitest" {
  interface ProvidedContext {
    databasePrefix: string;
  }
}

/** Removes the databases that this run left behind, such as when a slow computer ran out of time. */
export default function setup(project: TestProject) {
  const prefix = `dse_test_${randomBytes(4).toString("hex")}_`;
  project.provide("databasePrefix", prefix);
  return () =>
    withClient(readLocalDatabase(process.env).admin, async (client) => {
      const { rows } = await client.query<{ datname: string }>(
        "select datname from pg_database where starts_with(datname, $1)",
        [prefix],
      );
      for (const { datname } of rows) await client.query(`drop database ${escapeIdentifier(datname)} with (force)`);
    });
}
