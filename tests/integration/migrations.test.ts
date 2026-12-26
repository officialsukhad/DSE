import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { withClient } from "../../scripts/db/bootstrap";
import { migrate } from "../../scripts/db/migrate";
import { createTestDatabase, type TestDatabase } from "./test-database";

const first = "20260101000000_first.sql";
const second = "20260102000000_second.sql";

let database: TestDatabase | undefined;
let directory: string | undefined;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "dse-migrations-"));
  database = await createTestDatabase();
  write(first, "create schema test; create table test.one (id int);");
});
afterEach(async () => {
  // Either is missing if the start above failed, and that failure is the one to show.
  if (directory) rmSync(directory, { recursive: true });
  await database?.remove();
  directory = undefined;
  database = undefined;
});

const write = (name: string, sql: string) => writeFileSync(join(directory!, name), sql);
const run = (rehearse = false) => migrate(database!.migration, { directory, rehearse });

async function tables(): Promise<string[]> {
  const { rows } = await withClient(database!.migration, (client) =>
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
    rmSync(join(directory!, first));
    await expect(run()).rejects.toThrow("its file is missing");
  });

  it.each(["commit;", "end;", "commit work;", "abort;", "rollback;", "commit; begin;"])(
    "refuse a file that ends the shared transaction with %s",
    async (ending) => {
      write(first, `create schema test; create table test.one (id int); ${ending}`);
      await expect(run()).rejects.toThrow("nothing was applied");
      expect(await tables()).toEqual([]);
    },
  );

  it("allow several statements, comments and functions in one file", async () => {
    write(
      second,
      `-- A later statement may use what an earlier one made.
       create table test.two (id int);
       create index on test.two (id);
       create function test.count_two() returns bigint language plpgsql as $$
       begin
         return (select count(*) from test.two);
       end;
       $$;
       insert into test.two select test.count_two();`,
    );
    expect(await run()).toEqual([first, second]);
  });

  it("add S02.1 to a database that stopped at S01.4", async () => {
    const real = "supabase/migrations";
    const [s01, ...later] = readdirSync(real).sort();
    rmSync(join(directory!, first));
    write(s01!, readFileSync(join(real, s01!), "utf8"));
    expect(await run()).toEqual([s01]);
    expect(await migrate(database!.migration)).toEqual(later);
    expect(await migrate(database!.migration)).toEqual([]);
  });

  it("add S02.3 to a database that stopped at S02.1, and keep its people signed in", async () => {
    const real = "supabase/migrations";
    const upTo = readdirSync(real).sort();
    const added = upTo.splice(upTo.findIndex((name) => name.includes("account_security")));
    rmSync(join(directory!, first));
    for (const name of upTo) write(name, readFileSync(join(real, name), "utf8"));
    await run();
    const inside = new URL(database!.admin);
    inside.pathname = database!.migration.pathname;
    await withClient(inside, async (client) => {
      const id = "00000000-0000-4000-8000-000000000001";
      await client.query("insert into identity.users (id, email) values ($1, 'learner@example.invalid')", [id]);
      await client.query("insert into identity.sessions (user_id, token, expires_at) values ($1, 'made-up', now() + interval '1 day')", [id]);
      expect(await migrate(database!.migration)).toEqual(added);
      const { rows } = await client.query("select last_used_at <= now() as used, second_step_confirmed_at from identity.sessions");
      expect(rows).toEqual([{ used: true, second_step_confirmed_at: null }]);
    });
  });

  it("add S02.5 to a database that stopped at S02.3, and keep the staff it has", async () => {
    const real = "supabase/migrations";
    const upTo = readdirSync(real).sort();
    const added = upTo.splice(upTo.findIndex((name) => name.includes("staff_access")));
    rmSync(join(directory!, first));
    for (const name of upTo) write(name, readFileSync(join(real, name), "utf8"));
    await run();
    const inside = new URL(database!.admin);
    inside.pathname = database!.migration.pathname;
    await withClient(inside, async (client) => {
      const [student, tutor] = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
      await client.query("insert into identity.users (id, email) values ($1, 'a@example.invalid'), ($2, 'b@example.invalid')", [student, tutor]);
      await client.query("insert into app.workspace_access values ($1, 'student'), ($2, 'student'), ($2, 'tutor')", [student, tutor]);
      expect(await migrate(database!.migration)).toEqual(added);
      expect((await client.query("select person_id, version from app.staff_members")).rows).toEqual([{ person_id: tutor, version: 1 }]);
      expect((await client.query("select from app.workspace_access")).rowCount).toBe(3);
    });
  });

  it("add S02.8c to a database that stopped at S02.8, and keep the phone each person typed last", async () => {
    const real = "supabase/migrations";
    const upTo = readdirSync(real).sort();
    const added = upTo.splice(upTo.findIndex((name) => name.includes("one_phone")));
    rmSync(join(directory!, first));
    for (const name of upTo) write(name, readFileSync(join(real, name), "utf8"));
    await run();
    const inside = new URL(database!.admin);
    inside.pathname = database!.migration.pathname;
    await withClient(inside, async (client) => {
      const [verified, waiting, both] = [1, 2, 3].map((number) => `00000000-0000-4000-8000-00000000000${number}`);
      await client.query("insert into identity.users (id, email) values ($1, 'a@example.invalid'), ($2, 'b@example.invalid'), ($3, 'c@example.invalid')", [verified, waiting, both]);
      await client.query(
        `insert into app.phones (person_id, verified_number, verified_at, pending_number) values
          ($1, '+85200000001', now(), null), ($2, null, null, '+85200000002'), ($3, '+85200000003', now(), '+85200000004')`,
        [verified, waiting, both],
      );
      await client.query(
        `insert into identity.codes (purpose, user_id, destination, code_hash, request_key, request_fingerprint, expires_at) values
          ('phone', $1, '+85200000004', 'made-up', 'one', 'made-up', now()), ('email', $1, 'c@example.invalid', 'made-up', 'two', 'made-up', now())`,
        [both],
      );
      expect(await migrate(database!.migration)).toEqual(added);
      expect((await client.query("select person_id, number from app.phones order by number")).rows).toEqual([
        { person_id: verified, number: "+85200000001" },
        { person_id: waiting, number: "+85200000002" },
        { person_id: both, number: "+85200000004" },
      ]);
      expect((await client.query("select purpose from identity.codes")).rows).toEqual([{ purpose: "email" }]);
    });
  });

  it("refuse a badly named file", async () => {
    write("next.sql", "select 1;");
    await expect(run()).rejects.toThrow("must be named like");
  });
});
