import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { withClient } from "./bootstrap.ts";

interface Migration {
  readonly name: string;
  readonly sql: string;
  readonly checksum: string;
}

interface Options {
  readonly directory?: string;
  /** Runs everything, then undoes it. */
  readonly rehearse?: boolean;
  /** How to reach a database that is not on this computer. */
  readonly connect?: typeof withClient;
}

/** Any fixed number works, as long as every run uses the same one. */
const lockKey = 7_301_224;

/**
 * Applies the new migrations in one transaction, so a failure leaves the database as it was.
 * A second run at the same time waits for the first. Returns the names it applied.
 */
export async function migrate(url: URL, options: Options = {}): Promise<string[]> {
  const files = readMigrations(options.directory ?? "database/migrations");
  return (options.connect ?? withClient)(url, async (client) => {
    await client.query("begin");
    try {
      await client.query("set local lock_timeout = '10s'");
      await client.query("select pg_advisory_xact_lock($1)", [lockKey]);
      await client.query(`
        create schema if not exists migrations;
        create table if not exists migrations.applied (
          name text primary key,
          checksum text not null,
          applied_at timestamptz not null default now()
        );
      `);
      const { rows } = await client.query<{ name: string; checksum: string }>(
        `select name, checksum from migrations.applied order by name collate "C"`,
      );
      checkHistory(rows, files);
      const pending = files.slice(rows.length);
      for (const { name, sql, checksum } of pending) {
        try {
          // Postgres refuses `commit`, `end` and the like inside `execute`, so no file can end the transaction.
          await client.query("select set_config('dse.migration', $1, true)", [sql]);
          await client.query("do $$ begin execute current_setting('dse.migration'); end $$");
        } catch (error) {
          throw new Error(`${name} failed, so nothing was applied: ${(error as Error).message}`, { cause: error });
        }
        await client.query("insert into migrations.applied (name, checksum) values ($1, $2)", [name, checksum]);
      }
      await client.query(options.rehearse ? "rollback" : "commit");
      return pending.map(({ name }) => name);
    } catch (error) {
      // The first error matters more than a failed rollback, which closing the connection also does.
      await client.query("rollback").catch(() => {});
      throw error;
    }
  });
}

function readMigrations(directory: string): Migration[] {
  const names = readdirSync(directory).filter((name) => name.endsWith(".sql")).sort();
  return names.map((name) => {
    if (!/^\d{14}_[a-z0-9_]+\.sql$/.test(name)) {
      throw new Error(`${name} must be named like 20261226080000_what_it_does.sql`);
    }
    const sql = readFileSync(join(directory, name), "utf8").replaceAll("\r\n", "\n");
    return { name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  });
}

/** The applied migrations must be the first files, unchanged. */
function checkHistory(applied: readonly { name: string; checksum: string }[], files: readonly Migration[]): void {
  applied.forEach(({ name, checksum }, index) => {
    const file = files[index];
    if (!files.some((candidate) => candidate.name === name)) {
      throw new Error(`${name} was applied to this database but its file is missing. Update your branch.`);
    }
    if (file?.name !== name) {
      throw new Error(`${file?.name} is older than ${name}, which was already applied. Give it a newer timestamp.`);
    }
    if (file.checksum !== checksum) {
      throw new Error(`${name} changed after it was applied. Restore it and add a new migration instead.`);
    }
  });
}
