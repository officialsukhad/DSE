/**
 * Staff commands for whoever runs the server: `first-admin` and `reset-second-step`.
 * They refuse any other computer's database unless a person adds `--hosted`, which asks for its address.
 */
import type { Client } from "pg";
import { withClient } from "./db/bootstrap.ts";
import { askForHostedUrl, withHostedClient } from "./db/hosted.ts";
import { migratorRole, readLocalUrl, targetLabel } from "./db/settings.ts";

const commands: Record<string, (args: string[]) => Promise<void>> = {
  "first-admin": firstAdmin,
  "reset-second-step": resetSecondStep,
};

function readEmail(value: string | undefined): string {
  if (!value || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error("Give the person's email first");
  return value.toLowerCase();
}

function connect() {
  const url = readLocalUrl(process.env, "MIGRATION_DATABASE_URL", migratorRole);
  console.log(`Target: ${targetLabel(url)}`);
  return url;
}

async function firstAdmin([typed, option, ...others]: string[]) {
  const email = readEmail(typed);
  const isHosted = option === "--hosted";
  if (others.length > 0 || (option !== undefined && !isHosted)) throw new Error("Give only the email, and --hosted for the online database");
  const create = async (client: Client) => {
    const { rows } = await client.query<{ outcome: string }>("select app.create_first_super_admin($1) as outcome", [email]);
    return rows[0]!.outcome;
  };
  const outcome = isHosted ? await withHostedClient(await askForHostedUrl(`Make ${email} its first Super admin?`), create) : await withClient(connect(), create);
  if (outcome === "exists") throw new Error("There is already a Super admin. They can invite others on the Staff page.");
  console.log(
    outcome === "granted"
      ? "Done. That account is now a Super admin from its next sign-in, which sets up the second step."
      : "Done. That email has no account yet. Open /recover within 7 days, enter it, and set a password. No email was sent about this.",
  );
}

async function resetSecondStep([typed, ...others]: string[]) {
  const email = readEmail(typed);
  const isHosted = others.includes("--hosted");
  const words = others.filter((word) => word !== "--hosted");
  // A mistyped option must not become part of the reason, and then act on the other database.
  if (words.some((word) => word.startsWith("--"))) throw new Error("The only option is --hosted, for the online database");
  const reason = words.join(" ").trim();
  if (!reason || reason.length > 500) throw new Error("Give a reason after the email, of up to 500 characters. It is kept in the audit record.");
  const reset = async (client: Client) => {
    const { rows } = await client.query<{ done: boolean }>("select app.reset_second_step($1, $2) as done", [email, reason]);
    return rows[0]!.done;
  };
  const isReset = isHosted ? await withHostedClient(await askForHostedUrl(`Take the authenticator app and backup codes away from ${email}, and sign them out? Be sure that it is really them who asked.`), reset) : await withClient(connect(), reset);
  if (!isReset) throw new Error("No account with that email has a second step");
  console.log("Done. They are signed out everywhere, and set up a new second step at their next sign-in. No email was sent, so tell them.");
}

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
