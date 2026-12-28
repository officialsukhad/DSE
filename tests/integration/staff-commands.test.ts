import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Browser, errorOf, password, registerFully, startServer, type TestServer } from "./browser";
import { idOf, recover, staffMember } from "./staff-people";

let server: TestServer;

beforeAll(async () => {
  server = await startServer();
});
afterAll(() => server?.stop());

/** Runs the real command, as `pnpm run staff:...` does. */
async function run(args: string[], url = server.database.migration.href, typed = "") {
  try {
    const env = { ...process.env, MIGRATION_DATABASE_URL: url };
    const command = promisify(execFile)(process.execPath, ["scripts/staff.ts", ...args], { env });
    command.child.stdin?.end(typed);
    const { stdout } = await command;
    return { worked: true, output: stdout };
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string };
    return { worked: false, output: stdout + stderr };
  }
}
const admins = () =>
  server.sql("select email from app.workspace_access join identity.users on id = person_id where workspace = 'admin'");
const lastAudit = async () => (await server.sql("select * from app.audit_events order by id desc limit 1"))[0];

describe("staff:first-admin", () => {
  it("invites a new person, and a corrected email replaces a mistyped one", async () => {
    expect(await run(["first-admin", "Mistyped@example.invalid"])).toMatchObject({ worked: true });
    const { output } = await run(["first-admin", "First@example.invalid"]);
    expect(output).toContain("/recover");
    expect(await server.sql("select email from app.staff_invitations where ended_at is null")).toEqual([
      { email: "first@example.invalid" },
    ]);
    expect((await recover(server, "first@example.invalid")).status).toBe(204);
    expect(await admins()).toEqual([{ email: "first@example.invalid" }]);
    const viewer = await new Browser().viewer("POST /auth/sign-in", { email: "first@example.invalid", password });
    expect(viewer).toMatchObject({ nextStep: "setUpSecondStep" });
  });

  it("refuses once there is a Super admin", async () => {
    await registerFully(server, "second@example.invalid");
    const refused = await run(["first-admin", "second@example.invalid"]);
    expect(refused).toMatchObject({ worked: false });
    expect(refused.output).toContain("already a Super admin");
    expect(await admins()).toHaveLength(1);
  });

  it("gives access to an existing account, whatever other access it has", async () => {
    await server.sql("delete from app.workspace_access where workspace = 'admin'");
    expect(await run(["first-admin", "second@example.invalid"])).toMatchObject({ worked: true });
    expect(await admins()).toEqual([{ email: "second@example.invalid" }]);
    expect(await lastAudit()).toMatchObject({ actor_id: null, action: "staff.granted", workspaces_after: ["admin"] });
  });
});

describe("staff:reset-second-step", () => {
  const email = "locked-out@example.invalid";

  it("needs a reason and an account that has a second step", async () => {
    await server.sql("delete from identity.attempts");
    const { browser } = await staffMember(server, email, "tutor");
    expect((await run(["reset-second-step", email])).output).toContain("reason");
    expect((await run(["reset-second-step", "nobody@example.invalid", "x"])).output).toContain("No account");
    expect(await browser.viewer()).not.toBeNull();
  });

  it("signs them out, and they set up a new one after their password", async () => {
    expect(await run(["reset-second-step", email, "Lost", "phone"])).toMatchObject({ worked: true });
    expect(await lastAudit()).toMatchObject({
      actor_id: null,
      action: "staff.secondStepReset",
      subject_id: await idOf(server, email),
      reason: "Lost phone",
    });
    const browser = new Browser();
    expect(await browser.viewer("POST /auth/sign-in", { email, password })).toMatchObject({ nextStep: "setUpSecondStep" });
    // The password alone still opens nothing.
    expect((await errorOf(await browser.send("GET /account"))).code).toBe("SECOND_STEP_REQUIRED");
    expect(await server.sql("select from identity.backup_codes")).toEqual([]);
  });
});

it("both refuse a database on another computer, and never print a password", async () => {
  const url = "postgres://dse_migrator:made-up-password@database.invalid:5432/dse";
  for (const args of [["first-admin", "a@example.invalid"], ["reset-second-step", "a@example.invalid", "x"]]) {
    const { worked, output } = await run(args, url);
    expect(worked).toBe(false);
    expect(output).toContain("not on this computer");
    expect(output).not.toContain("made-up-password");
  }
});

describe("staff:first-admin --hosted", () => {
  const email = "hosted@example.invalid";
  const hosted = "postgres://dse_migrator:made-up-password@database.invalid/dse?sslmode=require";
  const ask = (...lines: string[]) => run(["first-admin", email, "--hosted"], undefined, lines.map((line) => `${line}\n`).join(""));

  it.each([
    ["this computer", () => server.database.migration.href, "without --hosted"],
    ["another login", () => hosted.replace("dse_migrator", "neondb_owner"), "dse_migrator"],
    ["something else", () => "made-up-password", "must look like"],
    ["nothing", () => "", "must look like"],
  ])("refuses the address of %s", async (_, address, reason) => {
    const { worked, output } = await ask(address(), "yes");
    expect(worked).toBe(false);
    expect(output).toContain(reason);
    expect(output).not.toContain("made-up-password");
  });

  it("names the target and the email, and does nothing without a yes", async () => {
    for (const answers of [["no"], []]) {
      const { worked, output } = await ask(hosted, ...answers);
      expect(worked).toBe(false);
      expect(output).toContain("database.invalid/dse as dse_migrator");
      expect(output).toContain(email);
      expect(output).toContain("Nothing was changed");
      expect(output).not.toContain("made-up-password");
    }
  });

  it("connects only after a yes, and never prints the password", async () => {
    const { worked, output } = await ask(hosted, "yes");
    expect(worked).toBe(false);
    expect(output).not.toContain("Nothing was changed");
    expect(output).not.toContain("made-up-password");
  });

  it("refuses an option it does not know", async () => {
    expect((await run(["first-admin", email, "--online"])).output).toContain("--hosted");
  });
});

describe("--hosted for the other commands", () => {
  const made = "postgres://neondb_owner:made-up-password@database.invalid/dse?sslmode=require";
  const ours = made.replace("neondb_owner", "dse_migrator");
  async function runIn(folder: string, script: string, args: string[], ...lines: string[]) {
    try {
      const command = promisify(execFile)(process.execPath, [join(process.cwd(), "scripts", script), ...args], { cwd: folder });
      command.child.stdin?.end(lines.map((line) => `${line}\n`).join(""));
      const { stdout, stderr } = await command;
      return { worked: true, output: stdout + stderr };
    } catch (error) {
      const { stdout, stderr } = error as { stdout: string; stderr: string };
      return { worked: false, output: stdout + stderr };
    }
  }
  let folder: string;
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "dse-hosted-"));
  });
  afterAll(() => rmSync(folder, { recursive: true }));

  it.each([
    ["db.ts", ["bootstrap", "--hosted"], made, ours],
    ["db.ts", ["migrate", "--hosted"], ours, made],
    ["db.ts", ["rehearse", "--hosted"], ours, made],
    ["staff.ts", ["reset-second-step", "a@example.invalid", "Lost", "phone", "--hosted"], ours, made],
  ])("%s %s names the target, needs a yes and the right login, and never prints the password", async (script, args, right, wrong) => {
    const refused = await runIn(folder, script, args, right, "no");
    expect(refused).toMatchObject({ worked: false, output: expect.stringContaining("Nothing was changed") });
    expect(refused.output).toContain("database.invalid/dse as");
    expect((await runIn(folder, script, args, wrong, "yes")).output).toContain("The address must use the");
    const unreachable = await runIn(folder, script, args, right, "yes");
    expect(unreachable.worked).toBe(false);
    expect(unreachable.output).not.toContain("Nothing was changed");
    for (const { output } of [refused, unreachable]) expect(output).not.toContain("made-up-password");
    // The file for the new passwords goes again when nothing was made.
    expect(readdirSync(folder)).toEqual([]);
  });

  it("keeps a file with passwords that nobody has used yet, and refuses a mistyped option", async () => {
    writeFileSync(join(folder, ".env.hosted"), "kept");
    expect((await runIn(folder, "db.ts", ["bootstrap", "--hosted"], made, "yes")).output).toContain("still here from the last time");
    expect(readFileSync(join(folder, ".env.hosted"), "utf8")).toBe("kept");
    rmSync(join(folder, ".env.hosted"));
    expect((await runIn(folder, "db.ts", ["migrate", "--hostd"])).output).toContain("The only option is --hosted");
    expect((await runIn(folder, "staff.ts", ["reset-second-step", "a@example.invalid", "Lost", "--hostd"])).output).toContain("The only option is --hosted");
  });
});
