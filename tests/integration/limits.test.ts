import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Browser,
  codesTo,
  errorOf,
  kindsTo,
  password,
  registerFully,
  registration,
  restartWith,
  signInAgain,
  startServer,
  type TestServer,
} from "./browser";

let server: TestServer;
const known = "known@example.invalid";
const from = (address: string) => ({ "CF-Connecting-IP": address });

beforeAll(async () => {
  server = await startServer();
  await registerFully(server, known);
});
afterAll(() => server?.stop());
beforeEach(async () => {
  await server.sql("delete from identity.attempts");
  await server.sql("delete from identity.codes");
});

const signIn = (email: string, typed: string, address = "192.0.2.1") =>
  new Browser(from(address)).send("POST /auth/sign-in", { email, password: typed });
const hits = async () => (await server.sql<{ hits: number }>("select hits from identity.attempts order by hits")).map((row) => row.hits);
/** Gives a count as if this many had been used, without making the requests. */
async function pretend(counts: "passwordAttempts" | "emailsSent" | "smsSent" | "repeatedRegistrations", which: number, used: number, ...who: string[]) {
  const limits = (await import("../../src/server/limits/limits")) as unknown as Record<string, (...who: string[]) => { key: string }[]>;
  const { key } = limits[counts]!(...who)[which]!;
  await server.sql(
    "insert into identity.attempts values ($1, $2, now() + interval '100 seconds') on conflict (key) do update set hits = $2",
    [key, used],
  );
}

describe("guessing a password", () => {
  it("stops after ten wrong ones, in the same way for an email with no account", async () => {
    const replies = [];
    for (const email of [known, "nobody@example.invalid"]) {
      const statuses = (await Promise.all(Array.from({ length: 10 }, () => signIn(email, "wrong")))).map(({ status }) => status);
      // Even the right password must wait now.
      const refused = await signIn(email, password);
      const { code, retryAfterSeconds } = await errorOf(refused);
      expect(retryAfterSeconds).toBeGreaterThan(14 * 60);
      expect(retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
      replies.push({ statuses, status: refused.status, code, header: refused.headers.has("Retry-After") });
    }
    expect(replies[0]).toEqual({ statuses: Array(10).fill(401), status: 429, code: "RATE_LIMITED", header: true });
    expect(replies[1]).toEqual(replies[0]);
    // The owner at home is not kept out by someone elsewhere.
    expect((await signIn(known, password, "198.51.100.7")).status).toBe(200);
  });

  it("allows exactly ten of thirty at once", async () => {
    const statuses = (await Promise.all(Array.from({ length: 30 }, () => signIn(known, "wrong")))).map(({ status }) => status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(10);
    expect(statuses.filter((status) => status === 429)).toHaveLength(20);
  });

  it("counts nothing for a right password", async () => {
    for (let i = 0; i < 12; i++) expect((await signIn(known, password)).status).toBe(200);
    expect(await hits()).toEqual([0, 0, 0]);
  });

  it("counts one email from many networks, and one network over many emails", async () => {
    await pretend("passwordAttempts", 1, 50, known, "");
    expect((await signIn(known, password, "203.0.113.9")).status).toBe(429);
    expect((await signIn("other@example.invalid", "wrong", "203.0.113.9")).status).toBe(401);
    await pretend("passwordAttempts", 2, 300, "", "203.0.113.9");
    expect((await signIn("other@example.invalid", "wrong", "203.0.113.9")).status).toBe(429);
    expect((await signIn("other@example.invalid", "wrong", "203.0.113.10")).status).toBe(401);
  });

  it("starts again when the window ends", async () => {
    await pretend("passwordAttempts", 0, 10, known, "192.0.2.1");
    expect((await signIn(known, password)).status).toBe(429);
    await server.sql("update identity.attempts set window_ends_at = now()");
    expect((await signIn(known, password)).status).toBe(200);
  });

  it("is counted together by two copies of the server", async () => {
    const handlerOfCopy = async () => {
      vi.resetModules();
      return (await import("../../src/app/api/v1/auth/sign-in/route")).POST;
    };
    const copies = [await handlerOfCopy(), await handlerOfCopy()];
    expect(copies[0]).not.toBe(copies[1]);
    const statuses = [];
    for (let i = 0; i < 12; i++) {
      const reply = await copies[i % 2]!(
        new Request("http://localhost:3000/api/v1/auth/sign-in", {
          method: "POST",
          body: JSON.stringify({ email: known, password: "wrong" }),
          headers: { Origin: "http://localhost:3000", "Content-Type": "application/json", ...from("192.0.2.1") },
        }),
      );
      statuses.push(reply.status);
    }
    expect(statuses).toEqual([...Array<number>(10).fill(401), 429, 429]);
  });

  it("cannot be restarted by sending another address in X-Forwarded-For", async () => {
    await pretend("passwordAttempts", 0, 10, known, "192.0.2.1");
    const browser = new Browser({ ...from("192.0.2.1"), "X-Forwarded-For": "198.51.100.200" });
    expect((await browser.send("POST /auth/sign-in", { email: known, password })).status).toBe(429);
  });
});

describe("a counter that cannot answer", () => {
  it("refuses, and never lets anyone through", async () => {
    await server.sql("alter table identity.attempts rename to attempts_away");
    try {
      const requests = [
        signIn(known, password),
        new Browser().send("POST /auth/register", registration("new@example.invalid")),
        new Browser().send("POST /auth/recovery", { email: known, language: "en" }),
      ];
      for (const reply of await Promise.all(requests)) {
        expect(reply.status).toBeGreaterThanOrEqual(500);
        expect(reply.headers.getSetCookie()).toEqual([]);
      }
      expect(await server.sql("select id from identity.codes")).toEqual([]);
    } finally {
      await server.sql("alter table identity.attempts_away rename to attempts");
    }
  });
});

describe("sending codes", () => {
  it("allows five emails an hour to one address, whoever asks", async () => {
    await pretend("emailsSent", 0, 5, "busy@example.invalid", "");
    const reply = await new Browser(from("203.0.113.1")).send("POST /auth/register", registration("busy@example.invalid"));
    expect((await errorOf(reply)).code).toBe("RATE_LIMITED");
    const recovery = await new Browser(from("203.0.113.2")).send("POST /auth/recovery", { email: "busy@example.invalid", language: "en" });
    expect(recovery.status).toBe(429);
  });

  it("hashes no password for a registration that must wait, or for one repeated too often", async () => {
    const passwords = await import("../../src/server/identity/passwords");
    const [hash, verify] = [vi.spyOn(passwords, "hashPassword"), vi.spyOn(passwords, "verifyPassword")];
    const browser = new Browser(from("203.0.113.5"));
    const key = crypto.randomUUID();
    const repeat = () => browser.send("POST /auth/register", registration("again@example.invalid"), { key });
    expect((await repeat()).status).toBe(202);
    expect((await repeat()).status).toBe(202);
    expect([hash.mock.calls.length, verify.mock.calls.length]).toEqual([1, 1]);
    await pretend("repeatedRegistrations", 0, 300, "203.0.113.5");
    await pretend("emailsSent", 0, 5, "waiting@example.invalid", "");
    expect((await repeat()).status).toBe(429);
    expect((await browser.send("POST /auth/register", registration("waiting@example.invalid"))).status).toBe(429);
    expect([hash.mock.calls.length, verify.mock.calls.length]).toEqual([1, 1]);
    hash.mockRestore();
    verify.mockRestore();
  });

  it("counts a repeated request once", async () => {
    const browser = new Browser(from("203.0.113.3"));
    const key = crypto.randomUUID();
    const send = () => browser.send("POST /auth/recovery", { email: known, language: "en" }, { key });
    await Promise.all([send(), send(), send()]);
    await send();
    expect(await hits()).toEqual([1, 1, 1]);
  });

  it("stops every SMS at the daily total, and starts again the next day", async () => {
    const email = "sms@example.invalid";
    await registerFully(server, email, { phone: "+85200000009" });
    await server.sql("delete from identity.codes");
    await server.sql("update app.phones set pending_number = '+85200000008' where verified_number = '+85200000009'");
    const browser = await signInAgain(email);
    await browser.send("PUT /account/details", { firstName: "Tai Man", lastName: "Chan", phone: "+85200000008", confirmChanges: true });
    restartWith({ SMS_DAILY_LIMIT: "3" });
    try {
      await pretend("smsSent", 3, 3, "", "", "");
      const reply = await browser.send("POST /account/phone-code", { language: "en" });
      expect((await errorOf(reply)).code).toBe("RATE_LIMITED");
      expect(codesTo(server, "+85200000008")).toEqual([]);
      await server.sql("update identity.attempts set window_ends_at = now()");
      expect((await browser.send("POST /account/phone-code", { language: "en" })).status).toBe(202);
      expect(codesTo(server, "+85200000008")).toHaveLength(1);
    } finally {
      restartWith({ SMS_DAILY_LIMIT: "" });
    }
  });
});

describe("what the counts hold", () => {
  it("no email, phone or address, and old ones go away", async () => {
    await signIn(known, "wrong");
    const rows = JSON.stringify(await server.sql("select * from identity.attempts"));
    for (const secret of [known, "192.0.2.1"]) expect(rows).not.toContain(secret);
    await server.sql("update identity.attempts set window_ends_at = now() - interval '1 second'");
    await signIn("someone@example.invalid", "wrong", "203.0.113.77");
    expect(await hits()).toEqual([1, 1, 1]);
    expect(kindsTo(server, known)).not.toContain("secondStepRefused");
  });
});
