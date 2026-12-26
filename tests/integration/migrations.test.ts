import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withClient } from "../../scripts/db/bootstrap";
import { migrate } from "../../scripts/db/migrate";
import { createTestDatabase, type TestDatabase } from "./test-database";

const first = "20260101000000_first.sql";
const second = "20260102000000_second.sql";

let database: TestDatabase;
let directory: string;

beforeEach(async () => {
  database = await createTestDatabase();
  directory = mkdtempSync(join(tmpdir(), "dse-migrations-"));
  write(first, "create schema test; create table test.one (id int);");
});
afterEach(async () => {
  rmSync(directory, { recursive: true });
  await database.remove();
});

const write = (name: string, sql: string) => writeFileSync(join(directory, name), sql);
const run = (rehearse = false) => migrate(database.migration, { directory, rehearse });

async function tables(): Promise<string[]> {
  const { rows } = await withClient(database.migration, (client) =>
    client.query<{ name: string }>(
      "select schemaname || '.' || tablename as name from pg_tables where schemaname in ('test', 'migrations') order by 1",
    ),
  );
  return rows.map(({ name }) => name);
}

describe("migrations", () => {
  it("apply once, then only what is new", async () => {
    expect(await run()).toEqual([first]);
    expect(await run()).toEqual([]);
    write(second, "alter table test.one add column note text;");
    expect(await run()).toEqual([second]);
  });

  it("apply once when two runs start together", async () => {
    const results = await Promise.all([run(), run()]);
    expect(results.flat()).toEqual([first]);
  });

  it("leave nothing behind when a later one fails", async () => {
    write(second, "create table test.two (id int); select 1 / 0;");
    await expect(run()).rejects.toThrow(`${second} failed, so nothing was applied`);
    expect(await tables()).toEqual([]);
  });

  it("can be rehearsed without changing anything", async () => {
    expect(await run(true)).toEqual([first]);
    expect(await tables()).toEqual([]);
  });

  it("refuse a file that changed after it was applied, but not new line endings", async () => {
    write(first, "create schema test; create table test.one (\n  id int\n);");
    await run();
    write(first, "create schema test; create table test.one (\r\n  id int\r\n);");
    expect(await run()).toEqual([]);
    write(first, "create table test.one (id bigint);");
    await expect(run()).rejects.toThrow("changed after it was applied");
  });

  it("refuse a missing file and one that arrives out of order", async () => {
    await run();
    write("20250101000000_late.sql", "select 1;");
    await expect(run()).rejects.toThrow("Give it a newer timestamp");
    rmSync(join(directory, first));
    await expect(run()).rejects.toThrow("its file is missing");
  });

  it("refuse a file that ends the shared transaction", async () => {
    write(second, "create table test.two (id int);\ncommit;");
    await expect(run()).rejects.toThrow("must not end the transaction");
  });

  it("refuse a badly named file", async () => {
    write("next.sql", "select 1;");
    await expect(run()).rejects.toThrow("must be named like");
  });
});
