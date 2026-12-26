import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "../../scripts/db/migrate";
import { createTestDatabase, type TestDatabase } from "../integration/test-database";
import { waitForCode } from "../support/simulated-messages";
import { messageAbout, sendPaymentMessage } from "../support/simulated-payments";

const port = 3110;
const origin = `http://localhost:${port}`;
const password = "made-up test password 7";
const email = "learner@example.invalid";
const phone = "+85200000000";

let database: TestDatabase;
let messages: string;
let server: ChildProcess | undefined;
let output = "";

beforeAll(async () => {
  if (!existsSync(".next/BUILD_ID")) throw new Error("No build found. Run `pnpm run build` first.");
  database = await createTestDatabase();
  await migrate(database.migration);
  messages = mkdtempSync(join(tmpdir(), "dse-messages-"));
  await start();
});
afterAll(async () => {
  await stop();
  if (messages) rmSync(messages, { recursive: true, force: true });
  await database?.remove();
});

async function start() {
  // Without a shell in between, so that stopping it works on Windows too.
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(port)], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      APP_ENV: "test",
      APP_ORIGIN: origin,
      DATABASE_URL: database.runtime.href,
      AUTH_DATABASE_URL: database.signIn.href,
      PAYMENTS_DATABASE_URL: database.payments.href,
      JOBS_DATABASE_URL: database.jobs.href,
      AUTH_SECRET: "made-up-secret-for-tests-made-up-secret",
      SECOND_STEP_SECRET: "made-up-second-step-secret-for-tests",
      SIMULATED_MESSAGES_DIR: messages,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [server.stdout, server.stderr]) stream?.on("data", (chunk) => (output += String(chunk)));
  for (let tries = 0; tries < 300; tries++) {
    const isUp = await fetch(`${origin}/api/v1/health`).then(({ ok }) => ok, () => false);
    if (isUp) return;
    await wait(100);
  }
  throw new Error(`The server did not start:\n${output}`);
}

async function stop() {
  if (!server || server.exitCode !== null) return;
  const ended = new Promise((resolve) => server!.once("exit", resolve));
  server.kill();
  await ended;
}

async function send(method: string, path: string, body?: object, cookie = "") {
  return fetch(`${origin}${path}`, {
    method,
    body: body && JSON.stringify(body),
    headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
  });
}
const cookieFrom = (response: Response) => response.headers.getSetCookie()[0]!.split(";")[0]!;

describe("the built site", () => {
  it("takes someone from registering to signing out, and keeps the session through a restart", async () => {
    const registered = await send("POST", "/api/v1/auth/register", {
      email,
      password,
      firstName: "Unmistakable",
      lastName: null,
      nameOrder: "firstNameFirst",
      phone,
      acceptedTerms: { terms: "draft-2026-12-26", privacy: "draft-2026-12-26" },
      marketingConsent: false,
      marketingShown: { wording: "registration-1", language: "en" },
      language: "en",
    });
    expect(registered.status).toBe(202);
    const { challengeId } = await registered.json();
    const confirmed = await send("POST", "/api/v1/auth/register/confirm", { challengeId, code: await waitForCode(messages, email) });
    expect(confirmed.headers.get("Cache-Control")).toBe("private, no-store");
    const cookie = cookieFrom(confirmed);

    expect(await confirmed.json()).toMatchObject({ viewer: { displayName: "Unmistakable", nextStep: null } });

    await stop();
    await start();
    const viewer = async () => (await (await send("GET", "/api/v1/viewer", undefined, cookie)).json()).viewer;
    expect(await viewer()).toMatchObject({ workspaces: ["student"] });
    expect((await send("POST", "/api/v1/auth/sign-out", undefined, cookie)).status).toBe(204);
    expect(await viewer()).toBeNull();
    expect((await send("POST", "/api/v1/auth/sign-in", { email, password })).status).toBe(200);
  });

  it("answers visitors about courses and site content, and keeps the rest closed", async () => {
    const answer = async (path: string) => {
      const reply = await send("GET", `/api/v1/${path}`);
      expect(reply.headers.get("Cache-Control")).toBe("private, no-store");
      return `${reply.status} ${reply.ok ? await reply.text() : ((await reply.json()) as { error: { code: string } }).error.code}`;
    };
    const nothing = '200 {"items":[],"nextCursor":null}';
    for (const list of ["courses", "batches", "articles", "faqs", "tutors", "reviews"]) expect(await answer(`${list}?locale=zh-HK`)).toBe(nothing);
    expect(await answer(`search?locale=en&q=${encodeURIComponent("代數")}`)).toBe('200 {"courses":[],"tutors":[],"articles":[],"faqs":[]}');
    for (const hidden of ["courses/never-existed", "articles/never-existed", "pages/terms"]) expect(await answer(`${hidden}?locale=en`)).toBe("404 NOT_FOUND");
    for (const closed of ["wishlist?locale=en", "saved-courses", "managed-courses", "site-content/pages", "admin/subjects"]) {
      expect(await answer(closed)).toBe("401 UNAUTHENTICATED");
    }
  });

  it.each(["sign-in/email", "sign-up/email", "get-session", "sign-out", "request-password-reset", "update-user", "ok"])(
    "does not open Better Auth's own address %s",
    async (path) => {
      for (const prefix of ["/api/auth", "/api/v1/auth"]) {
        // Our own sign-out shares a name with theirs.
        if (`${prefix}/${path}` === "/api/v1/auth/sign-out") continue;
        for (const method of ["GET", "POST"]) {
          const reply = await send(method, `${prefix}/${path}`, method === "GET" ? undefined : { email, password });
          expect(`${method} ${prefix}/${path} ${reply.status}`).toBe(`${method} ${prefix}/${path} 404`);
        }
      }
    },
  );

  it("takes signed payment messages, without an Origin, and nothing else", async () => {
    const message = messageAbout(`https://payments.example.invalid/pay/${randomUUID()}?amount=56700&currency=HKD`, "paid");
    expect((await sendPaymentMessage(origin, "made-up-secret-for-tests-made-up-secret", message)).status).toBe(200);
    expect((await sendPaymentMessage(origin, "another-made-up-secret-another-made-up", message)).status).toBe(403);
    expect((await send("POST", "/api/v1/payment-messages", message)).status).toBe(403);
    expect(output).toContain("payment.unknown");
  });

  it("wrote no personal detail, password or code to its log", () => {
    expect(output).toContain("POST /api/v1/auth/register/confirm");
    for (const secret of ["Unmistakable", "example.invalid", "85200000000", password, "dse_session"]) {
      expect(output).not.toContain(secret);
    }
  });
});
