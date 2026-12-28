import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Client } from "pg";
import { isLocalHost } from "../db/settings.ts";
import { differences, readDatabase, readFiles, type DatabaseContents } from "./contents.ts";

/** Connects, runs this and closes. Local and hosted databases do it in different ways. */
export type WithClient = <Result>(url: URL, run: (client: Client) => Promise<Result>) => Promise<Result>;

export interface Manifest {
  /** When the picture of the database was taken. What was saved later is not in it. */
  readonly takenAt: string;
  /** The last migration, so that the code that fits it can be found. */
  readonly migration: string | null;
  readonly postgres: string;
  readonly database: DatabaseContents;
  readonly files: Record<string, string>;
}

const names = { database: "database.dump", files: "files", manifest: "manifest.json" } as const;

/** A new folder that only this person can open. Never in the project, where it could be committed. */
export async function newFolder(typed: string): Promise<string> {
  const folder = resolve(typed);
  const fromHere = relative(process.cwd(), folder);
  if (fromHere === "" || !/^(\.\.|[A-Za-z]:)/.test(fromHere)) throw new Error("Choose a folder outside the project, because it will hold everybody's data");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  if ((await readdir(folder)).length > 0) throw new Error("That folder is not empty. Choose a new one.");
  return folder;
}

/** Postgres's own tools. The password goes with the environment, which other people on this computer cannot list. */
function tool(name: "pg_dump" | "pg_restore", url: URL, args: readonly string[]) {
  const child = spawn(name, [...args], {
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      PGHOST: url.hostname.replace(/^\[|\]$/g, ""), PGPORT: url.port || "5432", PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1),
      ...(isLocalHost(url) ? { PGSSLMODE: "disable" } : { PGSSLMODE: "verify-full", PGSSLROOTCERT: "system" }),
    },
  });
  let said = "";
  child.stderr.on("data", (chunk) => (said += String(chunk)));
  const ended = new Promise<void>((done, fail) => {
    child.once("error", (error: NodeJS.ErrnoException) => fail(error.code === "ENOENT" ? new Error(`${name} was not found. Install Postgres's own tools, of the database's version or newer, and add them to PATH.`) : error));
    // Its words can repeat a line of data, so only the first line is shown, which names the step.
    child.once("close", (code) => (code === 0 ? done() : fail(new Error(`${name} stopped: ${said.split("\n")[0]!.slice(0, 300)}`))));
  });
  // Whoever waits for it sees the failure. Until then it is not a surprise.
  ended.catch(() => undefined);
  return { child, ended };
}

/** One picture of the database, and then the files. A file is saved before its row says so, so each file that a row names is there. */
export async function makeBackup({ url, files, folder, withClient }: { url: URL; files: string; folder: string; withClient: WithClient }): Promise<Manifest> {
  const picture = await withClient(url, async (client) => {
    await client.query("begin isolation level repeatable read read only");
    const { rows } = await client.query<{ snapshot: string; taken: Date; postgres: string; migration: string | null }>(
      "select pg_export_snapshot() as snapshot, now() as taken, current_setting('server_version') as postgres, (select max(name) from migrations.applied) as migration");
    const { snapshot, taken, postgres, migration } = rows[0]!;
    // The copy and what is counted here are of the same moment, whatever is saved in between.
    const { child, ended } = tool("pg_dump", url, ["--format=custom", "--schema=app", "--schema=identity", "--schema=migrations", `--snapshot=${snapshot}`]);
    child.stdin.end();
    await Promise.all([pipeline(child.stdout, createWriteStream(join(folder, names.database), { mode: 0o600 })), ended]);
    return { takenAt: taken.toISOString(), postgres, migration, database: await readDatabase(client) };
  });
  // What is on its way in was not checked yet, and nobody can use it.
  const kept = join(folder, names.files);
  await mkdir(kept);
  for (const part of ["kept", "videos", "copies"]) await cp(join(files, part), join(kept, part), { recursive: true, preserveTimestamps: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  const manifest = { ...picture, files: await readFiles(kept) };
  await writeFile(join(folder, names.manifest), JSON.stringify(manifest, null, 1), { mode: 0o600 });
  return manifest;
}

/** Into a database without our tables, and a new folder. Returns what is not the same as when the backup was made. */
export async function restoreBackup({ folder, url, files, withClient }: { folder: string; url: URL; files: string; withClient: WithClient }): Promise<{ manifest: Manifest; problems: string[] }> {
  const manifest = JSON.parse(await readFile(join(folder, names.manifest), "utf8")) as Manifest;
  // Spoilt while it was kept: found before anything is written.
  const spoilt = differences(manifest.files, await readFiles(join(folder, names.files)));
  if (spoilt.length > 0) throw new Error(`The backup itself is damaged: ${spoilt.slice(0, 5).join(", ")}`);
  await withClient(url, async (client) => {
    const { rows } = await client.query<{ exists: boolean }>("select exists (select from pg_catalog.pg_namespace where nspname in ('app', 'identity', 'migrations')) as exists");
    if (rows[0]!.exists) throw new Error("That database is not empty. Nothing was changed.");
    const roles = await client.query<{ name: string }>("select rolname as name from pg_catalog.pg_roles");
    const missing = Object.keys(manifest.database.roles).filter((name) => !roles.rows.some((role) => role.name === name));
    if (missing.length > 0) throw new Error(`These logins are missing, so nothing was changed: ${missing.join(", ")}`);
  });
  const { child, ended } = tool("pg_restore", url, ["--exit-on-error", "--single-transaction", `--dbname=${url.pathname.slice(1)}`]);
  // When it stops, its own words say more than the broken pipe.
  await Promise.all([pipeline(createReadStream(join(folder, names.database)), child.stdin).catch(() => undefined), ended]);
  child.stdout.resume();
  await cp(join(folder, names.files), files, { recursive: true, preserveTimestamps: true });
  const database = await withClient(url, async (client) => {
    await client.query("analyze");
    await client.query("begin isolation level repeatable read read only");
    return readDatabase(client);
  });
  const problems = [
    ...(["tables", "rules", "roles", "money"] as const).flatMap((part) => differences(manifest.database[part], database[part])),
    ...differences(manifest.files, await readFiles(files)),
  ];
  return { manifest, problems };
}
