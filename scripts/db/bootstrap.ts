import { Client, escapeIdentifier, escapeLiteral } from "pg";
import { migratorRole, serverRoles, type LocalDatabase } from "./settings.ts";

/** Creates the local database and its roles, or resets their settings. Running it again is safe. */
export async function bootstrap({ admin, migration, runtime, signIn, payments, jobs }: LocalDatabase): Promise<void> {
  const database = migration.pathname.slice(1);

  await withClient(admin, async (client) => {
    await saveRole(client, migration);
    await saveRole(client, runtime);
    await saveRole(client, signIn);
    await saveRole(client, payments);
    await saveRole(client, jobs);
    for (const role of serverRoles) await limitSlowWork(client, role);
    const { rowCount } = await client.query("select from pg_database where datname = $1", [database]);
    if (rowCount === 0) await client.query(`create database ${escapeIdentifier(database)}`);
  });

  const inside = new URL(admin);
  inside.pathname = migration.pathname;
  await withClient(inside, (client) => openDatabase(client, database));
}

/** The database ends slow work even if the web app stops waiting or crashes. */
export async function limitSlowWork(client: Client, role: string): Promise<void> {
  await client.query(`
    alter role ${role} set statement_timeout = '5s';
    alter role ${role} set lock_timeout = '3s';
    alter role ${role} set idle_in_transaction_session_timeout = '10s';
  `);
}

/** Lets our roles in, and nobody else. */
export async function openDatabase(client: Client, database: string): Promise<void> {
  await client.query(`
    revoke all on database ${escapeIdentifier(database)} from public;
    grant connect, create on database ${escapeIdentifier(database)} to ${migratorRole};
    grant connect on database ${escapeIdentifier(database)} to ${serverRoles.join(", ")};
    revoke all on schema public from public;
  `);
}

async function saveRole(client: Client, url: URL): Promise<void> {
  const { rowCount } = await client.query("select from pg_roles where rolname = $1", [url.username]);
  const password = escapeLiteral(decodeURIComponent(url.password));
  await client.query(`
    ${rowCount === 0 ? "create" : "alter"} role ${escapeIdentifier(url.username)} with
      login nosuperuser nobypassrls nocreatedb nocreaterole noreplication password ${password}
  `);
}

export async function withClient<Result>(url: URL, run: (client: Client) => Promise<Result>): Promise<Result> {
  const client = new Client({ connectionString: url.href, ssl: false, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}
