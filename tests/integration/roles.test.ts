import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrap, withClient } from "../../scripts/db/bootstrap";
import { migrate } from "../../scripts/db/migrate";
import { createTestDatabase, type TestDatabase } from "./test-database";

let database: TestDatabase;

beforeAll(async () => {
  database = await createTestDatabase();
  await migrate(database.migration);
});
afterAll(() => database?.remove());

const asWebApp = (sql: string) => withClient(database.runtime, (client) => client.query(sql));
const asMigrator = (sql: string) => withClient(database.migration, (client) => client.query(sql));

describe("database roles", () => {
  it("bootstrap can run again without losing anything", async () => {
    await bootstrap(database);
    expect(await migrate(database.migration)).toEqual([]);
  });

  it("gives neither role a way around row rules", async () => {
    const { rows } = await asWebApp(
      `select rolname, rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication as powerful
       from pg_roles where rolname in ('dse_request', 'dse_migrator') order by 1`,
    );
    expect(rows).toEqual([
      { rolname: "dse_migrator", powerful: false },
      { rolname: "dse_request", powerful: false },
    ]);
  });

  it.each([
    "create table app.mine (id int)",
    "create table public.mine (id int)",
    "create temporary table mine (id int)",
    "create schema mine",
    "select * from migrations.applied",
    "set role dse_migrator",
  ])("refuses the web app: %s", async (sql) => {
    await expect(asWebApp(sql)).rejects.toMatchObject({ code: "42501" });
  });

  it("keeps new tables and functions closed to the web app until a migration opens them", async () => {
    await asMigrator("create table app.closed (id int); create function app.closed() returns int return 1;");
    await expect(asWebApp("select * from app.closed")).rejects.toMatchObject({ code: "42501" });
    await expect(asWebApp("select app.closed()")).rejects.toMatchObject({ code: "42501" });
    await asMigrator("grant select on app.closed to dse_request");
    expect((await asWebApp("select * from app.closed")).rows).toEqual([]);
  });

  it("limits how long the web app can run, wait for a lock or hold a transaction", async () => {
    const { rows } = await asWebApp(
      `select name, setting from pg_settings
       where name in ('statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout') order by 1`,
    );
    expect(rows).toEqual([
      { name: "idle_in_transaction_session_timeout", setting: "10000" },
      { name: "lock_timeout", setting: "3000" },
      { name: "statement_timeout", setting: "5000" },
    ]);
  });
});
