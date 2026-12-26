import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { withClient } from "../../scripts/db/bootstrap";
import { codeChallengeSchema } from "../../src/contracts/identity";
import { signedInWorkspaces } from "../../src/contracts/routes";
import {
  inviteStaffResponseSchema,
  staffMemberSchema,
  staffResponseSchema,
  staffWorkspaces,
  type StaffWorkspace,
} from "../../src/contracts/staff";
import { testUsers } from "../support/test-users";
import { waitForCode } from "../support/simulated-messages";
import {
  Browser,
  codesTo,
  errorOf,
  kindsTo,
  logLines,
  password,
  registerFully,
  registration,
  startServer,
  type TestServer,
} from "./browser";
import { finishAsStaff, idOf, recover, staffMember } from "./staff-people";

let server: TestServer;
let admin: Awaited<ReturnType<typeof staffMember>>;
let email: string;
let people = 0;

beforeAll(async () => {
  server = await startServer();
  admin = await staffMember(server, "admin@example.invalid", "admin");
});
afterAll(() => server?.stop());
beforeEach(async () => {
  email = `person-${++people}@example.invalid`;
  // Everyone here shares one phone and one network, which have limits.
  await server.sql("delete from identity.attempts");
  await server.sql("update identity.sessions set password_confirmed_at = now(), second_step_confirmed_at = now() where user_id = $1", [admin.id]);
});

const invitation = (changes: object = {}) => ({
  email,
  workspaces: ["tutor"] as StaffWorkspace[],
  reason: "A made-up reason",
  confirmExistingAccount: false,
  ...changes,
});
const invite = (changes: object = {}, options: { key?: string } = {}, browser = admin.browser) =>
  browser.send("POST /admin/staff/invitations", invitation(changes), options);
async function invited(changes: object = {}) {
  const response = await invite(changes);
  expect(response.status).toBe(200);
  return inviteStaffResponseSchema.parse(await response.json());
}
async function list(query = "?limit=100") {
  return staffResponseSchema.parse(await (await admin.browser.send("GET /admin/staff", undefined, { query })).json());
}
const listed = async (address = email) => (await list()).items.find((item) => item.email === address);
const change = (id: string, body: object, browser = admin.browser) =>
  browser.send("PUT /admin/staff/[id]/workspaces", { version: 1, reason: "A made-up reason", ...body }, { id });
const withdraw = (id: string) => admin.browser.send("DELETE /admin/staff/invitations/[id]", undefined, { id });
const accessOf = async (address = email) =>
  (
    await server.sql<{ workspace: string }>(
      "select workspace from app.workspace_access join identity.users on id = person_id where email = $1 order by 1",
      [address],
    )
  ).map(({ workspace }) => workspace);

interface Audit {
  actor_id: string | null;
  action: string;
  subject_id: string | null;
  workspaces_before: string[] | null;
  workspaces_after: string[] | null;
  reason: string | null;
  request_id: string | null;
}
const auditCount = async () => Number((await server.sql<{ n: string }>("select count(*) as n from app.audit_events"))[0]!.n);
const lastAudit = async () => (await server.sql<Audit>("select * from app.audit_events order by id desc limit 1"))[0]!;

describe("an invited person", () => {
  it("has no account until they set a password, then gets only the workspaces chosen", async () => {
    expect(await invited({ workspaces: ["tutor", "content"] })).toEqual({ outcome: "invited" });
    expect(kindsTo(server, email)).toEqual(["staffInvitation"]);
    expect(await server.sql("select from identity.users where email = $1", [email])).toEqual([]);
    expect(await listed()).toMatchObject({ kind: "invitation", workspaces: ["tutor", "content"] });

    expect((await recover(server, email)).status).toBe(204);
    expect(await accessOf()).toEqual(["content", "tutor"]);
    expect(await listed()).toMatchObject({ kind: "member", displayName: null, version: 1 });
    expect(await lastAudit()).toMatchObject({ action: "staff.joined", workspaces_after: ["content", "tutor"] });

    const browser = new Browser();
    const viewer = await browser.viewer("POST /auth/sign-in", { email, password });
    expect(viewer).toMatchObject({ nextStep: "setUpSecondStep", workspaces: [], permissions: [] });
    await finishAsStaff(server, browser, email);
    // Nothing was accepted or given for them.
    expect(await browser.viewer()).toMatchObject({ nextStep: "acceptTerms", workspaces: [] });
    await browser.viewer("POST /account/terms", registration(email).acceptedTerms);
    const { firstName, lastName, nameOrder, phone } = registration(email);
    await browser.send("PUT /account/details", { firstName, lastName, nameOrder, phone, confirmChanges: false });
    const sent = codeChallengeSchema.parse(await (await browser.send("POST /account/phone-code", { language: "en" })).json());
    await browser.viewer("POST /account/phone-code/confirm", { challengeId: sent.challengeId, code: codesTo(server, phone).at(-1) });
    const ready = await browser.viewer();
    expect(ready).toMatchObject({ nextStep: null, workspaces: ["content", "tutor"] });
    expect(ready!.permissions.sort()).toEqual([...testUsers.tutorAndContent.permissions].sort());
    expect(await listed()).toMatchObject({ displayName: "Tai Man Chan" });
  });

  it.each([
    ["withdrawn", async () => void (await withdraw((await listed())!.id))],
    ["expired", async () => void (await server.sql("update app.staff_invitations set expires_at = now() where email = $1", [email]))],
  ])("gets nothing once it is %s, and can still register as a student", async (_, end) => {
    await invited();
    await end();
    expect(await listed()).toBeUndefined();
    const visitor = new Browser();
    expect((await visitor.send("POST /auth/recovery", { email, language: "en" })).status).toBe(202);
    await wait(100);
    // Recovery does not know the email, and sends nothing.
    expect(codesTo(server, email)).toEqual([]);
    await registerFully(server, email);
    expect(await accessOf()).toEqual(["student"]);
  });

  it("gets nothing if it ends between the code and the password", async () => {
    await invited();
    const visitor = new Browser();
    const { challengeId } = codeChallengeSchema.parse(
      await (await visitor.send("POST /auth/recovery", { email, language: "en" })).json(),
    );
    const code = await waitForCode(server.messages, email);
    await withdraw((await listed())!.id);
    const reply = await visitor.send("POST /auth/recovery/confirm", { challengeId, code, newPassword: password });
    expect((await errorOf(reply)).code).toBe("CODE_INVALID");
    expect(await server.sql("select from identity.users where email = $1", [email])).toEqual([]);
  });

  it("joins once when two requests use the code at the same moment", async () => {
    await invited();
    const visitor = new Browser();
    const { challengeId } = codeChallengeSchema.parse(
      await (await visitor.send("POST /auth/recovery", { email, language: "en" })).json(),
    );
    const code = await waitForCode(server.messages, email);
    const replies = await Promise.all(
      [1, 2, 3].map(() => visitor.send("POST /auth/recovery/confirm", { challengeId, code, newPassword: password })),
    );
    expect(replies.map(({ status }) => status).sort()).toEqual([204, 422, 422]);
    expect(await listed()).toMatchObject({ kind: "member", version: 1 });
  });

  it("cannot be withdrawn after joining, and joining twice is not possible", async () => {
    await invited();
    const { id } = (await listed())!;
    await recover(server, email);
    expect((await errorOf(await withdraw(id))).code).toBe("CONFLICT");
    await server.sql("update identity.codes set created_at = created_at - interval '61 seconds'");
    // The second time is an ordinary recovery.
    expect((await recover(server, email)).status).toBe(204);
    expect(await listed()).toMatchObject({ version: 1 });
    expect(await lastAudit()).toMatchObject({ action: "account.recovered" });
  });
});

describe("inviting", () => {
  it("again replaces the open invitation", async () => {
    await invited();
    const first = (await listed())!;
    await invited({ workspaces: ["support"] });
    const second = (await listed())!;
    expect(second).toMatchObject({ workspaces: ["support"] });
    expect(second.id).not.toBe(first.id);
    expect(kindsTo(server, email)).toEqual(["staffInvitation", "staffInvitation"]);
    await recover(server, email);
    expect(await accessOf()).toEqual(["support"]);
  });

  it("lasts 7 days", async () => {
    await invited();
    const item = await listed();
    const left = item?.kind === "invitation" ? Date.parse(item.expiresAt) - Date.now() : 0;
    expect(left / 86_400_000).toBeCloseTo(7, 2);
  });

  it("with the same key sends one email, and refuses another body", async () => {
    const key = randomUUID();
    const before = await auditCount();
    const replies = await Promise.all([invite({}, { key }), invite({}, { key }), invite({}, { key })]);
    replies.push(await invite({}, { key }));
    for (const reply of replies) expect(await reply.json()).toEqual({ outcome: "invited" });
    expect(kindsTo(server, email)).toHaveLength(1);
    expect(await auditCount()).toBe(before + 1);
    expect((await errorOf(await invite({ workspaces: ["admin"] }, { key }))).code).toBe("CONFLICT");
  });

  it("leaves nothing when the email cannot be sent, and the same request can then succeed", async () => {
    const key = randomUUID();
    // A file where the folder was, so that nothing can be written.
    rmSync(server.messages, { recursive: true, force: true });
    writeFileSync(server.messages, "");
    expect((await errorOf(await invite({}, { key }))).code).toBe("PROVIDER_UNAVAILABLE");
    rmSync(server.messages);
    expect(await listed()).toBeUndefined();
    expect(await lastAudit()).toMatchObject({ action: "staff.invitationNotSent" });
    expect(await (await invite({}, { key })).json()).toEqual({ outcome: "invited" });
    expect(kindsTo(server, email)).toHaveLength(1);
  });

  it("ends an unfinished registration, so its password never opens the staff account", async () => {
    const stranger = new Browser();
    const { challengeId } = codeChallengeSchema.parse(
      await (await stranger.send("POST /auth/register", registration(email))).json(),
    );
    const code = await waitForCode(server.messages, email);
    await invited();
    const reply = await stranger.send("POST /auth/register/confirm", { challengeId, code });
    expect((await errorOf(reply)).code).toBe("CODE_INVALID");
    expect(await listed()).toMatchObject({ kind: "invitation" });
  });

  it("stops after 30 in an hour, counting questions about existing accounts", async () => {
    await registerFully(server, email);
    await server.sql("delete from identity.attempts");
    for (let i = 0; i < 30; i++) expect(await invited()).toMatchObject({ outcome: "needsConfirmation" });
    expect((await errorOf(await invite())).code).toBe("RATE_LIMITED");
  });
});

describe("someone who already has an account", () => {
  it("gets nothing until confirmed, then is told, signed out and asked for a second step", async () => {
    const browser = await registerFully(server, email);
    expect(await invited()).toEqual({ outcome: "needsConfirmation", displayName: "Tai Man Chan" });
    expect(await accessOf()).toEqual(["student"]);
    expect(await invited({ confirmExistingAccount: true })).toEqual({ outcome: "granted" });
    expect(await accessOf()).toEqual(["student", "tutor"]);
    await expect.poll(() => kindsTo(server, email)).toContain("staffAccessGiven");
    expect(await lastAudit()).toMatchObject({
      actor_id: admin.id,
      action: "staff.granted",
      subject_id: await idOf(server, email),
      workspaces_before: [],
      workspaces_after: ["tutor"],
      reason: "A made-up reason",
    });
    expect(await browser.viewer()).toBeNull();
    const next = await new Browser().viewer("POST /auth/sign-in", { email, password });
    expect(next).toMatchObject({ nextStep: "setUpSecondStep" });
  });

  it("keeps what they had when more is added, and stays signed in", async () => {
    const member = await staffMember(server, email, "tutor");
    expect(await invited({ workspaces: ["support"] })).toMatchObject({ outcome: "needsConfirmation" });
    await invited({ workspaces: ["support"], confirmExistingAccount: true });
    expect(await member.browser.viewer()).toMatchObject({ workspaces: ["support", "tutor"] });
    // Giving what they already have changes and records nothing.
    const before = await auditCount();
    expect(await invited({ workspaces: ["support"], confirmExistingAccount: true })).toEqual({ outcome: "granted" });
    expect(await auditCount()).toBe(before);
  });

  it("is not given access again by a repeat that arrives after it was removed", async () => {
    await registerFully(server, email);
    const key = randomUUID();
    await invite({ confirmExistingAccount: true }, { key });
    const { id } = (await listed())!;
    expect((await change(id, { workspaces: [] })).status).toBe(200);
    expect(await (await invite({ confirmExistingAccount: true }, { key })).json()).toEqual({ outcome: "granted" });
    expect(await accessOf()).toEqual(["student"]);
  });

  it("ends an open invitation by registering, or by changing an email to that address", async () => {
    await invited();
    await registerFully(server, email);
    expect(await accessOf()).toEqual(["student"]);
    expect(await listed()).toBeUndefined();

    const other = `new-${email}`;
    await invited({ email: other });
    const browser = await registerFully(server, `old-${email}`);
    const { challengeId } = codeChallengeSchema.parse(
      await (await browser.send("POST /account/email", { email: other, language: "en" })).json(),
    );
    const code = await waitForCode(server.messages, other);
    expect((await browser.send("POST /account/email/confirm", { challengeId, code })).status).toBe(204);
    expect(await listed(other)).toBeUndefined();
    await server.sql("update identity.codes set created_at = created_at - interval '61 seconds'");
    await recover(server, other);
    expect(await accessOf(other)).toEqual(["student"]);
  });

  it("never ends up with both an account and an open invitation, in any order", async () => {
    for (let round = 0; round < 8; round++) {
      await server.sql("delete from identity.attempts");
      const address = `race-${round}-${email}`;
      const visitor = new Browser();
      const { challengeId } = codeChallengeSchema.parse(
        await (await visitor.send("POST /auth/register", registration(address))).json(),
      );
      const code = await waitForCode(server.messages, address);
      const [confirmed, asked] = await Promise.all([
        visitor.send("POST /auth/register/confirm", { challengeId, code }),
        invite({ email: address }),
      ]);
      expect([200, 422]).toContain(confirmed.status);
      expect(asked.status).toBe(200);
      const item = await listed(address);
      expect(item === undefined).toBe(confirmed.status === 200);
      expect(await accessOf(address)).toEqual(confirmed.status === 200 ? ["student"] : []);
    }
  });
});

describe("changing and removing", () => {
  it("counts from the next request, in every session", async () => {
    const member = await staffMember(server, email, "tutor", "admin");
    const second = new Browser();
    for (const [name, value] of member.browser.cookies) second.cookies.set(name, value);
    expect((await second.send("GET /admin/staff")).status).toBe(200);

    const reply = await change(member.id, { workspaces: ["tutor"] });
    expect(staffMemberSchema.parse(await reply.json())).toMatchObject({ workspaces: ["tutor"], version: 2 });
    for (const browser of [member.browser, second]) {
      expect((await errorOf(await browser.send("GET /admin/staff"))).code).toBe("FORBIDDEN");
      expect(await browser.viewer()).toMatchObject({ workspaces: ["tutor"] });
    }
    await change(member.id, { workspaces: [], version: 2 });
    expect(await member.browser.viewer()).toMatchObject({ workspaces: [], permissions: [] });
    expect(await listed()).toBeUndefined();
    await expect.poll(() => kindsTo(server, email)).toEqual(expect.arrayContaining(["staffAccessChanged", "staffAccessRemoved"]));
  });

  it("never touches a Student workspace, and a request cannot name it", async () => {
    await registerFully(server, email);
    await invited({ confirmExistingAccount: true });
    const { id } = (await listed())!;
    expect((await change(id, { workspaces: ["student"] })).status).toBe(422);
    expect((await invite({ workspaces: ["student"] })).status).toBe(422);
    await change(id, { workspaces: [] });
    expect(await accessOf()).toEqual(["student"]);
  });

  it("refuses an old version, and accepts a repeat of what is already saved", async () => {
    const { id } = await staffMember(server, email, "tutor");
    expect((await change(id, { workspaces: ["support"] })).status).toBe(200);
    const before = await auditCount();
    expect(await (await change(id, { workspaces: ["support"] })).json()).toMatchObject({ version: 2 });
    expect(await auditCount()).toBe(before);
    expect((await errorOf(await change(id, { workspaces: ["finance"] }))).code).toBe("CONFLICT");
    expect(await accessOf()).toEqual(["support"]);
  });

  it("one of two changes at the same moment wins", async () => {
    const { id } = await staffMember(server, email, "tutor");
    const replies = await Promise.all([change(id, { workspaces: ["support"] }), change(id, { workspaces: ["finance"] })]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it("works only for staff", async () => {
    await registerFully(server, email);
    for (const id of [await idOf(server, email), randomUUID(), "made-up"]) {
      expect((await errorOf(await change(id, { workspaces: ["tutor"] }))).code).toBe("NOT_FOUND");
    }
    for (const id of [randomUUID(), "made-up"]) expect((await errorOf(await withdraw(id))).code).toBe("NOT_FOUND");
    expect(await accessOf()).toEqual(["student"]);
  });
});

describe("Super admins", () => {
  it("cannot change their own access, by either form", async () => {
    expect((await errorOf(await change(admin.id, { workspaces: [] }))).code).toBe("ACTION_FORBIDDEN");
    const own = { email: admin.email, workspaces: ["finance"] };
    for (const confirmExistingAccount of [false, true]) {
      expect((await errorOf(await invite({ ...own, confirmExistingAccount }))).code).toBe("ACTION_FORBIDDEN");
    }
    expect(await accessOf(admin.email)).toEqual(["admin"]);
  });

  it("who remove each other at the same moment leave exactly one", async () => {
    const other = await staffMember(server, email, "admin");
    for (let round = 0; round < 8; round++) {
      const replies = await Promise.all([
        change(other.id, { workspaces: ["tutor"], version: 1 }),
        change(admin.id, { workspaces: ["tutor"], version: 1 }, other.browser),
      ]);
      expect(replies.map(({ status }) => status).sort()).toEqual([200, 403]);
      const left = await server.sql("select from app.workspace_access where workspace = 'admin'");
      expect(left).toHaveLength(1);
      await server.sql("delete from app.workspace_access where person_id in ($1, $2)", [admin.id, other.id]);
      await server.sql("insert into app.workspace_access (person_id, workspace) values ($1, 'admin'), ($2, 'admin')", [admin.id, other.id]);
      await server.sql("update app.staff_members set version = 1");
    }
    await change(other.id, { workspaces: [] });
  });

  it.each([
    ["password_confirmed_at", "PASSWORD_REQUIRED"],
    ["second_step_confirmed_at", "SECOND_STEP_REQUIRED"],
  ])("need a recent %s to give or change access, but not to withdraw", async (column, code) => {
    const { id } = await staffMember(server, email, "tutor");
    const other = `other-${email}`;
    await invited({ email: other });
    await server.sql(`update identity.sessions set ${column} = now() - interval '11 minutes' where user_id = $1`, [admin.id]);
    expect((await errorOf(await invite({ email: `third-${email}` }))).code).toBe(code);
    expect((await errorOf(await change(id, { workspaces: [] }))).code).toBe(code);
    expect(await accessOf()).toEqual(["tutor"]);
    const open = (await listed(other))!;
    expect((await withdraw(open.id)).status).toBe(204);
    expect((await withdraw(open.id)).status).toBe(204);
    expect(await lastAudit()).toMatchObject({ action: "staff.invitationWithdrawn", workspaces_before: ["tutor"] });
  });

  it("must give a reason", async () => {
    const { id } = await staffMember(server, email, "tutor");
    for (const reason of ["", "   ", undefined]) {
      expect((await change(id, { workspaces: [], reason })).status).toBe(422);
      expect((await invite({ reason })).status).toBe(422);
    }
    expect(await accessOf()).toEqual(["tutor"]);
  });
});

describe("the nine roles", () => {
  const refusals = [
    ["GET /admin/staff", undefined],
    ["POST /admin/staff/invitations", { email: "x@example.invalid", workspaces: ["admin"], reason: "x", confirmExistingAccount: false }],
    ["DELETE /admin/staff/invitations/[id]", undefined],
    ["PUT /admin/staff/[id]/workspaces", { workspaces: ["admin"], version: 1, reason: "x" }],
  ] as const;
  const others = signedInWorkspaces.filter((workspace) => workspace !== "admin");

  it.each(others)("%s sees its own permissions, and is refused every staff request", async (workspace) => {
    const { browser, id } =
      workspace === "student"
        ? { browser: await registerFully(server, email), id: await idOf(server, email) }
        : await staffMember(server, email, workspace);
    const viewer = await browser.viewer();
    expect(viewer).toMatchObject({ workspaces: [workspace] });
    expect([...viewer!.permissions].sort()).toEqual([...testUsers[workspace].permissions].sort());
    for (const [address, body] of refusals) {
      expect((await errorOf(await browser.send(address, body, { id }))).code).toBe("FORBIDDEN");
    }
    expect(await accessOf()).toEqual([workspace]);
  });

  it("a visitor is refused", async () => {
    for (const [address, body] of refusals) {
      expect((await errorOf(await new Browser().send(address, body))).code).toBe("UNAUTHENTICATED");
    }
  });

  it("a Super admin without the second step is refused", async () => {
    await staffMember(server, email, "admin");
    const browser = new Browser();
    await browser.viewer("POST /auth/sign-in", { email, password });
    for (const [address, body] of refusals) {
      expect((await errorOf(await browser.send(address, body))).code).toBe("SECOND_STEP_REQUIRED");
    }
    await change(await idOf(server, email), { workspaces: [] });
  });

  it("another site is refused, even in a Super admin's browser", async () => {
    const reply = await admin.browser.send("POST /admin/staff/invitations", invitation(), {
      headers: { Origin: "https://elsewhere.invalid" },
    });
    expect((await errorOf(reply)).code).toBe("ACTION_FORBIDDEN");
    expect(await listed()).toBeUndefined();
  });

  it("registering never gives staff access, whatever the request says", async () => {
    const extra = { ...registration(email), workspaces: ["admin"], role: "admin" };
    expect((await new Browser().send("POST /auth/register", extra)).status).toBe(422);
    await registerFully(server, email);
    expect(await accessOf()).toEqual(["student"]);
  });
});

describe("the database itself", () => {
  const asWebApp = (person: string, text: string, values: unknown[] = []) =>
    withClient(server.database.runtime, async (client) => {
      await client.query("begin");
      await client.query("select set_config('app.person_id', $1, true)", [person]);
      const result = await client.query(text, values);
      await client.query("commit");
      return result;
    });
  const asSignIn = (text: string, values: unknown[] = []) =>
    withClient(server.database.signIn, (client) => client.query(text, values));

  it("refuses every staff function to someone who is not a Super admin", async () => {
    await registerFully(server, email);
    const id = await idOf(server, email);
    for (const text of [
      `select app.change_staff_access('${admin.id}', '{}', 1, 'x', null)`,
      `select app.invite_staff('y@example.invalid', '{admin}', 'x', true, 'k', 'f', null)`,
      `select app.withdraw_staff_invitation('${randomUUID()}', null)`,
      `select app.end_unsent_invitation('${randomUUID()}', null)`,
      "select app.list_staff(null, null, 10)",
      `select app.read_staff_member('${admin.id}')`,
    ]) {
      await expect(asWebApp(id, text)).rejects.toMatchObject({ code: "DS403" });
    }
  });

  it("refuses even a Super admin any way around the functions", async () => {
    for (const text of [
      `insert into app.workspace_access values ('${admin.id}', 'finance')`,
      "delete from app.workspace_access",
      "update app.staff_members set version = 9",
      "select * from app.staff_invitations",
      "select * from app.staff_list",
      `insert into app.staff_requests (key, person_id, fingerprint, outcome) values ('k', '${admin.id}', 'f', 'granted')`,
      `select app.save_staff_access(null, 'staff.granted', '${admin.id}', '{finance}', 'x', null)`,
      `select app.save_invitation(null, 'y@example.invalid', '{admin}', 'x', null)`,
      "select app.create_first_super_admin('y@example.invalid')",
      "select app.reset_second_step('y@example.invalid', 'x')",
      "select app.use_staff_invitation('y@example.invalid', null)",
      "select app.has_staff_invitation('y@example.invalid')",
    ]) {
      await expect(asWebApp(admin.id, text), text).rejects.toMatchObject({ code: "42501" });
    }
    await expect(
      asWebApp(admin.id, "select app.invite_staff('y@example.invalid', '{student}', 'x', true, 'k', 'f', null)"),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("gives the sign-in login no way to add staff without an invitation", async () => {
    await registerFully(server, email);
    const id = await idOf(server, email);
    for (const text of [
      `insert into app.workspace_access values ('${id}', 'admin')`,
      `select app.invite_staff('y@example.invalid', '{admin}', 'x', true, 'k', 'f', null)`,
      `select app.change_staff_access('${id}', '{admin}', 1, 'x', null)`,
      "select app.create_first_super_admin('y@example.invalid')",
      "insert into app.staff_invitations (email, workspaces) values ('y@example.invalid', '{admin}')",
    ]) {
      await expect(asSignIn(text), text).rejects.toMatchObject({ code: "42501" });
    }
    const { rows } = await asSignIn("select app.use_staff_invitation($1, null) as joined", [email]);
    expect(rows).toEqual([{ joined: null }]);
    expect(await accessOf()).toEqual(["student"]);
  });

  it("lets nobody read, change, remove or invent an audit record", async () => {
    await registerFully(server, email);
    const id = await idOf(server, email);
    const add = "insert into app.audit_events (actor_id, action, subject_id) values";
    const attempts = [
      "select * from app.audit_events",
      "update app.audit_events set action = 'account.nameChanged'",
      "delete from app.audit_events",
      "truncate app.audit_events",
      `${add} ('${admin.id}', 'account.nameChanged', '${admin.id === id ? randomUUID() : id}')`,
      `${add} ('${id}', 'staff.granted', '${id}')`,
      "insert into app.audit_events (action, reason) values ('staff.granted', 'x')",
    ];
    for (const text of attempts) {
      await expect(asWebApp(id, text), text).rejects.toMatchObject({ code: "42501" });
      await expect(asSignIn(text), text).rejects.toMatchObject({ code: "42501" });
    }
    await expect(asWebApp(id, `${add} ('${admin.id}', 'account.nameChanged', '${admin.id}')`)).rejects.toMatchObject({ code: "42501" });
  });
});

describe("audit records", () => {
  it("match the log, and a refused change leaves none", async () => {
    const before = await auditCount();
    await invite({ email: admin.email });
    await invite({ reason: "" });
    expect(await auditCount()).toBe(before);
    await invited();
    const { request_id } = await lastAudit();
    expect(request_id).toMatch(/^req_/);
    expect(logLines.some((line) => line.includes(request_id!) && line.includes("POST /api/v1/admin/staff/invitations"))).toBe(true);
  });

  it("cover a person's own sensitive changes, without the values", async () => {
    const browser = await registerFully(server, email);
    const id = await idOf(server, email);
    const details = { firstName: "Made", lastName: "Up", phone: "+85290000001", confirmChanges: true };
    await browser.send("PUT /account/details", details);
    // The code sent while registering was less than a minute ago.
    await server.sql("update identity.codes set created_at = created_at - interval '61 seconds'");
    const phone = codeChallengeSchema.parse(await (await browser.send("POST /account/phone-code", { language: "en" })).json());
    await browser.viewer("POST /account/phone-code/confirm", { challengeId: phone.challengeId, code: codesTo(server, "+85290000001").at(-1) });
    // Saving the same details again changes nothing.
    await browser.send("PUT /account/details", details);
    const contact = { name: "Made-up Parent", phone: "+85290000002" };
    for (let i = 0; i < 2; i++) await browser.send("PUT /account/parent-contact", contact);
    for (let i = 0; i < 2; i++) await browser.send("DELETE /account/parent-contact");
    await browser.send("PUT /account/password", { newPassword: "another made-up password 8" });
    const to = `new-${email}`;
    const { challengeId } = codeChallengeSchema.parse(await (await browser.send("POST /account/email", { email: to, language: "en" })).json());
    await browser.send("POST /account/email/confirm", { challengeId, code: await waitForCode(server.messages, to) });

    const records = await server.sql<Audit>("select * from app.audit_events where subject_id = $1 order by id", [id]);
    expect(records.map(({ action }) => action)).toEqual([
      "account.nameChanged",
      "account.phoneChanged",
      "account.parentContactSaved",
      "account.parentContactRemoved",
      "account.passwordChanged",
      "account.emailChanged",
    ]);
    for (const record of records) expect(record).toMatchObject({ actor_id: id, request_id: expect.stringMatching(/^req_/) });
    expect(JSON.stringify(records)).not.toMatch(/Made|Up|852|example\.invalid/);
  });

  it("cover setting up a second step", async () => {
    const { id } = await staffMember(server, email, "tutor");
    const records = await server.sql<Audit>("select action from app.audit_events where subject_id = $1", [id]);
    expect(records).toEqual([{ action: "account.secondStepSet" }]);
  });
});

describe("the list", () => {
  it("is newest first in pages, with staff and invitations together", async () => {
    const all = (await list()).items;
    expect(new Set(all.map(({ kind }) => kind))).toEqual(new Set(["member", "invitation"]));
    const paged: string[] = [];
    let cursor: string | null = "";
    while (cursor !== null) {
      const page = await list(`?limit=2${cursor && `&cursor=${encodeURIComponent(cursor)}`}`);
      expect(page.items.length).toBeLessThanOrEqual(2);
      paged.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    }
    expect(paged).toEqual(all.map(({ id }) => id));
    await invited();
    expect((await list("?limit=1")).items[0]).toMatchObject({ email });
    const bad = await admin.browser.send("GET /admin/staff", undefined, { query: "?cursor=made-up" });
    expect((await errorOf(bad)).code).toBe("VALIDATION_FAILED");
  });

  it("knows every staff workspace the database does", async () => {
    const [row] = await server.sql<{ list: string[] }>("select app.staff_workspaces() as list");
    expect([...row!.list].sort()).toEqual([...staffWorkspaces].sort());
  });
});
