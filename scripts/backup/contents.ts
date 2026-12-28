import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Client } from "pg";

/** What a database and a folder of files hold, in few enough words to compare a copy with the original. None of it is about a person. */
export interface DatabaseContents {
  /** The number of rows of each table, and a sum over all that is in them. */
  readonly tables: Record<string, string>;
  /** Tables, row rules, functions, triggers and who may use them. */
  readonly rules: Record<string, string>;
  /** What each login may do. */
  readonly roles: Record<string, string>;
  /** In cents, by currency. */
  readonly money: Record<string, string>;
}

const ours = "('app', 'identity', 'migrations')";
/** Who may do what with it, always in the same order. */
const allowed = (list: string) => `coalesce((select string_agg(each::text, ' ' order by each::text) from unnest(${list}) each), '')`;
/** Postgres writes names of columns out that nobody gave, once a query was copied. They change nothing, so names are left out. */
const queryOf = (definition: string) => `md5(regexp_replace(${definition}, ' AS [a-z_0-9"]+', '', 'gi'))`;

export async function readDatabase(client: Client): Promise<DatabaseContents> {
  // So that times and numbers are written the same way everywhere.
  await client.query("set local timezone = 'UTC'; set local extra_float_digits = 1; set local search_path = ''; set local intervalstyle = 'postgres'; set local datestyle = 'ISO'");
  const list = async (query: string): Promise<Record<string, string>> => {
    const { rows } = await client.query<{ name: string; value: string }>(query);
    return Object.fromEntries(rows.map(({ name, value }) => [name, value] as const).sort(([one], [other]) => (one < other ? -1 : 1)));
  };
  const names = await list(`select format('%I.%I', nspname, relname) as name, '' as value from pg_catalog.pg_class join pg_catalog.pg_namespace space on space.oid = relnamespace where relkind in ('r', 'p') and nspname in ${ours}`);
  const tables: Record<string, string> = {};
  for (const name of Object.keys(names)) {
    const { rows } = await client.query<{ value: string }>(`select count(*) || ' rows, ' || coalesce(sum(hashtextextended(row::text, 0)::numeric), 0) as value from ${name} row`);
    tables[name] = rows[0]!.value;
  }
  const rules = await list(`
    select 'table ' || format('%I.%I', nspname, relname) as name, concat_ws(' ', relkind::text, 'rules:' || relrowsecurity, 'forced:' || relforcerowsecurity, 'owner:' || relowner::regrole, ${allowed("relacl")},
        (select md5(string_agg(concat_ws(' ', attname, format_type(atttypid, atttypmod), attnotnull, ${allowed("attacl")}), ',' order by attnum)) from pg_catalog.pg_attribute where attrelid = class.oid and attnum > 0 and not attisdropped),
        case when relkind = 'v' then ${queryOf("pg_get_viewdef(class.oid)")} end, array_to_string(reloptions, ',')) as value
      from pg_catalog.pg_class class join pg_catalog.pg_namespace space on space.oid = relnamespace where relkind in ('r', 'p', 'v', 'S') and nspname in ${ours}
    union all select 'index ' || format('%I.%I', nspname, class.relname), md5(pg_get_indexdef(class.oid)) from pg_catalog.pg_class class join pg_catalog.pg_namespace space on space.oid = relnamespace where relkind = 'i' and nspname in ${ours}
    union all select 'function ' || proc.oid::regprocedure, concat_ws(' ', ${queryOf("pg_get_functiondef(proc.oid)")}, 'owner:' || proowner::regrole, ${allowed("proacl")}) from pg_catalog.pg_proc proc join pg_catalog.pg_namespace space on space.oid = pronamespace where prokind in ('f', 'p') and nspname in ${ours}
    union all select 'trigger ' || tgrelid::regclass || ' ' || tgname, md5(pg_get_triggerdef(oid)) || ' ' || tgenabled::text from pg_catalog.pg_trigger where not tgisinternal
    union all select 'rule of rows ' || format('%I.%I', schemaname, tablename) || ' ' || policyname, md5(concat_ws(' ', permissive, roles, cmd, qual, with_check)) from pg_catalog.pg_policies
    union all select 'check ' || conrelid::regclass || ' ' || conname, md5(pg_get_constraintdef(con.oid)) || ' ' || convalidated from pg_catalog.pg_constraint con join pg_catalog.pg_namespace space on space.oid = connamespace where nspname in ${ours} and conrelid <> 0
    union all select 'schema ' || nspname, 'owner:' || nspowner::regrole || ' ' || ${allowed("nspacl")} from pg_catalog.pg_namespace where nspname in ${ours}
  `);
  const roles = await list(`select rolname as name, concat_ws(' ', 'super:' || rolsuper, 'skips row rules:' || rolbypassrls, 'makes roles:' || rolcreaterole, 'makes databases:' || rolcreatedb, 'copies:' || rolreplication, array_to_string(rolconfig, ',')) as value from pg_catalog.pg_roles where rolname like 'dse\\_%'`);
  const money = await list(`
    select 'orders ' || state as name, count(*) || ' of ' || sum(total_cents) as value from app.orders group by state
    union all select 'ledger ' || kind || ' ' || currency, count(*) || ' of ' || sum(amount_cents) from app.ledger_entries group by kind, currency
  `);
  return { tables, rules, roles, money };
}

/** Each file's path and the SHA-256 of its bytes. */
export async function readFiles(folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  const entries = await readdir(folder, { recursive: true, withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    // Nobody has sent a file yet.
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const paths = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
  for (const path of paths) {
    const hash = createHash("sha256");
    await pipeline(createReadStream(path), hash);
    found[path.slice(folder.length + 1).replaceAll("\\", "/")] = hash.digest("hex");
  }
  return found;
}

/** What is missing, new or different in a copy, by name only. */
export function differences(one: Record<string, string>, other: Record<string, string>): string[] {
  return [...new Set([...Object.keys(one), ...Object.keys(other)])].sort().filter((name) => one[name] !== other[name]).map((name) => (other[name] === undefined ? `${name} is missing` : one[name] === undefined ? `${name} is new` : `${name} is different`));
}
