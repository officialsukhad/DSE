/** Local database commands: `bootstrap`, `migrate` and `rehearse`. They refuse any other computer's database. */
import { bootstrap } from "./db/bootstrap.ts";
import { migrate } from "./db/migrate.ts";
import { migratorRole, readLocalDatabase, readLocalUrl, targetLabel } from "./db/settings.ts";

const commands: Record<string, () => Promise<void>> = {
  async bootstrap() {
    const local = readLocalDatabase(process.env);
    console.log(`Target: ${targetLabel(local.migration)}`);
    await bootstrap(local);
    console.log("The database and its roles are ready. Next: pnpm run db:migrate");
  },
  migrate: () => runMigrations(false),
  rehearse: () => runMigrations(true),
};

async function runMigrations(rehearse: boolean) {
  const url = readLocalUrl(process.env, "MIGRATION_DATABASE_URL", migratorRole);
  console.log(`Target: ${targetLabel(url)}`);
  const names = await migrate(url, { rehearse });
  if (names.length === 0) console.log("Nothing new to apply.");
  for (const name of names) console.log(`${rehearse ? "Worked, then undone" : "Applied"}: ${name}`);
}

const command = commands[process.argv[2] ?? ""];
try {
  if (!command) throw new Error(`Use one of: ${Object.keys(commands).join(", ")}`);
  await command();
} catch (error) {
  const { code, message } = error as NodeJS.ErrnoException;
  console.error(code === "ECONNREFUSED" ? "No database answered. Start Postgres first." : message);
  process.exitCode = 1;
}
