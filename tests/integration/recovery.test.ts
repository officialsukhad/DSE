import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { codeChallengeSchema } from "../../src/contracts/identity";
import { waitForCode } from "../support/simulated-messages";
import {
  Browser,
  codesTo,
  errorOf,
  kindsTo,
  password,
  registerFully,
  restartWith,
  signInAgain,
  startServer,
  wrongFor,
  type TestServer,
} from "./browser";

let server: TestServer;
let email: string;
let people = 0;
const newPassword = "another made-up password 8";

beforeAll(async () => {
  server = await startServer();
});
afterAll(() => server?.stop());
beforeEach(async () => {
  email = `person-${++people}@example.invalid`;
  // Everyone here shares one network.
  await server.sql("delete from identity.attempts");
  await registerFully(server, email);
});

async function ask(address = email, browser = new Browser()) {
  const sent = codesTo(server, address).length;
  const reply = await browser.send("POST /auth/recovery", { email: address, language: "en" });
  const { challengeId } = codeChallengeSchema.parse(await reply.json());
  return { challengeId, code: () => waitForCode(server.messages, address, { after: sent }) };
}
const confirm = (challengeId: string, code: string, typed = newPassword) =>
  new Browser().send("POST /auth/recovery/confirm", { challengeId, code, newPassword: typed });
const signInStatus = async (typed: string) =>
  (await new Browser().send("POST /auth/sign-in", { email, password: typed })).status;
const passAMinute = () => server.sql("update identity.codes set created_at = created_at - interval '61 seconds'");

describe("a forgotten password", () => {
  it("is replaced, signs out every device, and tells the owner", async () => {
    const devices = [await signInAgain(email), await signInAgain(email)];
    const { challengeId, code } = await ask(email.toUpperCase().toLowerCase());
    expect((await confirm(challengeId, await code())).status).toBe(204);
    for (const device of devices) expect(await device.viewer()).toBeNull();
    expect(await signInStatus(password)).toBe(401);
    expect(await signInStatus(newPassword)).toBe(200);
    await expect.poll(() => kindsTo(server, email)).toContain("passwordChanged");
  });

  it("does not sign anyone in", async () => {
    const { challengeId, code } = await ask();
    expect((await confirm(challengeId, await code())).headers.getSetCookie()).toEqual([]);
  });

  it("opens an account that someone else's wrong guesses had stopped", async () => {
    await Promise.all(Array.from({ length: 10 }, () => signInStatus("wrong")));
    expect(await signInStatus(password)).toBe(429);
    const { challengeId, code } = await ask();
    await confirm(challengeId, await code());
    expect(await signInStatus(newPassword)).toBe(200);
  });

  it("looks the same for an email with no account, which gets no message", async () => {
    const replies = [];
    for (const address of [email, `nobody-${email}`]) {
      const browser = new Browser();
      const reply = await browser.send("POST /auth/recovery", { email: address, language: "en" });
      const body = codeChallengeSchema.parse(await reply.json());
      const tries = [];
      const wrong = address === email ? wrongFor(await waitForCode(server.messages, address, { after: 1 })) : "000000";
      for (let i = 0; i < 6; i++) tries.push((await errorOf(await confirm(body.challengeId, wrong))).code);
      const again = await browser.send("POST /auth/recovery", { email: address, language: "en" });
      replies.push({ status: reply.status, ...body, challengeId: "", destination: "", tries, again: (await errorOf(again)).code });
    }
    expect(replies[0]).toEqual(replies[1]);
    expect(replies[0]).toMatchObject({ status: 202, again: "RATE_LIMITED" });
    expect(kindsTo(server, `nobody-${email}`)).toEqual([]);
  });
});

describe("a recovery code", () => {
  it("works once, even for several requests at the same moment", async () => {
    const { challengeId, code } = await ask();
    const typed = await code();
    const statuses = (await Promise.all([1, 2, 3].map(() => confirm(challengeId, typed)))).map(({ status }) => status);
    expect(statuses.sort()).toEqual([204, 422, 422]);
    expect((await confirm(challengeId, typed)).status).toBe(422);
  });

  it("fails when it is expired, replaced or tried too often", async () => {
    const first = await ask();
    const firstCode = await first.code();
    await passAMinute();
    const second = await ask();
    const secondCode = await second.code();
    expect((await confirm(first.challengeId, firstCode)).status).toBe(422);
    await Promise.all([1, 2, 3, 4, 5].map(() => confirm(second.challengeId, wrongFor(secondCode))));
    expect((await confirm(second.challengeId, secondCode)).status).toBe(422);
    await passAMinute();
    const third = await ask();
    const thirdCode = await third.code();
    await server.sql("update identity.codes set expires_at = now() - interval '1 minute' where id = $1", [third.challengeId]);
    expect((await errorOf(await confirm(third.challengeId, thirdCode))).code).toBe("CODE_INVALID");
    expect(await signInStatus(password)).toBe(200);
  });

  it("still works on the fifth try", async () => {
    const { challengeId, code } = await ask();
    const typed = await code();
    for (let i = 0; i < 4; i++) await confirm(challengeId, wrongFor(typed));
    expect((await confirm(challengeId, typed)).status).toBe(204);
  });

  it("costs the server no password hash unless it is right", async () => {
    const hash = vi.spyOn(await import("../../src/server/identity/passwords"), "hashPassword");
    const { challengeId, code } = await ask();
    const typed = await code();
    await Promise.all(Array.from({ length: 12 }, () => confirm(challengeId, wrongFor(typed))));
    // Right, but used up.
    expect((await confirm(challengeId, typed)).status).toBe(422);
    await passAMinute();
    const next = await ask();
    const nextCode = await next.code();
    await server.sql("update identity.codes set expires_at = now() - interval '1 minute' where id = $1", [next.challengeId]);
    expect((await confirm(next.challengeId, nextCode)).status).toBe(422);
    expect(hash).not.toHaveBeenCalled();
    hash.mockRestore();
  });

  it("is not used up by a password that is too common", async () => {
    const { challengeId, code } = await ask();
    const typed = await code();
    for (let i = 0; i < 6; i++) {
      const reply = await confirm(challengeId, typed, "passwordpassword");
      expect((await errorOf(reply)).fields).toEqual([{ path: "newPassword", code: "TOO_COMMON" }]);
    }
    expect((await confirm(challengeId, typed)).status).toBe(204);
  });

  it("does not work for anything else", async () => {
    const { challengeId, code } = await ask();
    const typed = await code();
    expect((await new Browser().send("POST /auth/register/confirm", { challengeId, code: typed })).status).toBe(422);
    const browser = await signInAgain(email);
    expect((await browser.send("POST /account/email/confirm", { challengeId, code: typed })).status).toBe(422);
    expect((await confirm(challengeId, typed)).status).toBe(204);
  });

  it("ends when the password is changed another way", async () => {
    const { challengeId, code } = await ask();
    const typed = await code();
    const browser = await signInAgain(email);
    expect((await browser.send("PUT /account/password", { newPassword })).status).toBe(204);
    expect((await confirm(challengeId, typed, "a third made-up password")).status).toBe(422);
  });
});

it("is off while no message can be sent", async () => {
  restartWith({ SIMULATED_MESSAGES_DIR: "" });
  try {
    const reply = await new Browser().send("POST /auth/recovery", { email, language: "en" });
    expect((await errorOf(reply)).code).toBe("FEATURE_UNAVAILABLE");
  } finally {
    restartWith({ SIMULATED_MESSAGES_DIR: server.messages });
  }
});
