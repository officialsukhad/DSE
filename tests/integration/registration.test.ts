import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { codeChallengeSchema } from "../../src/contracts/identity";
import { readSimulatedMessages, waitForCode } from "../support/simulated-messages";
import { Browser, errorOf, logLines, password, registerFully, registration, startServer, restartWith, wrongFor, type TestServer } from "./browser";

let server: TestServer;
let browser: Browser;
let email: string;
let people = 0;

beforeAll(async () => {
  server = await startServer();
});
afterAll(() => server?.stop());
beforeEach(() => {
  browser = new Browser();
  email = `person-${++people}@example.invalid`;
});

const register = async (details = registration(email), key?: string) =>
  codeChallengeSchema.parse(await (await browser.send("POST /auth/register", details, { key })).json());
const confirm = (challengeId: string, code: string, by = browser) =>
  by.send("POST /auth/register/confirm", { challengeId, code });
const accounts = (address = email) => server.sql("select id from identity.users where email = $1", [address]);
/** Lets another code be sent without waiting a minute. */
const passAMinute = () => server.sql("update identity.codes set created_at = created_at - interval '61 seconds'");

describe("registering", () => {
  it("creates a Student, with every detail, only once the code is right", async () => {
    const challenge = await register(registration(email.toUpperCase(), { marketingConsent: true, language: "zh-HK" }));
    expect(challenge).toMatchObject({ destination: email.toUpperCase(), expiresInSeconds: 600, resendInSeconds: 60 });
    expect(await accounts()).toEqual([]);

    const code = await waitForCode(server.messages, email);
    const reply = await confirm(challenge.challengeId, code);
    // One code is all it takes. Nobody sends an SMS.
    expect(await reply.json()).toMatchObject({
      viewer: { nextStep: null, profileComplete: true, displayName: "Tai Man Chan", workspaces: ["student"], permissions: [] },
    });
    expect(readSimulatedMessages(server.messages, "+85200000000")).toEqual([]);
    expect(await server.sql("select kind, version, given from app.consents join identity.users u on u.id = person_id where email = $1 order by kind", [email])).toEqual([
      { kind: "marketing", version: "registration-1", given: true },
      { kind: "privacy", version: "draft-2026-12-26", given: true },
      { kind: "terms", version: "draft-2026-12-26", given: true },
    ]);
    expect(await server.sql("select id from identity.registrations where email = $1", [email])).toEqual([]);
  });

  it.each([true, false])("keeps which marketing text was shown when the answer is %s", async (marketingConsent) => {
    const marketingShown = { wording: "registration-1", language: "zh-HK" } as const;
    await registerFully(server, email, { marketingConsent, marketingShown });
    expect(
      await server.sql("select kind, version, app.consents.language, given from app.consents join identity.users u on u.id = person_id where email = $1 order by kind", [email]),
    ).toEqual([
      { kind: "marketing", version: "registration-1", language: "zh-HK", given: marketingConsent },
      { kind: "privacy", version: "draft-2026-12-26", language: null, given: true },
      { kind: "terms", version: "draft-2026-12-26", language: null, given: true },
    ]);
  });

  it("refuses a marketing text that was never shown, before anything is saved", async () => {
    const marketingShown = { wording: "registration-999", language: "en" } as const;
    const reply = await browser.send("POST /auth/register", registration(email, { marketingShown }));
    expect(await errorOf(reply)).toMatchObject({ code: "VALIDATION_FAILED", fields: [{ path: "marketingShown.wording", code: "INVALID_FORMAT" }] });
    expect(await server.sql("select id from identity.registrations where email = $1", [email])).toEqual([]);
  });

  it("stores the password with Argon2id and never as it was typed", async () => {
    await registerFully(server, email);
    const [row] = await server.sql<{ password: string }>(
      "select password from identity.credentials join identity.users u on u.id = user_id where email = $1",
      [email],
    );
    expect(row!.password).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it.each([
    ["a single name", { firstName: "Suharto", lastName: null }, "Suharto"],
    ["a Chinese name", { firstName: "大文", lastName: "陳", nameOrder: "lastNameFirst" as const }, "陳大文"],
    ["a shared phone, family name first", { nameOrder: "lastNameFirst" as const }, "Chan Tai Man"],
  ])("accepts %s", async (_, changes, displayName) => {
    const person = await registerFully(server, email, changes);
    expect(await person.viewer()).toMatchObject({ displayName, nextStep: null });
  });

  it("keeps hostile text as plain text", async () => {
    const firstName = "'); drop table app.profiles; --";
    const person = await registerFully(server, email, { firstName, lastName: null });
    expect(await person.viewer()).toMatchObject({ displayName: firstName });
    expect((await errorOf(await browser.send("POST /auth/sign-in", { email: "' or 1=1 --@example.invalid", password }))).code).toBe("VALIDATION_FAILED");
    expect((await errorOf(await confirm("' or 1=1 --", "123456"))).code).toBe("CODE_INVALID");
  });

  it.each([
    ["a role", { role: "admin" }, "body", "INVALID_FORMAT"],
    ["a workspace", { workspaces: ["admin"] }, "body", "INVALID_FORMAT"],
    ["a short password", { password: "fourteen chars" }, "password", "TOO_SHORT"],
    ["a common password", { password: "passwordpassword" }, "password", "TOO_COMMON"],
    ["a missing name", { firstName: " " }, "firstName", "REQUIRED"],
    ["an invisible name", { firstName: "\u200B\u2060" }, "firstName", "INVALID_FORMAT"],
    ["a name that turns text backwards", { lastName: "Chan\u202E" }, "lastName", "INVALID_FORMAT"],
    ["a phone that cannot exist", { phone: "+85212" + "3" }, "phone", "INVALID_FORMAT"],
  ])("refuses %s", async (_, changes, path, code) => {
    const reply = await browser.send("POST /auth/register", { ...registration(email), ...changes });
    expect(reply.status).toBe(422);
    expect((await errorOf(reply)).fields).toContainEqual(expect.objectContaining({ path, code }));
  });

  it("refuses terms that are no longer current", async () => {
    const reply = await browser.send("POST /auth/register", registration(email, { acceptedTerms: { terms: "old", privacy: "old" } }));
    expect((await errorOf(reply)).code).toBe("CONFLICT");
  });

  it("needs a key, so that trying again is safe", async () => {
    const reply = await browser.send("POST /auth/register", registration(email), { headers: { "Idempotency-Key": "" } });
    expect((await errorOf(reply)).fields).toEqual([{ path: "Idempotency-Key", code: "REQUIRED" }]);
  });
});

describe("the same request twice", () => {
  it.each(["one after another", "at once"])("sends one message: %s", async (how) => {
    const key = randomUUID();
    const send = () => register(registration(email), key);
    const [one, two] = how === "at once" ? await Promise.all([send(), send()]) : [await send(), await send()];
    expect(two.challengeId).toBe(one.challengeId);
    await waitForCode(server.messages, email);
    expect(readSimulatedMessages(server.messages, email)).toHaveLength(1);
  });

  it.each([{ password: "another made-up password" }, { firstName: "Siu Ming" }, { phone: "+85200000001" }, { marketingShown: { wording: "registration-1", language: "zh-HK" } } as const])(
    "is refused if %o changed",
    async (changes) => {
      const key = randomUUID();
      await register(registration(email), key);
      const reply = await browser.send("POST /auth/register", registration(email, changes), { key });
      expect((await errorOf(reply)).code).toBe("CONFLICT");
    },
  );
});

describe("an email that already has an account", () => {
  it("gets the same reply, and only its owner learns why", async () => {
    await registerFully(server, email);
    const unknown = `unknown-${email}`;
    const replies = [];
    for (const address of [email, unknown]) {
      const reply = await browser.send("POST /auth/register", registration(address));
      const body = codeChallengeSchema.parse(await reply.json());
      const tries = [];
      for (let i = 0; i < 6; i++) tries.push((await errorOf(await confirm(body.challengeId, "000000"))).code);
      const resend = await browser.send("POST /auth/register/resend", { challengeId: body.challengeId });
      replies.push({ status: reply.status, ...body, challengeId: "", destination: "", tries, resend: await errorOf(resend).then(({ code }) => code) });
    }
    expect(replies[0]).toEqual(replies[1]);
    await waitForCode(server.messages, unknown);
    const last = readSimulatedMessages(server.messages, email).at(-1)!;
    expect(last.kind).toBe("alreadyRegistered");
    expect(last).not.toHaveProperty("code");
  });

  it("cannot be taken by a registration that waited longer", async () => {
    const slow = await register(registration(email, { password: "the slower person's password" }));
    const slowCode = await waitForCode(server.messages, email);
    await register();
    await waitForCode(server.messages, email, { after: 1 });
    const { challengeId } = await register();
    const code = await waitForCode(server.messages, email, { after: 2 });
    expect((await confirm(challengeId, code)).status).toBe(200);
    expect((await errorOf(await confirm(slow.challengeId, slowCode, new Browser()))).code).toBe("CODE_INVALID");
    expect((await browser.send("POST /auth/sign-in", { email, password: "the slower person's password" })).status).toBe(401);
  });
});

describe("a code", () => {
  it("works once, even for two requests at the same moment", async () => {
    const { challengeId } = await register();
    const code = await waitForCode(server.messages, email);
    const replies = await Promise.all([1, 2, 3].map(() => confirm(challengeId, code, new Browser())));
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 422, 422]);
    expect(await accounts()).toHaveLength(1);
    expect((await confirm(challengeId, code)).status).toBe(422);
  });

  it("stops working after five wrong tries, even at once", async () => {
    const { challengeId } = await register();
    const code = await waitForCode(server.messages, email);
    await Promise.all([1, 2, 3, 4, 5].map(() => confirm(challengeId, wrongFor(code))));
    expect((await errorOf(await confirm(challengeId, code))).code).toBe("CODE_INVALID");
    expect(await accounts()).toEqual([]);
  });

  it("still works on the fifth try", async () => {
    const { challengeId } = await register();
    const code = await waitForCode(server.messages, email);
    for (let i = 0; i < 4; i++) await confirm(challengeId, wrongFor(code));
    expect((await confirm(challengeId, code)).status).toBe(200);
  });

  it("expires", async () => {
    const { challengeId } = await register();
    const code = await waitForCode(server.messages, email);
    await server.sql("update identity.codes set expires_at = now() - interval '1 second' where id = $1", [challengeId]);
    expect((await confirm(challengeId, code)).status).toBe(422);
  });

  it("is replaced by a newer one, which needs a minute's wait", async () => {
    const { challengeId } = await register();
    const old = await waitForCode(server.messages, email);
    const resend = (key?: string) => browser.send("POST /auth/register/resend", { challengeId }, { key });
    const early = await resend();
    expect(early.status).toBe(429);
    expect(Number(early.headers.get("Retry-After"))).toBeGreaterThan(50);

    await passAMinute();
    const key = randomUUID();
    const renewed = codeChallengeSchema.parse(await (await resend(key)).json());
    expect(codeChallengeSchema.parse(await (await resend(key)).json()).challengeId).toBe(renewed.challengeId);
    const code = await waitForCode(server.messages, email, { after: 1 });
    expect(readSimulatedMessages(server.messages, email)).toHaveLength(2);
    expect((await confirm(challengeId, old)).status).toBe(422);
    expect((await confirm(renewed.challengeId, code)).status).toBe(200);
  });

  it("cannot be sent for a registration that is unknown or over", async () => {
    for (const challengeId of [randomUUID(), "nothing"]) {
      expect((await browser.send("POST /auth/register/resend", { challengeId })).status).toBe(404);
    }
  });

  it("is stored in a form that needs the server's secret", async () => {
    await register();
    const code = await waitForCode(server.messages, email);
    const [row] = await server.sql<{ code_hash: string }>("select code_hash from identity.codes where destination = $1", [email]);
    expect(row!.code_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(await server.sql("select * from identity.codes where destination = $1", [email]))).not.toContain(`"${code}"`);
  });
});

it("never logs a name, email, phone, password or code", async () => {
  await registerFully(server, email, { firstName: "Unmistakable" });
  const output = logLines.join("\n");
  expect(output).toContain("POST /api/v1/auth/register/confirm");
  const codes = readSimulatedMessages(server.messages).flatMap((message) => ("code" in message ? message.code : []));
  for (const secret of ["Unmistakable", "example.invalid", "85200000000", password, ...codes.map((code) => `"${code}"`)]) {
    expect(output).not.toContain(secret);
  }
});

describe("a server that cannot send messages", () => {
  it("says that registration is off, and refuses it", async () => {
    restartWith({ SIMULATED_MESSAGES_DIR: "" });
    try {
      expect(await (await browser.send("GET /auth/availability")).json()).toMatchObject({ registration: false, recovery: false });
      expect((await errorOf(await browser.send("POST /auth/register", registration(email)))).code).toBe("FEATURE_UNAVAILABLE");
    } finally {
      restartWith({ SIMULATED_MESSAGES_DIR: server.messages });
    }
    expect(await (await browser.send("GET /auth/availability")).json()).toMatchObject({ registration: true, recovery: true });
  });
});
