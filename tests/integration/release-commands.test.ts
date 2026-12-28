import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";
import { startServer, type TestServer } from "./browser";

let server: TestServer;
let folder: string;
let site: Server;
let origin: string;
let isWell = true;

beforeAll(async () => {
  server = await startServer();
  folder = mkdtempSync(join(tmpdir(), "dse-release-"));
  site = createServer((_, response) => void response.writeHead(isWell ? 200 : 500).end("{}"));
  await new Promise<void>((done) => void site.listen(0, done));
  origin = `http://localhost:${(site.address() as AddressInfo).port}`;
  // It stands in for the hosting: it writes down which version is live.
  writeFileSync(join(folder, "hosting.mjs"), `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(join(folder, "live.txt"))}, process.argv.at(-1) + "\\n");`);
});
afterAll(async () => {
  site?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
  await server?.stop();
});

/** Runs the real command, as the release job does. */
async function run(command: string, deployment: string, changes: Record<string, string> = {}) {
  const env = { ...process.env, RELEASE_DATABASE_URL: server.database.migration.href, RELEASE_SHA: deployment.at(-1)!.repeat(40), DEPLOYMENT_ID: deployment, APP_ORIGIN: origin, WATCH_SECONDS: "0.05", GO_BACK_COMMAND: `${process.execPath} ${join(folder, "hosting.mjs")}`, GITHUB_ACTIONS: "", GITHUB_OUTPUT: join(folder, "output.txt"), GIFTS: "true", ...changes };
  try {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, ["scripts/release.ts", command], { env });
    return { worked: true, output: stdout + stderr };
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string };
    return { worked: false, output: stdout + stderr };
  }
}
const states = async () => (await server.sql<{ line: string }>("select deployment_id || ' ' || state || ' ' || was_automatic as line from app.releases order by deployed_at")).map(({ line }) => line);
const live = () => readFileSync(join(folder, "live.txt"), "utf8").trim().split("\n");

it("writes releases down, and brings a bad one back once, also when two jobs look", async () => {
  expect(await run("migrate", "made-up-a")).toMatchObject({ worked: true, output: expect.stringContaining("Nothing new") });
  expect((await run("write", "made-up-a")).worked).toBe(true);
  expect((await run("write", "made-up-b")).worked).toBe(true);
  const [first] = await server.sql<{ switches: unknown }>("select record -> 'switches' as switches from app.releases order by deployed_at limit 1");
  expect(first!.switches).toContainEqual({ key: "gifts", isOn: true });
  expect(first!.switches).toContainEqual({ key: "livePayments", isOn: false });

  isWell = false;
  const both = await Promise.all([run("watch", "made-up-b"), run("watch", "made-up-b")]);
  expect(both.map(({ worked }) => worked)).toEqual([false, false]);
  expect(live()).toEqual(["made-up-a"]);
  expect(await states()).toEqual(["made-up-a live false", "made-up-b rolledBack true"]);
  expect(readFileSync(join(folder, "output.txt"), "utf8")).toContain("Nothing more is tried");

  // The version before is watched as well. It has nothing to go back to.
  expect((await run("watch", "made-up-a")).output).toContain("none before it");
  expect(live()).toEqual(["made-up-a"]);
}, 60_000);

it("never opens an online database from somebody's computer, and never says the password", async () => {
  const refused = await run("migrate", "made-up-c", { RELEASE_DATABASE_URL: "postgres://dse_migrator:made-up-secret@db.example.invalid/dse" });
  expect(refused).toMatchObject({ worked: false, output: expect.stringContaining("Only the release job") });
  expect(refused.output).not.toContain("made-up-secret");
  expect((await run("write", "made-up-c", { RELEASE_SHA: "abc" })).output).toContain("RELEASE_SHA is missing or wrong");
  expect((await run("migrate", "made-up-c", { RELEASE_DATABASE_URL: server.database.runtime.href })).output).toContain("dse_migrator");
});

it("asks GitHub whether the other partner approved what goes to production", async () => {
  const sha = "c".repeat(40);
  const pull = { number: 9, merged_at: "2027-01-02T00:00:00Z", merge_commit_sha: sha, base: { ref: "main" }, head: { sha: "last" }, user: { login: "one" } };
  let reviews: object[] = [];
  let isDown = false;
  const asked: (string | undefined)[] = [];
  const github = createServer(({ url, headers }, response) => {
    asked.push(url, headers.authorization);
    response.writeHead(isDown ? 500 : 200).end(JSON.stringify(url!.includes("/reviews") ? reviews : [pull]));
  });
  await new Promise<void>((done) => void github.listen(0, done));
  const ask = () => run("approved", "made-up-c", { GITHUB_API_URL: `http://localhost:${(github.address() as AddressInfo).port}`, GITHUB_REPOSITORY: "made-up/site", GH_TOKEN: "made-up-token", RELEASE_DATABASE_URL: "" });
  try {
    expect(await ask()).toMatchObject({ worked: false, output: expect.stringContaining("has not approved the last commit of pull request 9") });
    reviews = [{ state: "APPROVED", commit_id: "last", user: { login: "two" } }];
    expect(await ask()).toMatchObject({ worked: true, output: expect.stringContaining("Approved by two") });
    expect(readFileSync(join(folder, "output.txt"), "utf8")).toContain("by=two");
    expect(asked).toContain(`/repos/made-up/site/commits/${sha}/pulls?per_page=100`);
    expect(asked).toContain("Bearer made-up-token");
    pull.merge_commit_sha = "d".repeat(40);
    expect(await ask()).toMatchObject({ worked: false, output: expect.stringContaining("did not come to main through a pull request") });
    isDown = true;
    const failed = await ask();
    expect(failed).toMatchObject({ worked: false, output: expect.stringContaining("GitHub answered 500") });
    expect(failed.output).not.toContain("made-up-token");
  } finally {
    github.close();
  }
});
