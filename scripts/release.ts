/**
 * What the job that deploys runs, in this order: `approved` before production, `migrate`, then its own deployment, then `write` and `watch`.
 * Here an online database is only opened from that job. A person uses the commands with `--hosted`. `docs/operations/releasing.md` explains it.
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { withClient } from "./db/bootstrap.ts";
import { withHostedClient } from "./db/hosted.ts";
import { migrate } from "./db/migrate.ts";
import { isLocalHost, migratorRole, targetLabel } from "./db/settings.ts";
import { approverOf, pullBehind, type MergedPull, type PullReview } from "./release/approval.ts";
import { watchRelease, type WayBack } from "./release/watch.ts";

const migrationsFolder = "database/migrations";
/** A migration with this line says that the version before still works with the database after it. Without it, nothing goes back by itself. */
const compatibleLine = "-- The version before still works with this.";
const switches = { ai: "AI_ALLOWED", subscriptions: "SUBSCRIPTIONS", referrals: "REFERRALS", gifts: "GIFTS", groups: "GROUP_PLACES", schoolLicences: "SCHOOL_LICENCES", staffHelp: "STAFF_HELP" } as const;

function setting(name: string, shape: RegExp): string {
  const value = process.env[name];
  // Never the value: one of them is a password.
  if (!value || !shape.test(value)) throw new Error(`${name} is missing or wrong`);
  return value;
}

function database() {
  const url = URL.parse(setting("RELEASE_DATABASE_URL", /^postgres(ql)?:\/\//));
  if (!url || !/^\/\w+$/.test(url.pathname) || url.username !== migratorRole || !url.password) throw new Error(`RELEASE_DATABASE_URL must look like postgres://${migratorRole}:password@host/database`);
  const isLocal = isLocalHost(url);
  if (!isLocal && process.env.GITHUB_ACTIONS !== "true") throw new Error("That database is online. Only the release job on GitHub opens it.");
  // Options here could switch off the encryption check.
  url.search = "";
  console.log(`Database: ${targetLabel(url)}`);
  return { url, withClient: isLocal ? withClient : withHostedClient };
}

const deployment = () => setting("DEPLOYMENT_ID", /^[A-Za-z0-9._:-]{1,200}$/);

async function askGitHub<Reply>(path: string): Promise<Reply> {
  const response = await fetch(`${process.env.GITHUB_API_URL ?? "https://api.github.com"}/repos/${setting("GITHUB_REPOSITORY", /^[\w.-]+\/[\w.-]+$/)}${path}`, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${setting("GH_TOKEN", /^\S+$/)}`, "X-GitHub-Api-Version": "2022-11-28" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}, so nobody knows who approved this`);
  return (await response.json()) as Reply;
}

const commands: Record<string, () => Promise<void>> = {
  async approved() {
    const sha = setting("RELEASE_SHA", /^[0-9a-f]{40}$/);
    const pull = pullBehind(await askGitHub<MergedPull[]>(`/commits/${sha}/pulls?per_page=100`), sha);
    if (!pull) throw new Error("This commit did not come to main through a pull request");
    const reviews: PullReview[] = [];
    for (let page = 1; ; page += 1) {
      const next = await askGitHub<PullReview[]>(`/pulls/${pull.number}/reviews?per_page=100&page=${page}`);
      reviews.push(...next);
      if (next.length < 100) break;
    }
    const approver = approverOf(pull, reviews);
    if (!approver) throw new Error(`The other partner has not approved the last commit of pull request ${pull.number}`);
    console.log(`Approved by ${approver} in pull request ${pull.number}.`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `by=${approver}\n`);
  },

  async migrate() {
    const { url, withClient: connect } = database();
    const names = await migrate(url, { connect });
    console.log(names.length > 0 ? `Applied: ${names.join(", ")}` : "Nothing new to apply.");
  },

  async write() {
    const { url, withClient: connect } = database();
    const isOn = Object.entries(switches).map(([key, name]) => ({ key, isOn: process.env[name] === "true" }));
    // No company that takes real money is connected in the code yet.
    const known = JSON.stringify([{ key: "livePayments", isOn: process.env.LIVE_PAYMENTS === "true" }, ...isOn]);
    const compatible = readdirSync(migrationsFolder).filter((name) => name.endsWith(".sql") && readFileSync(join(migrationsFolder, name), "utf8").split(/\r?\n/).includes(compatibleLine)).map((name) => name.slice(0, -".sql".length));
    await connect(url, (client) => client.query("select app.write_release($1, $2, $3, $4, $5)", [setting("RELEASE_SHA", /^[0-9a-f]{40}$/), deployment(), process.env.APPROVED_BY || null, known, compatible]));
    console.log("The release is written down.");
  },

  async watch() {
    const { url, withClient: connect } = database();
    const origin = setting("APP_ORIGIN", /^https?:\/\/[^/]+$/);
    const looksWell = async (path: string) => (await fetch(`${origin}${path}`, { signal: AbortSignal.timeout(10_000), redirect: "error", headers: { "Cache-Control": "no-cache" } })).ok;
    const result = await watchRelease({
      isWell: async () => (await looksWell("/api/v1/health")) && (await looksWell("/en")) && (await looksWell("/api/v1/courses?locale=en")),
      claim: () => connect(url, async (client) => {
        const { rows } = await client.query<{ outcome: WayBack["outcome"]; deployment_id: string; sha: string }>("select * from app.claim_way_back($1, true)", [deployment()]);
        const { outcome, deployment_id: deploymentId, sha } = rows[0]!;
        return outcome === "goBack" ? { outcome, deploymentId, sha } : { outcome };
      }),
      goBackTo,
      tell: (words) => {
        console.error(words);
        // The workflow opens an issue with these words that names both people.
        if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `words=${words}\n`);
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${words}\n`);
      },
      wait: (ms) => wait(ms),
    }, process.env.WATCH_SECONDS ? { minutes: 1, everySeconds: Number(process.env.WATCH_SECONDS), failsInARow: 3 } : undefined);
    if (result === "well") console.log("The new version passed its first 15 minutes. A person still looks at it now.");
    else process.exitCode = 1;
  },
};

/** `GO_BACK_COMMAND` is the hosting's own command for this. The version to put back becomes its last word. */
async function goBackTo(deploymentId: string): Promise<void> {
  const [command, ...args] = setting("GO_BACK_COMMAND", /^\S+( \S+)*$/).split(" ");
  const { status } = spawnSync(command!, [...args, deploymentId], { stdio: ["ignore", "ignore", "inherit"] });
  if (status !== 0) throw new Error("The version before could not be put back");
}

try {
  const command = commands[process.argv[2] ?? ""];
  if (!command) throw new Error(`Use one of: ${Object.keys(commands).join(", ")}`);
  await command();
} catch (error) {
  const { code, message } = error as NodeJS.ErrnoException;
  console.error(code === "ECONNREFUSED" ? "No database answered." : message);
  process.exitCode = 1;
}
