import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Browser,
  codesTo,
  errorOf,
  kindsTo,
  logLines,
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
const from = (address: string) => ({ "Visitor-Address": address });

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
async function pretend(counts: "passwordAttempts" | "emailsSent" | "repeatedRegistrations", which: number, used: number, ...who: string[]) {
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
      expect(statuses).toEqual(Array(10).fill(401));
      // Even the right password must wait now.
      const refused = await signIn(email, password);
      expect(refused.status).toBe(429);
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

  it("still counts when password checks stop the server for longer than the database waits", async () => {
    // Opens the connections first, so that both guesses below ask for the same rows at once.
    await Promise.all([signIn(known, "wrong"), signIn(known, "wrong"), signIn(known, "wrong")]);
    const { Client } = await import("pg");
    const send = Client.prototype.query as (...sent: unknown[]) => unknown;
    let counting = 0;
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (this: unknown, ...sent: unknown[]) {
      const result = send.apply(this, sent);
      const [first] = sent as [string | { text?: string }];
      const text = typeof first === "string" ? first : (first.text ?? "");
      // Both have asked for the row by now. The 3 seconds are the role's own `lock_timeout`.
      if (/insert into "?identity"?\."?attempts/.test(text) && ++counting === 2) {
        setImmediate(() => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3500));
      }
      return result;
    });
    try {
      const statuses = (await Promise.all([signIn(known, "wrong"), signIn(known, "wrong")])).map(({ status }) => status);
      expect(statuses).toEqual([401, 401]);
    } finally {
      spy.mockRestore();
    }
    expect(counting).toBe(2);
    expect(await hits()).toEqual([5, 5, 5]);
  });

  it("allows exactly ten at once when only some of the counts exist yet", async () => {
    const { attemptsInPostgres } = await import("../../src/server/limits/postgres");
    const { passwordAttempts } = await import("../../src/server/limits/limits");
    // Another email each time, and one network, so new rows and an old one are counted together in every order.
    for (let round = 0; round < 25; round++) {
      const counts = passwordAttempts(`new${round}@example.invalid`, "192.0.2.50");
      const results = await Promise.all(Array.from({ length: 20 }, () => attemptsInPostgres.take(counts)));
      expect(results.filter((result) => "isLast" in result)).toHaveLength(10);
      expect(results.filter((result) => "isLast" in result && result.isLast)).toHaveLength(1);
    }
    // The refused ones added nothing.
    expect((await hits()).at(-1)).toBe(250);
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
    // A hosting may add the port, which is new for every connection.
    for (const port of [4653, 46532]) expect((await signIn("other@example.invalid", "wrong", `203.0.113.9:${port}`)).status).toBe(429);
    expect((await signIn("other@example.invalid", "wrong", "203.0.113.10")).status).toBe(401);
  });

  it("starts again when the window ends", async () => {
    await pretend("passwordAttempts", 0, 10, known, "192.0.2.1");
    expect((await signIn(known, password)).status).toBe(429);
    await server.sql("update identity.attempts set window_ends_at = now() - interval '1 minute'");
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

});

describe("the total of emails in a day", () => {
  const emails = () => server.sql<{ sent_at: Date }>("select sent_at from identity.sent_emails order by sent_at");
  /** As if this many had been sent, this long ago. */
  const sent = (many: number, ago = "1 hour") =>
    server.sql("insert into identity.sent_emails (sent_at) select now() - $2::interval from generate_series(1, $1)", [many, ago]);
  const register = (email: string) => new Browser().send("POST /auth/register", registration(email));
  const recover = (email: string) => new Browser().send("POST /auth/recovery", { email, language: "en" });
  const isRegistrationOpen = async () =>
    (await (await new Browser().send("GET /auth/availability")).json()) as { registration: boolean; recovery: boolean };

  beforeEach(async () => {
    await server.sql("delete from identity.sent_emails");
    restartWith({ EMAIL_DAILY_LIMIT: "8" });
  });
  afterAll(() => restartWith({ EMAIL_DAILY_LIMIT: "" }));

  it("stops registrations at three quarters, and says so before anyone fills in the form", async () => {
    await sent(5);
    expect(await isRegistrationOpen()).toMatchObject({ registration: true });
    expect((await register("last@example.invalid")).status).toBe(202);
    expect(await isRegistrationOpen()).toMatchObject({ registration: false, recovery: true });
    const { code, retryAfterSeconds } = await errorOf(await register("late@example.invalid"));
    expect(code).toBe("RATE_LIMITED");
    expect(retryAfterSeconds).toBeGreaterThan(22 * 3600);
    expect(retryAfterSeconds).toBeLessThanOrEqual(23 * 3600);
    expect(codesTo(server, "late@example.invalid")).toEqual([]);
    // Someone with an account can still get in.
    expect((await recover(known)).status).toBe(202);
  });

  it("counts any 24 hours, not a calendar day", async () => {
    await sent(8, "23 hours 59 minutes");
    expect((await recover(known)).status).toBe(429);
    await server.sql("update identity.sent_emails set sent_at = sent_at - interval '61 seconds'");
    expect((await recover(known)).status).toBe(202);
    // The old ones are gone, so the table stays small.
    expect(await emails()).toHaveLength(1);
  });

  it("answers and counts the same for an email with an account and one without", async () => {
    for (const email of [known, "nobody@example.invalid"]) {
      await server.sql("delete from identity.sent_emails");
      expect((await recover(email)).status).toBe(202);
      expect(await emails()).toHaveLength(1);
      await sent(7);
      expect((await errorOf(await recover(email))).code).toBe("RATE_LIMITED");
    }
  });

  it("gives the last one to only one of many requests at once", async () => {
    await sent(7);
    const replies = await Promise.all(Array.from({ length: 6 }, (_, i) => recover(`person-${i}@example.invalid`)));
    expect(replies.map(({ status }) => status).sort()).toEqual([202, 429, 429, 429, 429, 429]);
    expect(await emails()).toHaveLength(8);
  });

  it("counts a repeated request once, and gives back what was refused", async () => {
    const browser = new Browser();
    const key = crypto.randomUUID();
    const send = () => browser.send("POST /auth/recovery", { email: known, language: "en" }, { key });
    await Promise.all([send(), send(), send()]);
    // A second code within a minute is refused.
    expect((await recover(known)).status).toBe(429);
    expect(await emails()).toHaveLength(1);
  });

  it("still saves a change when no email about it can be sent, and logs that", async () => {
    const browser = await signInAgain(known);
    await sent(8);
    const notices = kindsTo(server, known).length;
    const details = { firstName: "Tai Man", lastName: "Chan", phone: "+85200000077", confirmChanges: true };
    expect((await browser.send("PUT /account/details", details)).status).toBe(200);
    expect(await (await browser.send("GET /account")).json()).toMatchObject({ phone: "+85200000077" });
    await expect.poll(() => logLines.filter((line) => line.includes("identity.messageFailed"))).toHaveLength(1);
    expect(kindsTo(server, known)).toHaveLength(notices);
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
