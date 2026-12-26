import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { vi } from "vitest";
import type { registerRequestSchema } from "../../src/contracts/auth";
import { codeChallengeSchema } from "../../src/contracts/identity";
import { viewerResponseSchema, type Viewer } from "../../src/contracts/viewer";
import { withClient } from "../../scripts/db/bootstrap";
import { migrate } from "../../scripts/db/migrate";
import { readSimulatedMessages, waitForCode } from "../support/simulated-messages";
import { createTestDatabase, type TestDatabase } from "./test-database";
import type { z } from "zod";

export const origin = "http://localhost:3000";
export const password = "made-up test password 7";
/** What the server logged, one line each. */
export const logLines: string[] = [];

const routes = {
  "GET /viewer": () => import("../../src/app/api/v1/viewer/route"),
  "GET /auth/availability": () => import("../../src/app/api/v1/auth/availability/route"),
  "POST /auth/register": () => import("../../src/app/api/v1/auth/register/route"),
  "POST /auth/register/confirm": () => import("../../src/app/api/v1/auth/register/confirm/route"),
  "POST /auth/register/resend": () => import("../../src/app/api/v1/auth/register/resend/route"),
  "POST /auth/sign-in": () => import("../../src/app/api/v1/auth/sign-in/route"),
  "POST /auth/sign-out": () => import("../../src/app/api/v1/auth/sign-out/route"),
  "POST /auth/email-code": () => import("../../src/app/api/v1/auth/email-code/route"),
  "POST /auth/email-code/confirm": () => import("../../src/app/api/v1/auth/email-code/confirm/route"),
  "POST /account/terms": () => import("../../src/app/api/v1/account/terms/route"),
  "PUT /account/details": () => import("../../src/app/api/v1/account/details/route"),
  "POST /account/phone-code": () => import("../../src/app/api/v1/account/phone-code/route"),
  "POST /account/phone-code/confirm": () => import("../../src/app/api/v1/account/phone-code/confirm/route"),
};
export type Address = keyof typeof routes;
export const allAddresses = Object.keys(routes) as Address[];

type Handler = (request: Request) => Promise<Response>;

/** The real server code, on its own database, as the restricted roles. */
export interface TestServer {
  readonly database: TestDatabase;
  readonly messages: string;
  /** Runs a query as the administrator, to arrange or inspect what no request can. */
  sql<Row extends object>(text: string, values?: unknown[]): Promise<Row[]>;
  stop(): Promise<void>;
}

export async function startServer(settings: Record<string, string> = {}): Promise<TestServer> {
  const database = await createTestDatabase();
  await migrate(database.migration);
  const messages = mkdtempSync(join(tmpdir(), "dse-messages-"));
  restartWith({
    APP_ENV: "test",
    APP_ORIGIN: origin,
    DATABASE_URL: database.runtime.href,
    AUTH_DATABASE_URL: database.signIn.href,
    AUTH_SECRET: "made-up-secret-for-tests-made-up-secret",
    SIMULATED_MESSAGES_DIR: messages,
    ...settings,
  });
  logLines.length = 0;
  for (const level of ["info", "warn", "error"] as const) {
    vi.spyOn(console, level).mockImplementation((line: string) => void logLines.push(line));
  }
  const inside = new URL(database.admin);
  inside.pathname = database.migration.pathname;
  return {
    database,
    messages,
    sql: <Row extends object>(text: string, values: unknown[] = []) =>
      withClient(inside, async (client) => (await client.query<Row>(text, values)).rows),
    async stop() {
      await database.remove();
      // The server's idle connections notice first, and log it.
      await wait(50);
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      rmSync(messages, { recursive: true, force: true });
    },
  };
}

/** Starts the server's code afresh with these settings, as a restart would. */
export function restartWith(settings: Record<string, string>): void {
  for (const [name, value] of Object.entries(settings)) vi.stubEnv(name, value);
  vi.resetModules();
}

interface Options {
  /** Left out for a repeat of an earlier request. */
  readonly key?: string;
  readonly headers?: Record<string, string>;
}

/** Keeps its cookies and sends them back, as a browser does. */
export class Browser {
  readonly cookies = new Map<string, string>();

  async send(address: Address, body?: unknown, { key = randomUUID(), headers = {} }: Options = {}): Promise<Response> {
    const [method = "", path] = address.split(" ");
    const handlers = (await routes[address]()) as unknown as Record<string, Handler>;
    const response = await handlers[method]!(
      new Request(`${origin}/api/v1${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
          ...(method === "GET" ? {} : { Origin: origin, "Content-Type": "application/json", "Idempotency-Key": key }),
          ...headers,
        },
      }),
    );
    for (const cookie of response.headers.getSetCookie()) {
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
      if (/Max-Age=0\b/.test(cookie)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }

  /** Sends a request that must succeed, and returns the viewer in its reply. */
  async viewer(address: Address = "GET /viewer", body?: unknown): Promise<Viewer | null> {
    const response = await this.send(address, body);
    if (!response.ok) throw new Error(`${address} answered ${response.status}: ${await response.text()}`);
    const reply: unknown = await response.json();
    return address === "GET /viewer" ? (reply as { viewer: Viewer | null }).viewer : viewerResponseSchema.parse(reply).viewer;
  }
}

export async function errorOf(response: Response) {
  const { error } = (await response.json()) as { error: { code: string; fields: unknown[]; retryAfterSeconds: number } };
  return error;
}

export type Registration = z.infer<typeof registerRequestSchema>;

export function registration(email: string, changes: Partial<Registration> = {}): Registration {
  return {
    email,
    password,
    firstName: "Tai Man",
    lastName: "Chan",
    nameOrder: "firstNameFirst",
    phone: "+85200000000",
    acceptedTerms: { terms: "draft-2026-12-26", privacy: "draft-2026-12-26" },
    marketingConsent: false,
    language: "en",
    ...changes,
  };
}

/** Registers through every step, as a person would. */
export async function registerFully(server: TestServer, email: string, changes?: Partial<Registration>): Promise<Browser> {
  const browser = new Browser();
  const details = registration(email, changes);
  const { challengeId } = codeChallengeSchema.parse(await (await browser.send("POST /auth/register", details)).json());
  await browser.viewer("POST /auth/register/confirm", { challengeId, code: await waitForCode(server.messages, email) });
  await verifyPhone(server, browser, details.phone);
  return browser;
}

export async function verifyPhone(server: TestServer, browser: Browser, phone: string): Promise<Viewer | null> {
  const sent = await browser.send("POST /account/phone-code", { language: "en" });
  const { challengeId } = codeChallengeSchema.parse(await sent.json());
  const code = readSimulatedMessages(server.messages, phone).flatMap((message) => ("code" in message ? message.code : []));
  return browser.viewer("POST /account/phone-code/confirm", { challengeId, code: code.at(-1) });
}
