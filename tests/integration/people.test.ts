import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withClient } from "../../scripts/db/bootstrap";
import { startServer, type TestServer } from "./browser";

let server: TestServer;
/** One connection, so that every request in this file reuses it. */
let pool: Pool;
const [first, second] = [randomUUID(), randomUUID()];

beforeAll(async () => {
  server = await startServer();
  pool = new Pool({ connectionString: server.database.runtime.href, max: 1 });
  for (const [id, name] of [[first, "First"], [second, "Second"]]) {
    await server.sql("insert into identity.users (id, email) values ($1, $2)", [id, `${name!.toLowerCase()}@example.invalid`]);
    await server.sql("insert into app.profiles values ($1, $2, null, 'firstNameFirst')", [id, name]);
    await server.sql("insert into app.phones (person_id, pending_number) values ($1, '+85200000000')", [id]);
    await server.sql("insert into app.consents (person_id, kind, given) values ($1, 'marketing', false)", [id]);
    await server.sql("insert into app.workspace_access values ($1, 'student')", [id]);
  }
});
afterAll(async () => {
  await pool?.end();
  await server?.stop();
});

async function as(person: string | null, text: string, values: unknown[] = []) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    if (person) await client.query("select set_config('app.person_id', $1, true)", [person]);
    const result = await client.query(text, values);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

const tables = ["app.profiles", "app.phones", "app.consents", "app.workspace_access"];

describe("two learners on one reused connection", () => {
  it.each(tables)("each see only their own rows in %s, and nobody sees none", async (table) => {
    for (const person of [first, second, null, first, null, second]) {
      const { rows } = await as(person, `select person_id from ${table}`);
      expect(rows).toEqual(person ? [{ person_id: person }] : []);
    }
  });

  it("cannot change or remove each other's rows", async () => {
    const change = "update app.profiles set first_name = 'Taken' where person_id = $1";
    expect((await as(first, change, [second])).rowCount).toBe(0);
    expect((await as(null, change, [second])).rowCount).toBe(0);
    expect(await server.sql("select first_name from app.profiles where person_id = $1", [second])).toEqual([
      { first_name: "Second" },
    ]);
  });

  it.each([
    "insert into app.consents (person_id, kind, given) values ($1, 'marketing', true)",
    "update app.profiles set person_id = $1",
    // Nobody can mark a phone verified, see more or leave no trace by using their own rows either.
    "update app.phones set verified_number = '+85200000000', verified_at = now() where person_id = $1",
    "insert into app.workspace_access values ($1, 'student')",
    "update app.workspace_access set person_id = $1",
    "delete from app.consents where person_id = $1",
    "delete from app.profiles where person_id = $1",
  ])("the database refuses: %s", async (text) => {
    await expect(as(first, text, [second])).rejects.toMatchObject({ code: "42501" });
  });
});

describe("the database roles", () => {
  it.each(["users", "credentials", "sessions", "registrations", "codes"])(
    "the web app's login cannot read identity.%s",
    async (table) => {
      await expect(as(first, `select * from identity.${table}`)).rejects.toMatchObject({ code: "42501" });
    },
  );

  it.each(["select * from app.profiles", "select * from app.consents", "update app.workspace_access set workspace = 'student'", "create table identity.mine (id int)"])(
    "the sign-in login cannot: %s",
    async (text) => {
      await expect(withClient(server.database.signIn, (client) => client.query(text))).rejects.toMatchObject({ code: "42501" });
    },
  );

  it("every table in app has row security", async () => {
    const open = await server.sql(
      "select relname from pg_class where relnamespace = 'app'::regnamespace and relkind = 'r' and not relrowsecurity",
    );
    expect(open).toEqual([]);
  });

  it("only Student access can be stored", async () => {
    const add = server.sql("insert into app.workspace_access values ($1, 'admin')", [first]);
    await expect(add).rejects.toMatchObject({ code: "23514" });
  });
});
