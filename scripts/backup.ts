/**
 * `make <new folder>` copies the database and the files. `restore <that folder> <new database> <new files folder>` brings
 * them back beside what is there, and compares them. `docs/operations/getting-data-back.md` says when and how.
 * They refuse any other computer's database unless a person adds `--hosted`, which asks for its address.
 */
import { bootstrap, withClient } from "./db/bootstrap.ts";
import { askForHostedUrl, withHostedClient } from "./db/hosted.ts";
import { migratorRole, readLocalDatabase, readLocalUrl, targetLabel } from "./db/settings.ts";
import { makeBackup, newFolder, restoreBackup } from "./backup/backup.ts";

const minutesSince = (at: number) => ((Date.now() - at) / 60_000).toFixed(1);

async function make(args: string[]) {
  const isHosted = args.includes("--hosted");
  const [folder, files, ...others] = args.filter((arg) => arg !== "--hosted");
  if (!folder || others.length > 0 || isHosted !== (files !== undefined)) {
    throw new Error("Give a new folder. With --hosted, also the folder where you have just copied the online files to, because this command never reads the online storage.");
  }
  const from = files ?? process.env.LOCAL_FILES_DIR;
  if (!from) throw new Error("LOCAL_FILES_DIR is missing, so the files cannot be copied");
  const target = await newFolder(folder);
  const url = isHosted ? await askForHostedUrl("Copy all of its data to this computer?") : readLocalUrl(process.env, "MIGRATION_DATABASE_URL", migratorRole);
  console.log(`Source: ${targetLabel(url)}`);
  const started = Date.now();
  const { takenAt, migration, database, files: copied } = await makeBackup({ url, files: from, folder: target, withClient: isHosted ? withHostedClient : withClient });
  console.log(`Copied ${Object.keys(database.tables).length} tables and ${Object.keys(copied).length} files, as they were at ${takenAt}, up to migration ${migration}. It took ${minutesSince(started)} minutes.`);
  console.log("This folder holds everybody's data. Keep it encrypted, away from this computer, and delete it when a newer one has been tried.");
}

async function restore(args: string[]) {
  const isHosted = args.includes("--hosted");
  const given = args.filter((arg) => arg !== "--hosted");
  const [folder, name] = given;
  const files = given[isHosted ? 1 : 2];
  if (!folder || !files || given.length !== (isHosted ? 2 : 3)) throw new Error("Give the backup's folder, the name of a new database, and a new folder for the files. With --hosted, leave the name out.");
  let url: URL;
  if (isHosted) url = await askForHostedUrl("Fill this empty database with the backup?");
  else {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(name!)) throw new Error("The new database's name may have small letters, digits and _");
    const local = readLocalDatabase(process.env);
    const isTaken = await withClient(local.admin, async (client) => (await client.query("select from pg_database where datname = $1", [name])).rowCount !== 0);
    if (isTaken) throw new Error("There is already a database with that name. Nothing was changed.");
    for (const each of [local.migration, local.runtime, local.signIn, local.payments, local.jobs]) each.pathname = `/${name}`;
    await bootstrap(local);
    url = local.migration;
  }
  const target = await newFolder(files);
  console.log(`Target: ${targetLabel(url)}`);
  const started = Date.now();
  const { manifest, problems } = await restoreBackup({ folder, url, files: target, withClient: isHosted ? withHostedClient : withClient });
  if (problems.length > 0) throw new Error(`It is back, but not the same. Do not use it.\n${problems.join("\n")}`);
  console.log(`Everything is back and the same as at ${manifest.takenAt}. It took ${minutesSince(started)} minutes. What was saved after that moment is not in it.`);
  console.log("Before anybody uses it, follow docs/operations/getting-data-back.md: some things have to be done again.");
}

const commands: Record<string, (args: string[]) => Promise<void>> = { make, restore };
const [name = "", ...args] = process.argv.slice(2);
try {
  const command = commands[name];
  if (!command) throw new Error(`Use one of: ${Object.keys(commands).join(", ")}`);
  await command(args);
} catch (error) {
  const { code, message } = error as NodeJS.ErrnoException;
  console.error(code === "ECONNREFUSED" ? "No database answered. Start Postgres first." : message);
  process.exitCode = 1;
}
