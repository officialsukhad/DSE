import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { Client } from "pg";
import { isLocalHost, migratorRole, ourRoles, targetLabel } from "./settings.ts";

/** Whose address is asked for: the role that owns the tables, or the owner of an online database that has no roles of ours yet. */
export type HostedLogin = "migrator" | "administrator";

/**
 * Asks for the address of the online database, then this question, which needs a yes. The address holds a password, so it is typed for each
 * use instead of being kept in a file or in the shell's history, and it is neither shown nor repeated in an error.
 */
export async function askForHostedUrl(question: string, login: HostedLogin = "migrator"): Promise<URL> {
  let isHidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!isHidden) process.stdout.write(chunk as Buffer);
      done();
    },
  });
  const prompt = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  const lines = prompt[Symbol.asyncIterator]();
  const readLine = async () => ((await lines.next()).value ?? "").trim();
  try {
    console.log(`Paste the online database's address for ${login === "migrator" ? migratorRole : "its administrator"}, then press Enter. It is not shown.`);
    isHidden = true;
    const url = readHostedUrl(await readLine(), login);
    isHidden = false;
    console.log(`Target: ${targetLabel(url)}. This is not your computer.`);
    console.log(`${question} Type yes to go on.`);
    if ((await readLine()) !== "yes") throw new Error("Nothing was changed.");
    return url;
  } finally {
    prompt.close();
  }
}

function readHostedUrl(value: string, login: HostedLogin): URL {
  const url = URL.parse(value);
  if (!url || !/^postgres(ql)?:$/.test(url.protocol) || !/^\/\w+$/.test(url.pathname) || !url.password) {
    throw new Error("The address must look like postgres://user:password@host/database");
  }
  if (isLocalHost(url)) throw new Error("That database is on this computer. Run the command without --hosted.");
  if (login === "migrator" && url.username !== migratorRole) throw new Error(`The address must use the ${migratorRole} role`);
  if (login === "administrator" && ourRoles.includes(url.username)) throw new Error("The address must use the administrator that the hosting company made, not a role of ours");
  // Options here could switch off the encryption check below.
  url.search = "";
  return url;
}

export async function withHostedClient<Result>(url: URL, run: (client: Client) => Promise<Result>): Promise<Result> {
  const client = new Client({ connectionString: url.href, ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 15_000 });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}
