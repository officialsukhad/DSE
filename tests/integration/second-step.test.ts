import { Secret, TOTP } from "otpauth";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { confirmSecondStepSetupResponseSchema, secondStepSetupResponseSchema } from "../../src/contracts/account";
import { codeChallengeSchema } from "../../src/contracts/identity";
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
  wrongFor,
  type TestServer,
} from "./browser";

let server: TestServer;
let email: string;
let id: string;
let people = 0;

beforeAll(async () => {
  server = await startServer();
});
afterAll(() => server?.stop());
beforeEach(async () => {
  email = `staff-${++people}@example.invalid`;
  // Everyone here shares one phone, which has a daily limit.
  await server.sql("delete from identity.attempts");
  await registerFully(server, email);
  [{ id }] = (await server.sql<{ id: string }>("select id from identity.users where email = $1", [email])) as [{ id: string }];
  // Staff access has no page yet, so the administrator adds it. It counts from the next sign-in.
  await server.sql("insert into app.workspace_access values ($1, 'admin')", [id]);
});

/** What the authenticator app shows, now or in another 30 seconds. */
const appCode = (setupKey: string, slots = 0) =>
  new TOTP({ secret: Secret.fromBase32(setupKey) }).generate({ timestamp: Date.now() + slots * 30_000 });
/** As if the app had moved on, so that its next code is new. */
const nextCode = () => server.sql("update identity.second_steps set last_time_slot = 0 where user_id = $1", [id]);
const passAMinute = () => server.sql("update identity.codes set created_at = created_at - interval '61 seconds'");
const enter = (browser: Browser, code: string) => browser.send("POST /auth/second-step", { code });

async function signIn(): Promise<Browser> {
  const browser = new Browser();
  await browser.viewer("POST /auth/sign-in", { email, password });
  return browser;
}
async function startSetup(browser: Browser) {
  const { challengeId } = codeChallengeSchema.parse(await (await browser.send("POST /auth/email-code", { language: "en" })).json());
  const reply = await browser.send("POST /account/second-step", { challengeId, code: codesTo(server, email).at(-1) });
  return secondStepSetupResponseSchema.parse(await reply.json());
}
async function setUp(browser: Browser) {
  const { setupKey } = await startSetup(browser);
  const reply = await browser.send("POST /account/second-step/confirm", { code: appCode(setupKey) });
  const { backupCodes, viewer } = confirmSecondStepSetupResponseSchema.parse(await reply.json());
  return { setupKey, backupCodes, viewer };
}
async function finish(browser: Browser) {
  const { firstName, lastName, phone } = registration(email);
  await browser.send("PUT /account/details", { firstName, lastName, phone, confirmChanges: false });
  return browser.viewer();
}
/** Staff, fully signed in. */
async function staff() {
  const browser = await signIn();
  const made = await setUp(browser);
  await finish(browser);
  await nextCode();
  return { browser, ...made };
}

describe("setting up", () => {
  it("comes first for staff, and opens the staff workspace once every step is done", async () => {
    const browser = await signIn();
    expect(await browser.viewer()).toMatchObject({ nextStep: "setUpSecondStep", workspaces: [] });
    expect((await errorOf(await browser.send("GET /account"))).code).toBe("SECOND_STEP_REQUIRED");
    const { viewer, backupCodes } = await setUp(browser);
    expect(viewer.nextStep).toBe("confirmDetails");
    expect(new Set(backupCodes).size).toBe(10);
    expect(await finish(browser)).toMatchObject({ nextStep: null, workspaces: ["admin", "student"] });
    expect(await (await browser.send("GET /account")).json()).toMatchObject({ secondStepOn: true });
    await expect.poll(() => kindsTo(server, email)).toContain("secondStepOn");
  });

  it("needs the emailed code, so a stolen password is not enough", async () => {
    const browser = await signIn();
    const { challengeId } = codeChallengeSchema.parse(await (await browser.send("POST /auth/email-code", { language: "en" })).json());
    const wrong = wrongFor(codesTo(server, email).at(-1)!);
    expect((await browser.send("POST /account/second-step", { challengeId, code: wrong })).status).toBe(422);
    expect((await browser.send("POST /account/second-step/confirm", { code: "123456" })).status).toBe(422);
    expect(kindsTo(server, email)).toContain("secondStepCode");
  });

  it("shows whose account it is without the whole email", async () => {
    const { accountLabel } = await startSetup(await signIn());
    expect(accountLabel).toContain("@example.invalid");
    expect(accountLabel).not.toBe(email);
  });

  it("does nothing until the app's code is right, and ends after 30 minutes", async () => {
    const browser = await signIn();
    const { setupKey } = await startSetup(browser);
    const wrong = await browser.send("POST /account/second-step/confirm", { code: wrongFor(appCode(setupKey)) });
    // One in a few hundred thousand times this is the code before or after.
    expect(wrong.status).toBe(422);
    await server.sql("update identity.second_steps set pending_expires_at = now() where user_id = $1", [id]);
    expect((await browser.send("POST /account/second-step/confirm", { code: appCode(setupKey) })).status).toBe(422);
    expect(await browser.viewer()).toMatchObject({ nextStep: "setUpSecondStep" });
  });

  it("is refused for a student", async () => {
    const student = await registerFully(server, `student-${email}`);
    const code = await student.send("POST /auth/email-code", { language: "en" });
    expect(code.ok).toBe(false);
    for (const [address, body] of [
      ["POST /account/second-step", { challengeId: crypto.randomUUID(), code: "123456" }],
      ["POST /account/second-step/confirm", { code: "123456" }],
    ] as const) {
      expect((await errorOf(await student.send(address, body))).code).toBe("ACTION_FORBIDDEN");
    }
  });
});

describe("signing in as staff", () => {
  it("needs the app's code after the password, and an old cookie then stops working", async () => {
    const { setupKey } = await staff();
    const browser = await signIn();
    expect(await browser.viewer()).toMatchObject({ nextStep: "secondStep", workspaces: [] });
    expect((await errorOf(await browser.send("GET /account"))).code).toBe("SECOND_STEP_REQUIRED");
    const before = new Browser();
    for (const [name, value] of browser.cookies) before.cookies.set(name, value);
    expect((await enter(browser, appCode(setupKey))).status).toBe(200);
    expect(await before.viewer()).toBeNull();
    expect(await finish(browser)).toMatchObject({ workspaces: ["admin", "student"] });
  });

  it("accepts each code once, even for several requests at the same moment", async () => {
    const { setupKey } = await staff();
    const code = appCode(setupKey);
    const browsers = [await signIn(), await signIn(), await signIn()];
    const statuses = (await Promise.all(browsers.map((browser) => enter(browser, code)))).map(({ status }) => status);
    expect(statuses.sort()).toEqual([200, 422, 422]);
    expect((await enter(await signIn(), code)).status).toBe(422);
    // Nor one from before it.
    expect((await enter(await signIn(), appCode(setupKey, -1))).status).toBe(422);
  });

  it("allows a clock that is 30 seconds out, and no more", async () => {
    const { setupKey } = await staff();
    expect((await enter(await signIn(), appCode(setupKey, 3))).status).toBe(422);
    expect((await enter(await signIn(), appCode(setupKey, -3))).status).toBe(422);
    expect((await enter(await signIn(), appCode(setupKey, 1))).status).toBe(200);
  });

  it("accepts a backup code once, however it is typed, and tells the owner", async () => {
    const { backupCodes } = await staff();
    const typed = backupCodes[0]!.toLowerCase().replace("-", " ");
    const replies = await Promise.all([enter(await signIn(), typed), enter(await signIn(), typed)]);
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 422]);
    await expect.poll(() => kindsTo(server, email)).toContain("backupCodeUsed");
    expect((await enter(await signIn(), backupCodes[1]!)).status).toBe(200);
  });

  it("stops after five wrong codes, and tells the owner once", async () => {
    const { setupKey } = await staff();
    const browser = await signIn();
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await enter(browser, "ZZZZZ-ZZZZZ")).status);
    expect(statuses).toEqual([422, 422, 422, 422, 422, 429]);
    // Signing in again does not start the count again.
    expect((await enter(await signIn(), appCode(setupKey))).status).toBe(429);
    await expect.poll(() => kindsTo(server, email).filter((kind) => kind === "secondStepRefused")).toHaveLength(1);
  });

  it("still needs it after recovering the password", async () => {
    await staff();
    await passAMinute();
    const { challengeId } = await (await new Browser().send("POST /auth/recovery", { email, language: "en" })).json();
    await expect.poll(() => kindsTo(server, email)).toContain("recoveryCode");
    const newPassword = "another made-up password 8";
    const code = codesTo(server, email).at(-1);
    expect((await new Browser().send("POST /auth/recovery/confirm", { challengeId, code, newPassword })).status).toBe(204);
    expect(await new Browser().viewer("POST /auth/sign-in", { email, password: newPassword })).toMatchObject({ nextStep: "secondStep" });
  });

  it("another person's code does not work", async () => {
    await staff();
    const mine = await signIn();
    const first = { email, id };
    email = `second-${email}`;
    await registerFully(server, email);
    [{ id }] = (await server.sql<{ id: string }>("select id from identity.users where email = $1", [email])) as [{ id: string }];
    await server.sql("insert into app.workspace_access values ($1, 'admin')", [id]);
    const theirs = await staff();
    expect(first.id).not.toBe(id);
    expect((await enter(mine, theirs.backupCodes[0]!)).status).toBe(422);
    expect((await enter(mine, appCode(theirs.setupKey))).status).toBe(422);
  });
});

describe("a staff session", () => {
  const change = (columns: string) => server.sql(`update identity.sessions set ${columns} where user_id = $1`, [id]);

  it.each([
    ["an hour without use", "last_used_at = now() - interval '61 minutes'"],
    ["24 hours, however much it is used", "created_at = now() - interval '24 hours'"],
  ])("ends after %s", async (_, columns) => {
    const { browser } = await staff();
    await change("last_used_at = now() - interval '59 minutes', created_at = now() - interval '23 hours'");
    expect(await browser.viewer()).toMatchObject({ nextStep: null });
    await change(columns);
    expect(await browser.viewer()).toBeNull();
  });

  it("asks for the password and the app again before a sensitive change", async () => {
    const { browser, setupKey } = await staff();
    const body = { newPassword: "another made-up password 8" };
    await change("password_confirmed_at = now() - interval '11 minutes', second_step_confirmed_at = now() - interval '11 minutes'");
    expect((await errorOf(await browser.send("PUT /account/password", body))).code).toBe("PASSWORD_REQUIRED");
    await browser.send("POST /account/confirm-password", { password });
    expect((await errorOf(await browser.send("PUT /account/password", body))).code).toBe("SECOND_STEP_REQUIRED");
    expect((await enter(browser, appCode(setupKey))).status).toBe(200);
    expect((await browser.send("PUT /account/password", body)).status).toBe(204);
  });

  it("loses the staff workspace on its next request when the access is removed", async () => {
    const { browser } = await staff();
    await server.sql("delete from app.workspace_access where person_id = $1 and workspace = 'admin'", [id]);
    expect(await browser.viewer()).toMatchObject({ workspaces: ["student"] });
  });

  it("that started before the access was given stays a student's until the app's code is entered", async () => {
    await staff();
    await server.sql("delete from app.workspace_access where person_id = $1 and workspace = 'admin'", [id]);
    const browser = await signIn();
    await finish(browser);
    await server.sql("insert into app.workspace_access values ($1, 'admin')", [id]);
    expect(await browser.viewer()).toMatchObject({ nextStep: null, workspaces: ["student"] });
  });
});

describe("changing to a new phone's app", () => {
  it("keeps the old app until the new one's code is right, then drops it and its backup codes", async () => {
    const { browser, setupKey: old, backupCodes } = await staff();
    await passAMinute();
    const { setupKey } = await startSetup(browser);
    expect((await enter(await signIn(), appCode(old))).status).toBe(200);
    expect((await browser.send("POST /account/second-step/confirm", { code: appCode(setupKey) })).status).toBe(200);
    await nextCode();
    expect((await enter(await signIn(), appCode(old))).status).toBe(422);
    expect((await enter(await signIn(), backupCodes[0]!)).status).toBe(422);
    expect((await enter(await signIn(), appCode(setupKey))).status).toBe(200);
  });

  it("needs the old app or a backup code first", async () => {
    const { browser } = await staff();
    await server.sql("update identity.sessions set second_step_confirmed_at = now() - interval '11 minutes' where user_id = $1", [id]);
    const reply = await browser.send("POST /account/second-step", { challengeId: crypto.randomUUID(), code: "123456" });
    expect((await errorOf(reply)).code).toBe("SECOND_STEP_REQUIRED");
  });
});

it("neither the database nor the log holds a key or a code that can be read", async () => {
  const { setupKey, backupCodes, browser } = await staff();
  await enter(browser, appCode(setupKey));
  const stored = JSON.stringify([
    await server.sql("select * from identity.second_steps where user_id = $1", [id]),
    await server.sql("select * from identity.backup_codes where user_id = $1", [id]),
  ]);
  const output = logLines.join("\n");
  expect(output).toContain("POST /api/v1/auth/second-step");
  for (const secret of [setupKey, ...backupCodes, ...backupCodes.map((code) => code.replace("-", ""))]) {
    expect(stored).not.toContain(secret);
    expect(output).not.toContain(secret);
  }
});
