import { hash } from "@node-rs/argon2";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { codeChallengeSchema } from "../../src/contracts/identity";
import { readSimulatedMessages } from "../support/simulated-messages";
import { allAddresses, Browser, errorOf, origin, password, registerFully, startServer, restartWith, verifyPhone, type Address, type TestServer } from "./browser";

let server: TestServer;
let browser: Browser;
const email = "learner@example.invalid";
const phone = "+85200000000";
const cookieName = "dse_session";
const details = { firstName: "Tai Man", lastName: "Chan", phone, confirmChanges: false };

beforeAll(async () => {
  server = await startServer();
  await registerFully(server, email);
});
afterAll(() => server?.stop());
beforeEach(async () => {
  browser = new Browser();
  // Each test starts from the same person.
  await server.sql("update app.profiles set first_name = 'Tai Man', last_name = 'Chan', name_order = 'firstNameFirst'");
  await server.sql("update app.phones set verified_number = $1, verified_at = now(), pending_number = null", [phone]);
  await server.sql("update identity.users set email_verified = true");
  await server.sql("update app.consents set version = 'draft-2026-12-26' where version is not null");
  await server.sql("delete from identity.codes");
});

const signIn = (by = browser) => by.viewer("POST /auth/sign-in", { email, password });
async function signInFully() {
  await signIn();
  await browser.send("PUT /account/details", details);
  return browser.viewer();
}
const sessions = () => server.sql<{ token: string }>("select token from identity.sessions join identity.users u on u.id = user_id where email = $1", [email]);

describe("signing in", () => {
  it("asks for the name and phone each time, then opens the Student workspace", async () => {
    expect(await signIn()).toMatchObject({ nextStep: "confirmDetails", displayName: null, workspaces: [], profileComplete: true });
    const saved = await (await browser.send("PUT /account/details", { ...details, firstName: " Tai Man " })).json();
    expect(saved).toMatchObject({ outcome: "saved", phoneCodeRequired: false, viewer: { nextStep: null, displayName: "Tai Man Chan" } });
    expect(await browser.viewer()).toMatchObject({ workspaces: ["student"] });
  });

  it("refuses a wrong password and an unknown email in the same way, after the same wait", async () => {
    const replies = [];
    for (const body of [{ email, password: "wrong" }, { email: "nobody@example.invalid", password: "wrong" }]) {
      const started = performance.now();
      const reply = await browser.send("POST /auth/sign-in", body);
      expect(performance.now() - started).toBeGreaterThan(390);
      expect(reply.headers.getSetCookie()).toEqual([]);
      replies.push({ status: reply.status, ...(await errorOf(reply)), requestId: "" });
    }
    expect(replies[0]).toMatchObject({ status: 401, code: "SIGN_IN_FAILED" });
    expect(replies[0]).toEqual(replies[1]);
  });

  it("accepts the email in capitals", async () => {
    expect((await browser.send("POST /auth/sign-in", { email: email.toUpperCase(), password })).status).toBe(200);
  });

  it("hashes the password again if it was made with older settings", async () => {
    const stored = "select password from identity.credentials join identity.users u on u.id = user_id where email = $1";
    const weaker = await hash(password, { memoryCost: 8192, timeCost: 1, parallelism: 1 });
    await server.sql("update identity.credentials set password = $1", [weaker]);
    await signIn();
    expect(await server.sql(stored, [email])).toEqual([{ password: expect.stringContaining("$m=19456,t=2,p=1$") }]);
    await signIn();
  });
});

describe("the cookie", () => {
  const cookieOf = async () => (await browser.send("POST /auth/sign-in", { email, password })).headers.getSetCookie();

  it("is hidden from scripts and other sites", async () => {
    const [cookie, ...others] = await cookieOf();
    expect(others).toEqual([]);
    expect(cookie).toMatch(/^dse_session=.+; Max-Age=604800; Path=\/; HttpOnly; SameSite=Lax$/);
  });

  it("is tied to our exact address over https", async () => {
    // A hosted environment would refuse this local database, so only the cookie's own rules are read here.
    const env = await import("../../src/server/env");
    const read = vi.spyOn(env, "readEnv").mockReturnValue({ ...env.readEnv(process.env), APP_ORIGIN: "https://dse.example" });
    const { sessionCookie } = await import("../../src/server/identity/better-auth");
    expect(sessionCookie()).toEqual({ name: "__Host-dse_session", secure: true });
    read.mockRestore();
  });

  it.each([
    ["changed", (value: string) => `${value.slice(0, -8)}AAAAAAA%3D`],
    ["made up", () => "made-up"],
  ])("means nobody when it was %s", async (_, change) => {
    await signInFully();
    browser.cookies.set(cookieName, change(browser.cookies.get(cookieName)!));
    expect(await browser.viewer()).toBeNull();
  });

  it("cannot be made from a token read in the database", async () => {
    await signInFully();
    for (const { token } of await sessions()) {
      browser.cookies.set(cookieName, token);
      expect(await browser.viewer()).toBeNull();
    }
  });
});

describe("a session", () => {
  it("ends when the person signs out, also for a copied cookie", async () => {
    await signInFully();
    const copy = new Browser();
    copy.cookies.set(cookieName, browser.cookies.get(cookieName)!);
    const reply = await browser.send("POST /auth/sign-out");
    expect(reply.status).toBe(204);
    expect(browser.cookies.size).toBe(0);
    expect(await copy.viewer()).toBeNull();
    expect((await copy.send("POST /auth/sign-out")).status).toBe(204);
  });

  it("is replaced, not added to, when the same browser signs in again", async () => {
    await signIn();
    const old = new Browser();
    old.cookies.set(cookieName, browser.cookies.get(cookieName)!);
    const before = (await sessions()).length;
    await signIn();
    expect(await sessions()).toHaveLength(before);
    expect(await old.viewer()).toBeNull();
  });

  it("is renewed by use, without repeating a step", async () => {
    await signInFully();
    await server.sql("update identity.sessions set expires_at = now() + interval '5 days'");
    // The terms change in the middle of an exam.
    await server.sql("update app.consents set version = 'older' where version is not null");
    const reply = await browser.send("GET /viewer");
    expect(reply.headers.getSetCookie()).toHaveLength(1);
    expect(await reply.json()).toMatchObject({ viewer: { nextStep: null, workspaces: ["student"] } });
    const [row] = await server.sql<{ days: number }>(
      "select max(extract(epoch from expires_at - now()) / 86400)::float as days from identity.sessions",
    );
    expect(row!.days).toBeGreaterThan(6.9);
  });

  it.each([
    ["seven days without use", "expires_at = now() - interval '1 second'"],
    ["thirty days, however much it is used", "created_at = now() - interval '30 days'"],
  ])("ends after %s", async (_, change) => {
    await signInFully();
    await server.sql(`update identity.sessions set ${change}`);
    expect(await browser.viewer()).toBeNull();
    await signIn();
    expect(await browser.viewer()).toMatchObject({ nextStep: "confirmDetails" });
  });
});

describe("the steps", () => {
  const stepOnly = allAddresses.filter((address) => /account|email-code/.test(address));
  const bodies: Partial<Record<Address, unknown>> = {
    "PUT /account/details": details,
    "POST /account/terms": { terms: "draft-2026-12-26", privacy: "draft-2026-12-26" },
    "PUT /account/marketing-consent": { marketingConsent: true },
    "PUT /account/parent-contact": { name: "Made Up", phone },
    "POST /account/confirm-password": { password },
    "PUT /account/password": { newPassword: password },
    "POST /account/email": { email: "new@example.invalid", language: "en" },
    "POST /account/second-step": { challengeId: crypto.randomUUID(), code: "123456" },
    "POST /account/second-step/confirm": { code: "123456" },
  };
  const withoutBody = /^(GET|DELETE)|sign-out-others/;
  const bodyFor = (address: Address) =>
    withoutBody.test(address)
      ? undefined
      : (bodies[address] ?? (address.endsWith("confirm") ? { challengeId: crypto.randomUUID(), code: "123456" } : { language: "en" }));

  it.each(stepOnly)("%s needs a session", async (address) => {
    const reply = await browser.send(address, bodyFor(address));
    expect((await errorOf(reply)).code).toBe("UNAUTHENTICATED");
  });

  it("run in order, and refuse direct requests for a later one", async () => {
    await server.sql("update identity.users set email_verified = false");
    await server.sql("update app.consents set version = 'older' where version is not null");
    await server.sql("update app.phones set verified_number = null, verified_at = null, pending_number = $1", [phone]);
    const refused = async (...addresses: Address[]) => {
      for (const address of addresses) {
        expect((await errorOf(await browser.send(address, bodyFor(address)))).code).toBe("PROFILE_INCOMPLETE");
      }
    };

    expect(await signIn()).toMatchObject({ nextStep: "verifyEmail", workspaces: [] });
    await refused("POST /account/terms", "PUT /account/details", "POST /account/phone-code", "POST /account/phone-code/confirm");
    const { challengeId, destination } = codeChallengeSchema.parse(await (await browser.send("POST /auth/email-code", { language: "zh-HK" })).json());
    expect(destination).toBe("l•••@example.invalid");
    const message = readSimulatedMessages(server.messages, email).at(-1)!;
    expect(message).toMatchObject({ kind: "emailCode", language: "zh-HK" });
    const code = "code" in message ? message.code : "";

    expect(await browser.viewer("POST /auth/email-code/confirm", { challengeId, code })).toMatchObject({ nextStep: "acceptTerms" });
    await refused("POST /auth/email-code", "PUT /account/details", "POST /account/phone-code");
    expect((await errorOf(await browser.send("POST /account/terms", { terms: "older", privacy: "older" }))).code).toBe("CONFLICT");
    expect(await browser.viewer("POST /account/terms", bodyFor("POST /account/terms"))).toMatchObject({ nextStep: "confirmDetails" });
    // The first reply may have been lost.
    expect(await browser.viewer("POST /account/terms", bodyFor("POST /account/terms"))).toMatchObject({ nextStep: "confirmDetails" });

    await refused("POST /account/phone-code");
    expect(await (await browser.send("PUT /account/details", details)).json()).toMatchObject({ phoneCodeRequired: true, viewer: { nextStep: "verifyPhone" } });
    expect(await verifyPhone(server, browser, phone)).toMatchObject({ nextStep: null, workspaces: ["student"] });
    expect((await errorOf(await browser.send("POST /account/phone-code", { language: "en" }))).code).toBe("CONFLICT");
  });

  it("a code for one use does not work for another, or for another person", async () => {
    await server.sql("update identity.users set email_verified = false where email = $1", [email]);
    await signIn();
    const { challengeId } = (await (await browser.send("POST /auth/email-code", { language: "en" })).json()) as { challengeId: string };
    const message = readSimulatedMessages(server.messages, email).at(-1)!;
    const code = "code" in message ? message.code : "";
    expect((await browser.send("POST /auth/register/confirm", { challengeId, code })).status).toBe(422);

    await registerFully(server, "other@example.invalid");
    await server.sql("update identity.users set email_verified = false");
    const other = new Browser();
    await other.viewer("POST /auth/sign-in", { email: "other@example.invalid", password });
    expect((await other.send("POST /auth/email-code/confirm", { challengeId, code })).status).toBe(422);
    expect((await browser.send("POST /auth/email-code/confirm", { challengeId, code })).status).toBe(200);
  });

  it("a code sent twice with one key sends one message, and a second key must wait", async () => {
    await server.sql("update app.phones set verified_number = null, verified_at = null, pending_number = $1", [phone]);
    await signIn();
    await browser.send("PUT /account/details", details);
    const count = () => readSimulatedMessages(server.messages, phone).length;
    const before = count();
    const key = crypto.randomUUID();
    const send = (sendKey?: string) => browser.send("POST /account/phone-code", { language: "en" }, { key: sendKey });
    const replies = await Promise.all([send(key), send(key), send(key)]);
    expect(new Set(await Promise.all(replies.map(async (reply) => (await reply.json()).challengeId))).size).toBe(1);
    expect(count()).toBe(before + 1);
    expect((await send()).status).toBe(429);
  });
});

describe("a name or phone that differs", () => {
  beforeEach(async () => void (await signIn()));
  const send = async (changes: object) => (await browser.send("PUT /account/details", { ...details, ...changes })).json();
  const messages = () => readSimulatedMessages(server.messages, email).filter(({ kind }) => kind === "detailsChanged").length;

  it("changes nothing until the person confirms, and never signs them out", async () => {
    const reply = await send({ firstName: "Siu Ming", phone: "+85200000001" });
    expect(reply).toEqual({ outcome: "needsConfirmation", differentFields: ["firstName", "phone"] });
    expect(await browser.viewer()).toMatchObject({ nextStep: "confirmDetails" });
    expect(await send({})).toMatchObject({ outcome: "saved", viewer: { displayName: "Tai Man Chan" } });
  });

  it("changes the name once confirmed, and tells the owner", async () => {
    const before = messages();
    expect(await send({ firstName: "Siu Ming", confirmChanges: true })).toMatchObject({ viewer: { displayName: "Siu Ming Chan" } });
    await expect.poll(messages).toBe(before + 1);
  });

  it("keeps the old phone until the new one's code is entered, and tells the owner", async () => {
    const phones = () => server.sql("select verified_number, pending_number from app.phones join identity.users u on u.id = person_id where email = $1", [email]);
    const phoneCode = await send({ phone: "+85200000001", confirmChanges: true });
    expect(phoneCode).toMatchObject({ phoneCodeRequired: true, viewer: { nextStep: "verifyPhone" } });
    expect(await phones()).toEqual([{ verified_number: phone, pending_number: "+85200000001" }]);
    const before = messages();
    expect(await verifyPhone(server, browser, "+85200000001")).toMatchObject({ nextStep: null });
    expect(await phones()).toEqual([{ verified_number: "+85200000001", pending_number: null }]);
    await expect.poll(messages).toBe(before + 1);
  });

  it("can be corrected at the phone step, and a code for the wrong number then fails", async () => {
    await send({ phone: "+85200000001", confirmChanges: true });
    const { challengeId } = await (await browser.send("POST /account/phone-code", { language: "en" })).json();
    const message = readSimulatedMessages(server.messages, "+85200000001").at(-1)!;
    const code = "code" in message ? message.code : "";
    await send({ phone: "+85200000002", confirmChanges: true });
    // The wait counts every number, so correcting it is no way to send more messages.
    expect((await browser.send("POST /account/phone-code", { language: "en" })).status).toBe(429);
    // Going back to the first number does not bring its code back.
    await send({ phone: "+85200000001", confirmChanges: true });
    expect((await browser.send("POST /account/phone-code/confirm", { challengeId, code })).status).toBe(422);
    expect(await send({})).toMatchObject({ outcome: "saved", phoneCodeRequired: false, viewer: { nextStep: null } });
  });

  it("can be sent again after sign-in without changing anything", async () => {
    await send({});
    expect(await send({})).toMatchObject({ outcome: "saved", viewer: { nextStep: null } });
  });

  it("needs a name order the first time only", async () => {
    await server.sql("delete from app.profiles");
    expect(await send({})).toMatchObject({ error: { fields: [{ path: "nameOrder", code: "REQUIRED" }] } });
    expect(await send({ nameOrder: "lastNameFirst" })).toMatchObject({ viewer: { displayName: "Chan Tai Man" } });
    await server.sql("insert into app.profiles select id, 'Tai Man', 'Chan', 'firstNameFirst' from identity.users on conflict do nothing");
  });
});

describe("a page rendered on the server", () => {
  it("gets the same viewer, without renewing the session", async () => {
    await signInFully();
    await server.sql("update identity.sessions set expires_at = now() + interval '5 days'");
    const cookie = [...browser.cookies].map((pair) => pair.join("=")).join("; ");
    vi.doMock("next/headers", () => ({ headers: async () => new Headers({ Cookie: cookie }) }));
    const { currentViewer } = await import("../../src/server/identity/viewer");
    expect(await currentViewer()).toMatchObject({ nextStep: null, workspaces: ["student"] });
    const [row] = await server.sql<{ days: number }>("select max(extract(epoch from expires_at - now()) / 86400)::float as days from identity.sessions");
    expect(row!.days).toBeLessThan(5.1);
    vi.doUnmock("next/headers");
  });
});

describe("requests from elsewhere", () => {
  const writes = allAddresses.filter((address) => !address.startsWith("GET"));

  it.each(writes)("%s refuses another site and a missing origin", async (address) => {
    for (const from of ["https://evil.example", `${origin}.evil.example`, "null", ""]) {
      const reply = await browser.send(address, {}, { headers: { Origin: from } });
      expect(reply.status).toBe(403);
      expect((await errorOf(reply)).code).toBe("ACTION_FORBIDDEN");
    }
  });

  it("does not sign anyone out for another site", async () => {
    await signInFully();
    await browser.send("POST /auth/sign-out", undefined, { headers: { Origin: "https://evil.example" } });
    expect(await browser.viewer()).toMatchObject({ nextStep: null });
  });

  it("refuses a form and a body that is too large", async () => {
    const form = await browser.send("POST /auth/sign-in", { email, password }, { headers: { "Content-Type": "text/plain" } });
    expect(form.status).toBe(422);
    expect((await browser.send("POST /auth/sign-in", { email, password: "x".repeat(20_000) })).status).toBe(413);
  });
});

describe("a database that stops answering", () => {
  it("never looks like being signed out, and works again afterwards", async () => {
    await signInFully();
    const working = server.database.signIn.href;
    const broken = new URL(working);
    broken.port = "1";
    restartWith({ AUTH_DATABASE_URL: broken.href });
    for (const [address, body] of [["GET /viewer"], ["POST /auth/sign-in", { email, password }], ["POST /auth/sign-out"]] as [Address, unknown?][]) {
      const reply = await browser.send(address, body);
      expect((await errorOf(reply)).code).toBe("PROVIDER_UNAVAILABLE");
      expect(reply.headers.getSetCookie()).toEqual([]);
    }
    restartWith({ AUTH_DATABASE_URL: working });
    expect(await browser.viewer()).toMatchObject({ nextStep: null });
  });
});
