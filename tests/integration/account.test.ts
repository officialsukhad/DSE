import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { accountResponseSchema, devicesResponseSchema } from "../../src/contracts/account";
import { codeChallengeSchema } from "../../src/contracts/identity";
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
  signInAgain,
  startServer,
  wrongFor,
  type TestServer,
} from "./browser";

let server: TestServer;
let browser: Browser;
let email: string;
let people = 0;
const newPassword = "another made-up password 8";
const contact = { name: "Chan Siu Fong", phone: "+85200000077" };

beforeAll(async () => {
  server = await startServer();
});
afterAll(() => server?.stop());
beforeEach(async () => {
  email = `person-${++people}@example.invalid`;
  // Everyone here shares one phone, which has a daily limit.
  await server.sql("delete from identity.attempts");
  browser = await registerFully(server, email);
});

/** As if the password had been typed this long ago. */
const passwordTyped = (ago: string) =>
  server.sql(
    "update identity.sessions set password_confirmed_at = now() - $1::interval where user_id = (select id from identity.users where email = $2)",
    [ago, email],
  );
const passAMinute = () => server.sql("update identity.codes set created_at = created_at - interval '61 seconds'");
const account = async (by = browser) => accountResponseSchema.parse(await (await by.send("GET /account")).json());
async function askNewEmail(address: string, by = browser) {
  const reply = await by.send("POST /account/email", { email: address, language: "zh-HK" });
  return { reply, ...codeChallengeSchema.parse(await reply.clone().json()) };
}

describe("the account", () => {
  it("shows a person's own details", async () => {
    expect(await account()).toMatchObject({
      firstName: "Tai Man",
      lastName: "Chan",
      nameOrder: "firstNameFirst",
      email,
      phone: "+85200000000",
      acceptedTerms: { terms: "draft-2026-12-26", privacy: "draft-2026-12-26" },
      marketingConsent: false,
      secondStepOn: false,
      parentContact: null,
    });
  });

  it("keeps every change of marketing choice, but not a repeat", async () => {
    for (const marketingConsent of [true, true, false]) {
      expect((await browser.send("PUT /account/marketing-consent", { marketingConsent, marketingShown: { wording: "account-1", language: "en" } })).ok).toBe(true);
      expect((await account()).marketingConsent).toBe(marketingConsent);
    }
    const rows = await server.sql(
      "select given from app.consents join identity.users u on u.id = person_id where email = $1 and kind = 'marketing' order by recorded_at",
      [email],
    );
    expect(rows).toEqual([{ given: false }, { given: true }, { given: false }]);
  });

  it("keeps which text was shown beside the marketing choice, and its language", async () => {
    const choices = () =>
      server.sql(
        "select given, version, app.consents.language from app.consents join identity.users u on u.id = person_id where email = $1 and kind = 'marketing' order by app.consents.id",
        [email],
      );
    const choose = (marketingConsent: boolean, wording: string, language: string) =>
      browser.send("PUT /account/marketing-consent", { marketingConsent, marketingShown: { wording, language } });
    const before = { given: false, version: "registration-1", language: "en" };
    const refused = await errorOf(await choose(true, "account-999", "en"));
    expect(refused).toMatchObject({ code: "VALIDATION_FAILED", fields: [{ path: "marketingShown.wording", code: "INVALID_FORMAT" }] });
    expect((await errorOf(await choose(true, "registration-1", "en"))).code).toBe("VALIDATION_FAILED");
    expect(await choices()).toEqual([before]);

    expect((await choose(true, "account-1", "zh-HK")).status).toBe(204);
    // The first answer stays the proof.
    expect((await choose(true, "account-1", "en")).status).toBe(204);
    expect((await choose(false, "account-1", "en")).status).toBe(204);
    expect(await choices()).toEqual([
      before,
      { given: true, version: "account-1", language: "zh-HK" },
      { given: false, version: "account-1", language: "en" },
    ]);
    expect(await account()).toMatchObject({ marketingConsent: false, acceptedTerms: { terms: "draft-2026-12-26" } });
  });
});

describe("sensitive changes", () => {
  it.each([
    ["PUT /account/password", { newPassword }],
    ["POST /account/email", { email: "elsewhere@example.invalid", language: "en" }],
    ["POST /account/email/confirm", { challengeId: crypto.randomUUID(), code: "123456" }],
    ["PUT /account/parent-contact", contact],
    ["DELETE /account/parent-contact", undefined],
    ["PUT /account/details", { firstName: "Siu Ming", lastName: "Chan", phone: "+85200000000", confirmChanges: true }],
  ] as const)("%s needs the password typed in the last 10 minutes", async (address, body) => {
    await passwordTyped("10 minutes 1 second");
    expect((await errorOf(await browser.send(address, body))).code).toBe("PASSWORD_REQUIRED");
    expect((await browser.send("POST /account/confirm-password", { password })).status).toBe(204);
    const reply = await browser.send(address, body);
    if (!reply.ok) expect((await errorOf(reply)).code).toBe("CODE_INVALID");
  });

  it("a wrong password allows nothing, and counts like one at sign-in", async () => {
    await passwordTyped("1 hour");
    for (let i = 0; i < 10; i++) {
      expect((await errorOf(await browser.send("POST /account/confirm-password", { password: "wrong" }))).code).toBe("SIGN_IN_FAILED");
    }
    expect((await browser.send("POST /account/confirm-password", { password })).status).toBe(429);
    expect((await new Browser().send("POST /auth/sign-in", { email, password })).status).toBe(429);
    expect((await errorOf(await browser.send("PUT /account/password", { newPassword }))).code).toBe("PASSWORD_REQUIRED");
  });

  it("one browser's password does not count for another", async () => {
    const other = await signInAgain(email);
    await passwordTyped("1 hour");
    await browser.send("POST /account/confirm-password", { password });
    expect((await errorOf(await other.send("PUT /account/password", { newPassword }))).code).toBe("PASSWORD_REQUIRED");
  });
});

describe("a new password", () => {
  it("signs out the others, and this browser's old cookie too", async () => {
    const other = await signInAgain(email);
    const copy = new Browser();
    for (const [name, value] of browser.cookies) copy.cookies.set(name, value);
    expect((await browser.send("PUT /account/password", { newPassword })).status).toBe(204);
    expect(await browser.viewer()).toMatchObject({ nextStep: null });
    expect(await other.viewer()).toBeNull();
    expect(await copy.viewer()).toBeNull();
    expect((await new Browser().send("POST /auth/sign-in", { email, password })).status).toBe(401);
    expect((await new Browser().send("POST /auth/sign-in", { email, password: newPassword })).status).toBe(200);
    await expect.poll(() => kindsTo(server, email)).toContain("passwordChanged");
  });

  it("cannot be a common one", async () => {
    const reply = await browser.send("PUT /account/password", { newPassword: "passwordpassword" });
    expect((await errorOf(reply)).fields).toEqual([{ path: "newPassword", code: "TOO_COMMON" }]);
  });
});

describe("a new email", () => {
  it("replaces the old one once its code is entered, and tells the old address", async () => {
    const next = `new-${email}`;
    const { challengeId } = await askNewEmail(next.toUpperCase());
    const code = await waitForCode(server.messages, next);
    expect((await account()).email).toBe(email);
    expect((await browser.send("POST /account/email/confirm", { challengeId, code: wrongFor(code) })).status).toBe(422);
    expect((await browser.send("POST /account/email/confirm", { challengeId, code })).ok).toBe(true);
    expect((await account()).email).toBe(next);
    await expect.poll(() => kindsTo(server, email)).toContain("emailChanged");
    expect((await new Browser().send("POST /auth/sign-in", { email, password })).status).toBe(401);
    expect((await new Browser().send("POST /auth/sign-in", { email: next, password })).status).toBe(200);
  });

  it("gets the same reply when it has an account, and only that owner is told", async () => {
    const taken = `taken-${email}`;
    await registerFully(server, taken);
    const before = codesTo(server, taken).length;
    const replies = [];
    for (const address of [taken, `free-${email}`]) {
      const { reply, ...body } = await askNewEmail(address);
      const wrong = (await errorOf(await browser.send("POST /account/email/confirm", { challengeId: body.challengeId, code: "000000" }))).code;
      replies.push({ status: reply.status, ...body, challengeId: "", destination: "", wrong });
      await passAMinute();
    }
    expect(replies[0]).toEqual(replies[1]);
    await expect.poll(() => kindsTo(server, taken)).toContain("emailInUse");
    expect(codesTo(server, taken)).toHaveLength(before);
  });

  it("goes to one person when two ask for the same address", async () => {
    const wanted = `wanted-${email}`;
    const rival = await registerFully(server, `rival-${email}`);
    const mine = await askNewEmail(wanted);
    const myCode = await waitForCode(server.messages, wanted);
    const theirs = await askNewEmail(wanted, rival);
    const theirCode = await waitForCode(server.messages, wanted, { after: 1 });
    const replies = await Promise.all([
      browser.send("POST /account/email/confirm", { challengeId: mine.challengeId, code: myCode }),
      rival.send("POST /account/email/confirm", { challengeId: theirs.challengeId, code: theirCode }),
    ]);
    expect(replies.map(({ ok }) => ok).sort()).toEqual([false, true]);
    expect((await errorOf(replies.find(({ ok }) => !ok)!)).code).toBe("CODE_INVALID");
  });

  it("code works only for the person who asked", async () => {
    const { challengeId } = await askNewEmail(`mine-${email}`);
    const code = await waitForCode(server.messages, `mine-${email}`);
    const other = await registerFully(server, `other-${email}`);
    expect((await other.send("POST /account/email/confirm", { challengeId, code })).status).toBe(422);
  });
});

describe("a new phone or name after sign-in", () => {
  const details = { firstName: "Tai Man", lastName: "Chan", phone: "+85200000000", confirmChanges: true };

  it("saves the phone at once, and the person stays signed in", async () => {
    const phone = "+85200000055";
    const saved = await (await browser.send("PUT /account/details", { ...details, phone })).json();
    expect(saved).toMatchObject({ outcome: "saved", viewer: { nextStep: null, workspaces: ["student"] } });
    expect((await account()).phone).toBe(phone);
    await expect.poll(() => kindsTo(server, email)).toContain("detailsChanged");
  });

  it("asks before changing a name", async () => {
    const reply = await (await browser.send("PUT /account/details", { ...details, firstName: "Siu Ming", confirmChanges: false })).json();
    expect(reply).toEqual({ outcome: "needsConfirmation", differentFields: ["firstName"] });
    expect((await account()).firstName).toBe("Tai Man");
  });

  it("does not let someone with the password guess the saved phone", async () => {
    const thief = new Browser();
    await thief.viewer("POST /auth/sign-in", { email, password });
    const guess = (i: number) => thief.send("PUT /account/details", { ...details, phone: `+8520000010${i}`, confirmChanges: false });
    for (let i = 0; i < 10; i++) expect((await guess(i)).status).toBe(200);
    expect((await guess(0)).status).toBe(429);
  });
});

describe("the parent contact", () => {
  it("is saved, kept when repeated, changed and removed, and the owner is told", async () => {
    const saved = await (await browser.send("PUT /account/parent-contact", contact)).json();
    expect(saved).toMatchObject(contact);
    expect(await (await browser.send("PUT /account/parent-contact", contact)).json()).toEqual(saved);
    // The database notes the first time and the server the next, and their clocks can differ a little.
    await server.sql("update app.parent_contacts set changed_at = changed_at - interval '1 second'");
    const changed = await (await browser.send("PUT /account/parent-contact", { ...contact, name: "陳小芳" })).json();
    expect(Date.parse(changed.changedAt)).toBeGreaterThan(Date.parse(saved.changedAt) - 1000);
    expect((await account()).parentContact).toEqual(changed);
    expect((await browser.send("DELETE /account/parent-contact")).status).toBe(204);
    expect((await browser.send("DELETE /account/parent-contact")).status).toBe(204);
    expect((await account()).parentContact).toBeNull();
    await expect.poll(() => kindsTo(server, email).filter((kind) => kind === "parentContactChanged")).toHaveLength(3);
  });

  it("gives the parent no account and is never shown to another student", async () => {
    const accounts = async () => (await server.sql("select id from identity.users")).length;
    const before = await accounts();
    await browser.send("PUT /account/parent-contact", contact);
    expect(await accounts()).toBe(before);
    const other = await registerFully(server, `other-${email}`);
    expect((await account(other)).parentContact).toBeNull();
    await other.send("DELETE /account/parent-contact");
    expect((await account()).parentContact).toMatchObject(contact);
  });

  it("refuses a phone that cannot exist and a name nobody can see", async () => {
    const reply = await browser.send("PUT /account/parent-contact", { name: "\u200B", phone: "+99912345678" });
    expect((await errorOf(reply)).fields).toHaveLength(2);
  });
});

describe("devices", () => {
  const chrome = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36" };
  const devices = async (by = browser, query = "") =>
    devicesResponseSchema.parse(await (await by.send("GET /account/devices", undefined, { query })).json());

  it("lists each signed-in browser, and marks this one", async () => {
    const laptop = await signInAgain(email, chrome);
    const { items, nextCursor } = await devices(laptop);
    expect(items).toHaveLength(2);
    expect(items.filter(({ current }) => current)).toEqual([expect.objectContaining({ browser: "Chrome", system: "Windows" })]);
    expect(nextCursor).toBeNull();
  });

  it("signs one out at once, and again without an error", async () => {
    const lost = await signInAgain(email, chrome);
    await passwordTyped("1 hour");
    const { id } = (await devices()).items.find(({ current }) => !current)!;
    const signOut = () => browser.send("DELETE /account/devices/[id]", undefined, { id });
    expect((await signOut()).status).toBe(204);
    expect(await lost.viewer()).toBeNull();
    expect((await errorOf(await lost.send("GET /account"))).code).toBe("UNAUTHENTICATED");
    expect((await signOut()).status).toBe(204);
    expect(await browser.viewer()).toMatchObject({ nextStep: null });
  });

  it("signs this one out and forgets its cookie", async () => {
    const { id } = (await devices()).items[0]!;
    expect((await browser.send("DELETE /account/devices/[id]", undefined, { id })).status).toBe(204);
    expect(browser.cookies.size).toBe(0);
  });

  it("signs out all the others", async () => {
    const others = [await signInAgain(email), await signInAgain(email)];
    expect((await browser.send("POST /account/devices/sign-out-others")).status).toBe(204);
    for (const other of others) expect(await other.viewer()).toBeNull();
    expect((await devices()).items).toHaveLength(1);
  });

  it("another person's looks like one that never existed", async () => {
    const stranger = await registerFully(server, `other-${email}`);
    const { id } = (await devices(stranger)).items[0]!;
    for (const wanted of [id, id.split(".")[0]!, crypto.randomUUID(), "nothing"]) {
      const reply = await browser.send("DELETE /account/devices/[id]", undefined, { id: wanted });
      expect((await errorOf(reply)).code).toBe("NOT_FOUND");
    }
    expect(await stranger.viewer()).not.toBeNull();
  });

  it("come in pages, and leave out the ones that are over", async () => {
    await signInAgain(email);
    await signInAgain(email);
    const first = await devices(browser, "?limit=2");
    const second = await devices(browser, `?limit=2&cursor=${first.nextCursor}`);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(3);
    expect((await errorOf(await browser.send("GET /account/devices", undefined, { query: "?cursor=nonsense" }))).code).toBe("VALIDATION_FAILED");
    await server.sql("update identity.sessions set expires_at = now() - interval '1 second' where user_id = (select id from identity.users where email = $1) and id::text <> $2", [
      email,
      first.items.concat(second.items).find(({ current }) => current)!.id.split(".")[0],
    ]);
    expect((await devices()).items).toHaveLength(1);
  });
});

it("an unfinished sign-in opens none of this", async () => {
  // Someone imported without a phone has that step left.
  await server.sql("delete from app.phones where person_id = (select id from identity.users where email = $1)", [email]);
  const half = new Browser();
  await half.viewer("POST /auth/sign-in", { email, password });
  for (const address of ["GET /account", "GET /account/devices", "DELETE /account/parent-contact", "POST /account/devices/sign-out-others"] as const) {
    expect((await errorOf(await half.send(address))).code).toBe("PROFILE_INCOMPLETE");
  }
  expect((await half.send("PUT /account/password", { newPassword })).status).toBe(403);
});

it("logs no detail, password or code", async () => {
  await browser.send("PUT /account/parent-contact", contact);
  await browser.send("POST /account/confirm-password", { password });
  const output = logLines.join("\n");
  expect(output).toContain("PUT /api/v1/account/parent-contact");
  for (const secret of [contact.name, "陳小芳", "85200000", "example.invalid", password, newPassword, registration(email).firstName]) {
    expect(output).not.toContain(secret);
  }
});
