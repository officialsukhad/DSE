import { randomBytes } from "node:crypto";
import { escapeLiteral, type Client } from "pg";
import { limitSlowWork, openDatabase } from "./bootstrap.ts";
import { ourRoles, serverRoles } from "./settings.ts";

/**
 * Makes our roles in an online database, whose administrator is no superuser. A role that is there already keeps its
 * password, because a live site may be using it. Returns the passwords of the new ones, and hands them to
 * `keep` before anything is final. All of it happens, or nothing.
 */
export async function prepareHosted(client: Client, keep: (passwords: ReadonlyMap<string, string>) => void): Promise<ReadonlyMap<string, string>> {
  await client.query("begin");
  const { rows } = await client.query<{ rolname: string; is_too_strong: boolean }>(
    `select rolname, rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or not rolcanlogin
        or exists (select from pg_auth_members where member = roles.oid) as is_too_strong
      from pg_roles roles where rolname = any ($1)`,
    [ourRoles],
  );
  // The pages of a hosting company give each role that they make the right to skip the row rules.
  const wrong = rows.filter(({ is_too_strong: isTooStrong }) => isTooStrong).map(({ rolname }) => rolname);
  if (wrong.length > 0) throw new Error(`Not made by this command, and with other rights than it gives: ${wrong.join(", ")}. Delete them at the hosting company, then run this again.`);
  const known = rows.map(({ rolname }) => rolname);
  const passwords = new Map<string, string>();
  for (const role of ourRoles.filter((name) => !known.includes(name))) {
    const password = randomBytes(32).toString("base64url");
    await client.query(`create role ${role} with login password ${escapeLiteral(password)}`);
    passwords.set(role, password);
  }
  for (const role of serverRoles) if (passwords.has(role)) await limitSlowWork(client, role);
  const { rows: [here] } = await client.query<{ name: string }>("select current_database() as name");
  await openDatabase(client, here!.name);
  keep(passwords);
  await client.query("commit");
  return passwords;
}
