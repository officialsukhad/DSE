/**
 * Database commands: `bootstrap`, `migrate` and `rehearse`. They refuse any other computer's database unless a person adds
 * `--hosted`, which asks for its address and then for a yes. `docs/operations/online-database.md` says when.
 */
import { rmSync, writeFileSync } from "node:fs";
import { bootstrap } from "./db/bootstrap.ts";
import { askForHostedUrl, withHostedClient } from "./db/hosted.ts";
import { migrate } from "./db/migrate.ts";
import { prepareHosted } from "./db/prepare-hosted.ts";
import { jobsRole, migratorRole, paymentsRole, readLocalDatabase, readLocalUrl, requestRole, signInRole, targetLabel } from "./db/settings.ts";

const commands: Record<string, (isHosted: boolean) => Promise<void>> = {
  async bootstrap(isHosted) {
    if (isHosted) return bootstrapHosted();
    const local = readLocalDatabase(process.env);
    console.log(`Target: ${targetLabel(local.migration)}`);
    await bootstrap(local);
    console.log("The database and its roles are ready. Next: pnpm run db:migrate");
  },
  migrate: (isHosted) => runMigrations(false, isHosted),
  rehearse: (isHosted) => runMigrations(true, isHosted),
};

/** Git ignores it, and neither Next.js nor our commands read it. */
const passwordsFile = ".env.hosted";
const settingOf: Record<string, string> = { [migratorRole]: "RELEASE_DATABASE_URL", [requestRole]: "DATABASE_URL", [signInRole]: "AUTH_DATABASE_URL", [paymentsRole]: "PAYMENTS_DATABASE_URL", [jobsRole]: "JOBS_DATABASE_URL" };

async function bootstrapHosted() {
  // Made first, so that no password is lost. It fails if there is one already.
  try {
    writeFileSync(passwordsFile, "", { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`${passwordsFile} is still here from the last time. Put its addresses where they belong and delete it, then run this again.`);
  }
  let isKept = false;
  try {
    const url = await askForHostedUrl("Make the roles of the site in it?", "administrator");
    const passwords = await withHostedClient(url, async (client) => prepareHosted(client, (made) => {
      const lines = [...made].map(([role, password]) => {
        const address = new URL(url);
        address.username = role;
        address.password = password;
        return `${settingOf[role]}=${address.href}\n`;
      });
      writeFileSync(passwordsFile, lines.join(""));
      isKept = lines.length > 0;
    }));
    console.log(passwords.size === 0 ? "All roles were there already, and keep their passwords." : `Made: ${[...passwords.keys()].join(", ")}`);
    if (isKept) console.log(`Their addresses are in ${passwordsFile}, with passwords. Type each one into the page where it belongs, then delete the file. Never send it to anybody.`);
    console.log("Next: pnpm run db:rehearse --hosted, then pnpm run db:migrate --hosted");
  } finally {
    if (!isKept) rmSync(passwordsFile, { force: true });
  }
}

async function runMigrations(rehearse: boolean, isHosted: boolean) {
  const url = isHosted
    ? await askForHostedUrl(rehearse ? "Try the new migrations in it, and undo them? The site may have to wait for some seconds." : "Change its tables? A live site is changed by the release job, not from here.")
    : readLocalUrl(process.env, "MIGRATION_DATABASE_URL", migratorRole);
  if (!isHosted) console.log(`Target: ${targetLabel(url)}`);
  const names = await migrate(url, { rehearse, ...(isHosted && { connect: withHostedClient }) });
  if (names.length === 0) console.log("Nothing new to apply.");
  for (const name of names) console.log(`${rehearse ? "Worked, then undone" : "Applied"}: ${name}`);
}

const [name = "", ...options] = process.argv.slice(2);
const command = commands[name];
try {
  if (!command) throw new Error(`Use one of: ${Object.keys(commands).join(", ")}`);
  if (options.some((option) => option !== "--hosted")) throw new Error("The only option is --hosted, for the online database");
  await command(options.length > 0);
} catch (error) {
  const { code, message } = error as NodeJS.ErrnoException;
  console.error(code === "ECONNREFUSED" ? "No database answered. Start Postgres first." : message);
  process.exitCode = 1;
}
