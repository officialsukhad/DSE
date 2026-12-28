import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import { withClient } from "../../scripts/db/bootstrap";
import { registerFully, startServer, type TestServer } from "./browser";
import { pdf, sendFile } from "./file-records";
import { addDocument, giveCourse, startCourse } from "./learning-records";
import { publicCourse, student } from "./order-records";
import { staffMember } from "./staff-people";

let server: TestServer;
let folder: string;
const newName = () => `${inject("databasePrefix")}${randomBytes(6).toString("hex")}`;

beforeAll(async () => {
  server = await startServer();
  folder = mkdtempSync(join(tmpdir(), "dse-backup-"));
  const tutor = await staffMember(server, "backup-tutor@example.invalid", "tutor");
  await registerFully(server, "backup-student@example.invalid", { firstName: "小明 \\ \"; drop" });
  const course = await startCourse(tutor, "backed-up");
  for (const words of ["one", "two", "three"]) await addDocument(tutor, course.id, words, { bytes: pdf(words) });
  // On its way in, and never checked.
  await sendFile(tutor.browser, { purpose: "document", bytes: pdf("four") });
  for (let count = 0; count < 3; count += 1) await giveCourse(server, await student(server), await publicCourse(server));
});
afterAll(async () => {
  if (folder) rmSync(folder, { recursive: true, force: true });
  await server?.stop();
});

/** Runs the real command, as `pnpm run backup:...` does. */
async function run(args: string[], changes: Record<string, string> = {}, typed = "") {
  const urls = { MIGRATION_DATABASE_URL: server.database.migration.href, DATABASE_URL: server.database.runtime.href, AUTH_DATABASE_URL: server.database.signIn.href, PAYMENTS_DATABASE_URL: server.database.payments.href, JOBS_DATABASE_URL: server.database.jobs.href };
  try {
    const command = promisify(execFile)(process.execPath, ["scripts/backup.ts", ...args], { env: { ...process.env, ...urls, LOCAL_FILES_DIR: server.files, ...changes } });
    command.child.stdin?.end(typed);
    return { worked: true, output: (await command).stdout };
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string };
    return { worked: false, output: stdout + stderr };
  }
}
const inside = (name: string) => {
  const url = new URL(server.database.admin);
  url.pathname = name;
  return url;
};

it("brings everything back in a new place, exactly as it was", async () => {
  const [copy, files, name] = [join(folder, "copy"), join(folder, "files"), newName()];
  const made = await run(["make", copy]);
  expect(made).toMatchObject({ worked: true });
  // Later changes are not in the copy, and do not disturb the comparison.
  await student(server);
  const back = await run(["restore", copy, name, files]);
  expect(back.output).toContain("the same as at");
  expect(back.worked).toBe(true);

  const counts = "select (select count(*)::integer from identity.users) as people, (select count(*)::integer from app.orders) as orders, (select sum(amount_cents)::integer from app.ledger_entries) as cents";
  const [now] = await server.sql<{ people: number; orders: number; cents: number }>(counts);
  await withClient(inside(name), async (client) => {
    const { rows } = await client.query(counts);
    expect(rows[0]).toEqual({ ...now, people: now!.people - 1 });
    expect((await client.query("select first_name from app.profiles where first_name like '小明%'")).rows).toEqual([{ first_name: "小明 \\ \"; drop" }]);
  });
  const kept = readdirSync(join(files, "kept"));
  expect(kept.length).toBeGreaterThanOrEqual(3);
  for (const file of kept) expect(readFileSync(join(files, "kept", file)).equals(readFileSync(join(server.files, "kept", file)))).toBe(true);
  // A row rule still hides everything from the site's own login, which is nobody yet.
  const site = new URL(server.database.runtime);
  site.pathname = name;
  await withClient(site, async (client) => {
    await expect(client.query("select * from app.orders")).rejects.toThrow("permission denied");
    await expect(client.query("select * from identity.users")).rejects.toThrow("permission denied");
  });

  // Not over what is there, neither a database nor files.
  expect((await run(["restore", copy, name, join(folder, "other")])).output).toContain("already a database");
  expect((await run(["make", copy])).output).toContain("not empty");
}, 90_000);

it("says that a damaged copy is damaged, before it writes anything", async () => {
  const copy = join(folder, "damaged");
  expect((await run(["make", copy])).worked).toBe(true);
  const [file] = readdirSync(join(copy, "files", "kept"));
  writeFileSync(join(copy, "files", "kept", file!), "spoilt");
  const name = newName();
  const files = join(folder, "damaged-files");
  const back = await run(["restore", copy, name, files]);
  expect(back).toMatchObject({ worked: false });
  expect(back.output).toContain("damaged");
  expect(readdirSync(files)).toEqual([]);
}, 60_000);

it("finds what is not the same", async () => {
  const copy = join(folder, "changed");
  expect((await run(["make", copy])).worked).toBe(true);
  const path = join(copy, "manifest.json");
  const manifest = JSON.parse(readFileSync(path, "utf8")) as { database: { tables: Record<string, string> } };
  manifest.database.tables["app.orders"] = "4 rows, 1";
  writeFileSync(path, JSON.stringify(manifest));
  const back = await run(["restore", copy, newName(), join(folder, "changed-files")]);
  expect(back).toMatchObject({ worked: false });
  expect(back.output).toContain("app.orders is different");
}, 60_000);

it("keeps to this computer, to new folders outside the project, and to people who may open them", async () => {
  expect((await run(["make", join(folder, "far")], { MIGRATION_DATABASE_URL: "postgres://dse_migrator:made-up-secret@db.example.invalid/dse" })).output).toMatch(/not on this computer/);
  expect((await run(["make", "backups"])).output).toContain("outside the project");
  expect(existsSync("backups")).toBe(false);
  const asked = await run(["make", join(folder, "hosted"), server.files, "--hosted"], {}, `${server.database.migration.href}\n`);
  expect(asked.output).toContain("without --hosted");
  expect(asked.output).not.toContain(decodeURIComponent(server.database.migration.password));
  const refused = await run(["make", join(folder, "declined"), server.files, "--hosted"], {}, "postgres://dse_migrator:made-up-secret@db.example.invalid/dse\nno\n");
  expect(refused.output).toContain("Nothing was changed");
  expect(refused.output).not.toContain("made-up-secret");
  if (process.platform !== "win32") expect(statSync(join(folder, "copy")).mode & 0o077).toBe(0);
});
